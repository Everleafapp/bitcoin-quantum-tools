/**
 * Wallet audit: which coins sit behind a public key that is already on the chain?
 *
 *   p2pk, bare multisig, p2tr       the key is in the output: every coin there is exposed
 *   p2pkh, p2wpkh, p2sh, p2wsh      the key (or script) shows the first time the address spends: once any spend
 *                                   exists (confirmed or in the mempool), every coin still there is exposed
 *
 * Watch-only: it reads public chain data and never needs a private key.
 */
import { NOT_ACTIVE, parseAddress, type AddressType, type ParsedAddress } from "./address.js";
import { ChainReader, type Activity, type Utxo } from "./chain.js";
import { explainType } from "./explain.js";
import { refuseSecrets } from "./secrets.js";
import type { Network } from "./network.js";

export type Exposure = "exposed" | "hidden" | "empty" | "not-active" | "unread";

/** Where a watched address came from, when it was derived from an xpub or descriptor. */
export interface Origin {
  /** "receive" or "change" (or "0", "1" ... for other branches). */
  branch: string;
  index: number;
  /** Full path from the master key, when the descriptor says it (e.g. m/84h/0h/0h/0/5). */
  path?: string;
  /** Master key fingerprint (hex), when known. */
  fingerprint?: string;
  /** The derived public key: lets the move planner fill in BIP-32 derivation for the signer. */
  pubkey?: Uint8Array;
  /** p2sh-p2wpkh redeem script, p2tr internal key: what a signer needs and an address alone does not say. */
  redeemScript?: Uint8Array;
  tapInternalKey?: Uint8Array;
}

export interface ExposedUtxo extends Utxo {
  address: string;
  type: AddressType;
  script: Uint8Array;
  origin?: Origin;
}

export interface AddressAudit {
  address: string;
  type: AddressType;
  exposure: Exposure;
  /** One plain sentence. */
  reason: string;
  activity?: Activity;
  /** Coins under an exposed key (empty unless exposure is "exposed"). */
  exposedUtxos: ExposedUtxo[];
  atRisk: bigint;
  /** Balance on an address whose key is still hidden. */
  hidden: bigint;
  origin?: Origin;
  error?: string;
}

export interface AuditReport {
  network: string;
  addresses: AddressAudit[];
  exposedUtxos: ExposedUtxo[];
  totals: { atRisk: bigint; hidden: bigint; exposedAddresses: number; hiddenAddresses: number; unread: number };
  requests: number;
  checkedAt: number;
}

/** The verdict for one address from its type and on-chain activity. */
export function verdict(type: AddressType, a: Activity): { exposure: Exposure; reason: string } {
  const e = explainType(type);
  if (NOT_ACTIVE.has(type)) return { exposure: "not-active", reason: `${e.name}: not an active output type. ${e.advice}` };
  if (e.visibility === "always") {
    if (a.balance > 0n) return { exposure: "exposed", reason: `${e.name}: the key is in the output itself, so these coins are exposed.` };
    return { exposure: "empty", reason: `${e.name}: nothing held. Anything sent here would be under a visible key.` };
  }
  const what = type === "p2sh" || type === "p2wsh" ? "its script and keys" : "its public key";
  if (a.spentCount > 0) {
    const where = a.mempoolSpentCount > 0 ? "a spend (some still in the mempool)" : "a spend";
    if (a.balance > 0n) return { exposure: "exposed", reason: `${e.name}: ${where} already revealed ${what}; the coins left here sit behind it (address reuse).` };
    return { exposure: "empty", reason: `${e.name}: spent and emptied. ${capital(what)} is public, so do not receive here again.` };
  }
  if (a.balance > 0n) return { exposure: "hidden", reason: `${e.name}: never spent, so only a hash is visible. Spend everything here at once when you move.` };
  if (a.txCount === 0) return { exposure: "empty", reason: `${e.name}: never used.` };
  return { exposure: "empty", reason: `${e.name}: nothing held.` };
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export interface AuditTarget {
  address: ParsedAddress;
  origin?: Origin;
}

/** Parse user input into audit targets, refusing private keys and addresses from another network. */
export function targetsFromInputs(inputs: readonly string[], net: Network): AuditTarget[] {
  return inputs.map((input) => {
    refuseSecrets(input);
    const a = parseAddress(input);
    if (!a) throw new Error(`not a Bitcoin address or public key: ${input.trim().slice(0, 90)}`);
    checkNetwork(a, net);
    return { address: a };
  });
}

export function checkNetwork(a: ParsedAddress, net: Network): void {
  if (a.type === "p2pk") return; // a raw key works on every network
  const want = net.name === "mainnet" ? "main" : net.name === "regtest" ? "regtest" : "test";
  if (a.chain !== want) throw new Error(`${a.address} is a ${a.chain === "main" ? "mainnet" : a.chain} address, but the network is ${net.name}`);
}

/** Audit one address: read its activity and, when coins are exposed, list them. */
export async function auditTarget(chain: ChainReader, t: AuditTarget): Promise<AddressAudit> {
  const a = t.address;
  const base = { address: a.address, type: a.type, exposedUtxos: [] as ExposedUtxo[], atRisk: 0n, hidden: 0n, ...(t.origin ? { origin: t.origin } : {}) };
  let activity: Activity;
  try {
    activity = await chain.activity(a);
  } catch (e) {
    return { ...base, exposure: "unread", reason: "The API did not answer for this address.", error: String((e as Error)?.message ?? e) };
  }
  const v = verdict(a.type, activity);
  if (v.exposure === "hidden") return { ...base, ...v, activity, hidden: activity.balance };
  if (v.exposure !== "exposed") return { ...base, ...v, activity };
  let utxos: Utxo[];
  try {
    utxos = await chain.utxos(a);
  } catch (e) {
    return { ...base, ...v, activity, atRisk: activity.balance, error: `could not list the coins: ${(e as Error)?.message ?? e}` };
  }
  const exposedUtxos = utxos.map((u) => ({ ...u, address: a.address, type: a.type, script: a.script, ...(t.origin ? { origin: t.origin } : {}) }));
  return { ...base, ...v, activity, exposedUtxos, atRisk: exposedUtxos.reduce((s, u) => s + u.value, 0n) };
}

export async function auditTargets(chain: ChainReader, targets: readonly AuditTarget[], net: Network): Promise<AuditReport> {
  const addresses: AddressAudit[] = [];
  for (const t of targets) addresses.push(await auditTarget(chain, t));
  return summarise(addresses, net, chain.api.requests);
}

export function summarise(addresses: AddressAudit[], net: Network, requests: number): AuditReport {
  const exposedUtxos = addresses.flatMap((a) => a.exposedUtxos);
  return {
    network: net.name,
    addresses,
    exposedUtxos,
    totals: {
      atRisk: addresses.reduce((s, a) => s + a.atRisk, 0n),
      hidden: addresses.reduce((s, a) => s + a.hidden, 0n),
      exposedAddresses: addresses.filter((a) => a.exposure === "exposed").length,
      hiddenAddresses: addresses.filter((a) => a.exposure === "hidden").length,
      unread: addresses.filter((a) => a.exposure === "unread").length,
    },
    requests,
    checkedAt: Date.now(),
  };
}
