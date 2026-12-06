import { test } from "node:test";
import assert from "node:assert/strict";
import { hex } from "@scure/base";
import { parsePath, planMove, RBF_SEQUENCE } from "../src/plan.js";
import { parseAddress } from "../src/address.js";
import { decodePsbt, summarisePsbt } from "../src/psbt.js";
import { ChainReader } from "../src/chain.js";
import { Esplora } from "../src/esplora.js";
import { PoliteLimiter, fakeClock } from "../src/limiter.js";
import { NETWORKS } from "../src/network.js";
import { mockFetch } from "./support/mock-esplora.js";
import { prevTx } from "./support/prev-tx.js";
import type { ExposedUtxo } from "../src/audit.js";

const net = NETWORKS.mainnet;
const REUSED = parseAddress("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")!; // m/84'/0'/0'/0/0
const LEGACY = parseAddress("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA")!; // m/44'/0'/0'/0/0
const TAPROOT = parseAddress("bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr")!; // m/86'/0'/0'/0/0
const FRESH = parseAddress("bc1qggnasd834t54yulsep6fta8lpjekv4zj6gv5rf")!; // m/84'/0'/0'/1/1
const FRESH2 = parseAddress("bc1qp59yckz4ae5c4efgw2s5wfyvrz0ala7rgvuz8z")!; // m/84'/0'/0'/0/2

function utxo(a: typeof REUSED, value: bigint, salt: number, extra: Partial<ExposedUtxo> = {}) {
  const p = prevTx(a.script, value, 1, salt);
  const u: ExposedUtxo = { txid: p.txid, vout: 1, value, confirmed: true, address: a.address, type: a.type, script: a.script, ...extra };
  return { u, p };
}

function chainWith(txs: { txid: string; hex: string }[], tip = 870_000) {
  const map = Object.fromEntries(txs.map((t) => [t.txid, t.hex]));
  const f = mockFetch((path) => {
    const m = /^\/tx\/([0-9a-f]{64})\/hex$/.exec(path);
    if (m) return map[m[1]];
    if (path === "/blocks/tip/height") return String(tip);
    return undefined;
  });
  const clock = fakeClock();
  return { chain: new ChainReader(new Esplora({ bases: ["https://esplora.test/api"], fetch: f, clock, limiter: new PoliteLimiter({ clock, minIntervalMs: 0 }) })), f };
}

test("parsePath reads both hardened markers", () => {
  assert.deepEqual(parsePath("m/84h/0'/0h/1/5"), [0x80000054, 0x80000000, 0x80000000, 1, 5]);
  assert.deepEqual(parsePath("m"), []);
  assert.throws(() => parsePath("84h/0"), /not a derivation path/);
});

test("sweep a reused p2wpkh coin: unsigned PSBT, RBF, anti fee-sniping, exact fee", async () => {
  const pubkey = hex.decode("0330d54fd0dd420a6e5f8d3624f5f3482cae350f79d5f0753bf5beef9c2d91af3c");
  const { u, p } = utxo(REUSED, 100_000n, 1, { origin: { branch: "receive", index: 0, pubkey, fingerprint: "73c5da0a", path: "m/84h/0h/0h/0/0" } });
  const { chain } = chainWith([p]);
  const plan = await planMove({ utxos: [u], destinations: [FRESH], feeRate: 2, net, chain });
  assert.equal(plan.psbts.length, 1);
  const pl = plan.psbts[0];
  assert.equal(pl.vbytes, 110);
  assert.equal(pl.fee, 220n);
  assert.equal(pl.send, 99_780n);
  assert.equal(plan.lockTime, 870_000);

  const tx = decodePsbt(pl.psbt);
  const s = summarisePsbt(tx);
  assert.equal(s.unsigned, true);
  assert.equal(s.fee, 220n);
  assert.equal(s.lockTime, 870_000);
  assert.equal(s.inputs[0].sequence, RBF_SEQUENCE);
  assert.equal(s.outputs[0].script, hex.encode(FRESH.script));
  const i = tx.getInput(0);
  assert.ok(i.witnessUtxo && i.nonWitnessUtxo, "SegWit v0 inputs carry both UTXO forms");
  assert.equal(i.bip32Derivation?.[0][1].fingerprint, 0x73c5da0a);
  assert.deepEqual(i.bip32Derivation?.[0][1].path, [0x80000054, 0x80000000, 0x80000000, 0, 0]);
  assert.match(plan.notes[0], /unsigned/);
  assert.match(plan.notes[2], /never been revealed/);
});

test("legacy inputs carry the full previous transaction", async () => {
  const { u, p } = utxo(LEGACY, 50_000n, 2);
  const { chain } = chainWith([p]);
  const plan = await planMove({ utxos: [u], destinations: [FRESH], feeRate: 1, net, chain, lockTime: 0 });
  const i = decodePsbt(plan.psbts[0].psbt).getInput(0);
  assert.ok(i.nonWitnessUtxo);
  assert.equal(i.witnessUtxo, undefined);
  assert.equal(plan.psbts[0].vbytes, 189);
  // Offline, a legacy input cannot be planned.
  await assert.rejects(planMove({ utxos: [u], destinations: [FRESH], feeRate: 1, net, chain: null }), /cannot be read offline/);
});

test("Taproot inputs carry the internal key and BIP-32 derivation; offline is fine", async () => {
  const xonly = hex.decode("cc8a4bc64d897bddc5fbc2f670f7a8ba0b386779106cf1223c6fc5d7cd6fc115");
  const pubkey = new Uint8Array([0x02, ...xonly]);
  const { u } = utxo(TAPROOT, 42_000n, 3, { origin: { branch: "receive", index: 0, pubkey, fingerprint: "73c5da0a", path: "m/86h/0h/0h/0/0", tapInternalKey: xonly } });
  const plan = await planMove({ utxos: [u], destinations: [FRESH], feeRate: 1, net, chain: null });
  const i = decodePsbt(plan.psbts[0].psbt).getInput(0);
  assert.equal(hex.encode(i.tapInternalKey!), hex.encode(xonly));
  assert.equal(i.tapBip32Derivation?.[0][1].der.fingerprint, 0x73c5da0a);
  assert.equal(plan.lockTime, 0);
  assert.equal(plan.psbts[0].vbytes, 99); // 10.5 + 57.5 + 31
});

test("split per address: one PSBT per swept address, no linking", async () => {
  const a = utxo(REUSED, 100_000n, 4);
  const b = utxo(TAPROOT, 42_000n, 5);
  const { chain } = chainWith([a.p, b.p]);
  const single = await planMove({ utxos: [a.u, b.u], destinations: [FRESH], feeRate: 1, net, chain });
  assert.equal(single.psbts.length, 1);
  assert.ok(single.warnings.some((w) => /belong to one owner/.test(w)));
  const split = await planMove({ utxos: [a.u, b.u], destinations: [FRESH, FRESH2], feeRate: 1, net, chain, split: "per-address" });
  assert.equal(split.psbts.length, 2);
  assert.deepEqual(split.psbts.map((p) => p.destination), [FRESH.address, FRESH2.address]);
  assert.ok(!split.warnings.some((w) => /belong to one owner/.test(w)));
  assert.equal(split.totals.inputTotal, 142_000n);
  await assert.rejects(planMove({ utxos: [a.u, b.u], destinations: [FRESH], feeRate: 1, net, chain, split: "per-address" }), /2 needed, 1 given/);
  await assert.rejects(planMove({ utxos: [a.u], destinations: [FRESH, FRESH2], feeRate: 1, net, chain }), /exactly one destination/);
});

test("guards: dust, high fees, duplicates, a swept address as destination, nothing to move", async () => {
  const small = utxo(REUSED, 600n, 6);
  const big = utxo(REUSED, 100_000n, 7);
  const { chain } = chainWith([small.p, big.p]);
  await assert.rejects(planMove({ utxos: [small.u], destinations: [FRESH], feeRate: 5, net, chain }), /dust limit/);
  await assert.rejects(planMove({ utxos: [big.u], destinations: [FRESH], feeRate: 501, net, chain }), /allow-high-fee/);
  await assert.rejects(planMove({ utxos: [big.u, big.u], destinations: [FRESH], feeRate: 1, net, chain }), /listed twice/);
  await assert.rejects(planMove({ utxos: [big.u], destinations: [REUSED], feeRate: 1, net, chain }), /being swept/);
  await assert.rejects(planMove({ utxos: [], destinations: [FRESH], feeRate: 1, net, chain }), /nothing to move/);
  const hi = await planMove({ utxos: [small.u], destinations: [FRESH], feeRate: 2.5, net, chain });
  assert.ok(hi.warnings.some((w) => /more than 5%/.test(w)));
});

test("a previous transaction that does not match the coin is refused", async () => {
  const { u } = utxo(REUSED, 100_000n, 8);
  const other = prevTx(REUSED.script, 100_000n, 1, 9);
  const { chain } = chainWith([{ txid: u.txid, hex: other.hex }]);
  await assert.rejects(planMove({ utxos: [u], destinations: [FRESH], feeRate: 1, net, chain }), /different transaction/);
  const wrongAmount = prevTx(REUSED.script, 99_999n, 1, 10);
  const { chain: c2 } = chainWith([wrongAmount]);
  await assert.rejects(planMove({ utxos: [{ ...u, txid: wrongAmount.txid }], destinations: [FRESH], feeRate: 1, net, chain: c2 }), /does not match/);
});

test("p2pk coins (early mining rewards) can be planned; the PSBT carries the full previous transaction", async () => {
  const key = parseAddress(
    "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f",
  )!;
  const { u, p } = utxo(key, 5_000_000_000n, 11);
  const { chain } = chainWith([p]);
  const plan = await planMove({ utxos: [u], destinations: [FRESH], feeRate: 1, net, chain });
  assert.equal(plan.psbts[0].vbytes, 155);
  assert.ok(plan.warnings.some((w) => /p2pk need your wallet/.test(w)));
  const tx = decodePsbt(plan.psbts[0].psbt, { bareKeyInputs: true });
  assert.ok(tx.getInput(0).nonWitnessUtxo);
  assert.equal(summarisePsbt(tx).fee, 155n);
  // Without the option the library refuses bare-key inputs, as documented in decodePsbt.
  assert.throws(() => decodePsbt(plan.psbts[0].psbt), /non-wrapped pk/);
});
