/**
 * Move planner: an unsigned PSBT (BIP-174) that sweeps exposed coins to fresh addresses from your own wallet.
 *
 * It never handles a private key, never signs and never broadcasts. You check the PSBT in your own wallet or signer,
 * sign it there, and broadcast it there.
 *
 * What each input carries, so a signer can verify it before signing:
 *   - SegWit v0 (p2wpkh, p2wsh, p2sh-p2wpkh): witnessUtxo, plus the full previous transaction when it can be read
 *     (hardware wallets ask for it to check amounts)
 *   - legacy (p2pkh, p2pk, bare multisig, unknown p2sh): the full previous transaction, always
 *   - Taproot: witnessUtxo, and the internal key when the wallet's descriptor gave it
 *   - BIP-32 derivation paths when the coins came from an xpub or descriptor
 * Every previous transaction is checked against the input's txid and output before it is used.
 */
import * as btc from "@scure/btc-signer";
import { hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import type { AddressType, ParsedAddress } from "./address.js";
import type { ExposedUtxo } from "./audit.js";
import type { ChainReader } from "./chain.js";
import { dustLimit, estimateVsize, feeFor, inputSize, MAX_SANE_RATE } from "./fees.js";
import type { Network } from "./network.js";
import { assertUnsigned, decodePsbt, psbtToBase64, summarisePsbt } from "./psbt.js";
import { STAY_SAFE } from "./explain.js";

const H = 0x80000000;
/** Opt in to replace-by-fee (BIP-125), so a stuck sweep can be bumped. */
export const RBF_SEQUENCE = 0xfffffffd;

export type SplitMode = "single" | "per-address";

export interface PlanOptions {
  utxos: readonly ExposedUtxo[];
  destinations: readonly ParsedAddress[];
  /** sat/vB */
  feeRate: number;
  feeSource?: string;
  net: Network;
  /** Reads previous transactions and the tip height. null for offline use (SegWit and Taproot inputs only). */
  chain: ChainReader | null;
  /** "single": every coin to one destination. "per-address": one PSBT per swept address, each to its own destination. */
  split?: SplitMode;
  /** Accept fee rates above MAX_SANE_RATE or fees above half the amount. */
  allowHighFee?: boolean;
  /** Set nLockTime; default the current tip height when the chain is readable (anti fee-sniping), else 0. */
  lockTime?: number;
}

export interface PlannedPsbt {
  psbt: string;
  destination: string;
  destinationType: AddressType;
  sources: string[];
  inputs: { txid: string; vout: number; value: bigint; address: string; type: AddressType; path?: string }[];
  inputTotal: bigint;
  fee: bigint;
  send: bigint;
  vbytes: number;
  /** The size is a guess for some inputs (unknown p2sh / p2wsh / bare multisig scripts). */
  sizeAssumed: boolean;
  effectiveRate: number;
}

export interface MovePlan {
  psbts: PlannedPsbt[];
  feeRate: number;
  feeSource: string;
  lockTime: number;
  totals: { inputs: number; inputTotal: bigint; fee: bigint; send: bigint };
  warnings: string[];
  notes: string[];
}

/** "m/84h/0h/0h/0/5" or "m/84'/0'/0'/0/5" to steps. */
export function parsePath(path: string): number[] {
  const parts = path.split("/");
  if (parts.shift() !== "m") throw new Error(`not a derivation path: ${path}`);
  return parts.map((p) => {
    const m = /^(\d+)(h|')?$/.exec(p);
    if (!m || Number(m[1]) >= H) throw new Error(`not a derivation path: ${path}`);
    return Number(m[1]) + (m[2] ? H : 0);
  });
}

type InputUpdate = Parameters<btc.Transaction["addInput"]>[0];

const LEGACY: ReadonlySet<AddressType | "p2ms"> = new Set(["p2pkh", "p2pk"]);

async function prevTx(chain: ChainReader | null, u: ExposedUtxo): Promise<ReturnType<typeof btc.RawTx.decode> | null> {
  if (!chain) return null;
  const raw = hex.decode(await chain.txHex(u.txid));
  const tx = btc.RawTx.decode(raw);
  const id = hex.encode(sha256(sha256(btc.RawTx.encode({ ...tx, segwitFlag: false, witnesses: undefined }))).reverse());
  if (id !== u.txid) throw new Error(`the API returned a different transaction for ${u.txid}`);
  const out = tx.outputs[u.vout];
  if (!out) throw new Error(`transaction ${u.txid} has no output ${u.vout}`);
  if (out.amount !== u.value || hex.encode(out.script) !== hex.encode(u.script)) {
    throw new Error(`output ${u.txid}:${u.vout} does not match what the API listed (amount or script differs)`);
  }
  return tx;
}

function needsFullPrevTx(u: ExposedUtxo): boolean {
  return LEGACY.has(u.type) || (u.type === "p2sh" && !u.origin?.redeemScript);
}

async function buildInput(u: ExposedUtxo, chain: ChainReader | null, warnings: Set<string>): Promise<InputUpdate> {
  const input: Record<string, unknown> = { txid: u.txid, index: u.vout, sequence: RBF_SEQUENCE };
  const full = u.type === "p2tr" ? null : await prevTx(chain, u);
  if (needsFullPrevTx(u)) {
    if (!full) throw new Error(`${u.address} is a ${u.type} input: it needs the previous transaction, which cannot be read offline`);
    input.nonWitnessUtxo = full;
  } else {
    input.witnessUtxo = { script: u.script, amount: u.value };
    if (full) input.nonWitnessUtxo = full;
    else if (u.type !== "p2tr") warnings.add("Some SegWit inputs carry no previous transaction (offline). Some hardware wallets will ask for it.");
  }
  const o = u.origin;
  if (o?.redeemScript) input.redeemScript = o.redeemScript;
  if (o?.pubkey && o.fingerprint && o.path) {
    const der = { fingerprint: parseInt(o.fingerprint, 16), path: parsePath(o.path) };
    if (u.type === "p2tr") {
      input.tapInternalKey = o.tapInternalKey ?? o.pubkey.slice(1);
      input.tapBip32Derivation = [[o.pubkey.slice(1), { hashes: [], der }]];
    } else {
      input.bip32Derivation = [[o.pubkey, der]];
    }
  } else if (u.type === "p2tr" && o?.tapInternalKey) input.tapInternalKey = o.tapInternalKey;
  if (u.type === "p2wsh" || (u.type === "p2sh" && !o?.redeemScript) || u.type === "p2pk") {
    warnings.add(`Inputs of type ${u.type} need your wallet to add the spending script or key before it can sign.`);
  }
  return input as InputUpdate;
}

function groups(utxos: readonly ExposedUtxo[], split: SplitMode): ExposedUtxo[][] {
  if (split === "single") return [utxos.slice()];
  const by = new Map<string, ExposedUtxo[]>();
  for (const u of utxos) by.set(u.address, [...(by.get(u.address) ?? []), u]);
  return [...by.values()];
}

export async function planMove(o: PlanOptions): Promise<MovePlan> {
  const split = o.split ?? "single";
  if (!o.utxos.length) throw new Error("nothing to move: no coins behind a revealed key were found");
  if (!(o.feeRate >= 0.1)) throw new Error("fee rate must be at least 0.1 sat/vB");
  if (o.feeRate > MAX_SANE_RATE && !o.allowHighFee) throw new Error(`fee rate ${o.feeRate} sat/vB is above ${MAX_SANE_RATE}: pass --allow-high-fee if you mean it`);
  const seen = new Set<string>();
  for (const u of o.utxos) {
    const k = `${u.txid}:${u.vout}`;
    if (seen.has(k)) throw new Error(`coin ${k} is listed twice`);
    seen.add(k);
  }
  const sets = groups(o.utxos, split);
  if (split === "single" && o.destinations.length !== 1) throw new Error("a single sweep takes exactly one destination; use --split per-address to give one per swept address");
  if (split === "per-address" && o.destinations.length < sets.length) {
    throw new Error(`--split per-address needs one fresh destination per swept address: ${sets.length} needed, ${o.destinations.length} given`);
  }
  const sources = new Set(o.utxos.map((u) => u.address));
  for (const d of o.destinations) if (sources.has(d.address)) throw new Error(`${d.address} is being swept: it cannot be a destination`);

  let lockTime = o.lockTime ?? 0;
  if (o.lockTime === undefined && o.chain) {
    try {
      lockTime = await o.chain.tipHeight();
    } catch {
      lockTime = 0;
    }
  }
  if (!Number.isInteger(lockTime) || lockTime < 0 || lockTime >= 500_000_000) throw new Error("lock time must be a block height");

  const warnings = new Set<string>();
  const psbts: PlannedPsbt[] = [];
  for (const [n, set] of sets.entries()) {
    const dest = o.destinations[n];
    // p2pk inputs need the library's script checks off (it only accepts keys wrapped in p2sh/p2wsh); such a
    // transaction carries no redeem or witness scripts for those checks to look at.
    const bareKeyInputs = set.some((u) => u.type === "p2pk");
    const tx = new btc.Transaction({ version: 2, lockTime, ...(bareKeyInputs ? { disableScriptCheck: true } : {}) });
    for (const u of set) tx.addInput(await buildInput(u, o.chain, warnings));
    const sizes = set.map((u) => inputSize(u.type, u.type === "p2sh" && !!u.origin?.redeemScript));
    const est = estimateVsize(sizes, [dest.type]);
    const inputTotal = set.reduce((s, u) => s + u.value, 0n);
    const fee = feeFor(est.vbytes, o.feeRate);
    const send = inputTotal - fee;
    if (send < dustLimit(dest.type)) {
      throw new Error(`after a ${fee} sat fee only ${send} sat would be left for ${dest.address}, below the dust limit: lower the fee rate or wait`);
    }
    if (fee * 2n > inputTotal && !o.allowHighFee) throw new Error(`the fee (${fee} sat) would be more than half of the ${inputTotal} sat being moved: pass --allow-high-fee if you mean it`);
    if (fee * 20n > inputTotal) warnings.add("The fee is more than 5% of the amount moved.");
    if (est.assumed) warnings.add("Some input sizes are estimates (unknown p2sh, p2wsh or multisig scripts): the real fee rate may differ a little.");
    tx.addOutput({ script: dest.script, amount: send });

    // Check the result the way a signer would read it.
    const psbt = psbtToBase64(tx);
    const back = decodePsbt(psbt, { bareKeyInputs });
    assertUnsigned(back);
    const s = summarisePsbt(back);
    if (s.fee !== null && s.fee !== fee) throw new Error("internal: the PSBT's fee does not match the plan");
    if (s.outputs.length !== 1 || s.outputs[0].amount !== send) throw new Error("internal: the PSBT's output does not match the plan");

    psbts.push({
      psbt,
      destination: dest.address,
      destinationType: dest.type,
      sources: [...new Set(set.map((u) => u.address))],
      inputs: set.map((u) => ({ txid: u.txid, vout: u.vout, value: u.value, address: u.address, type: u.type, ...(u.origin?.path ? { path: u.origin.path } : {}) })),
      inputTotal,
      fee,
      send,
      vbytes: est.vbytes,
      sizeAssumed: est.assumed,
      effectiveRate: Number(fee) / est.vbytes,
    });
  }
  if (split === "single" && sources.size > 1) {
    warnings.add(`This sweep spends ${sources.size} addresses together, which shows on-chain that they belong to one owner. Use --split per-address to avoid that.`);
  }
  return {
    psbts,
    feeRate: o.feeRate,
    feeSource: o.feeSource ?? "set by you",
    lockTime,
    totals: {
      inputs: o.utxos.length,
      inputTotal: psbts.reduce((s, p) => s + p.inputTotal, 0n),
      fee: psbts.reduce((s, p) => s + p.fee, 0n),
      send: psbts.reduce((s, p) => s + p.send, 0n),
    },
    warnings: [...warnings],
    notes: [
      "This PSBT is unsigned. Check every input, output and the fee in your own wallet before you sign; this tool never signs or broadcasts.",
      "Sign and broadcast quickly once you start: a spend shows the public key while it waits in the mempool.",
      STAY_SAFE,
    ],
  };
}
