import { test } from "node:test";
import assert from "node:assert/strict";
import { ChainReader, scriptHash, targetPath, TooManyUtxos } from "../src/chain.js";
import { Esplora } from "../src/esplora.js";
import { PoliteLimiter, fakeClock } from "../src/limiter.js";
import { parseAddress } from "../src/address.js";
import { mockFetch, reply } from "./support/mock-esplora.js";

const GENESIS_KEY =
  "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";

function reader(route: Parameters<typeof mockFetch>[0], bases = ["https://esplora.test/api"]) {
  const f = mockFetch(route);
  const clock = fakeClock();
  return { r: new ChainReader(new Esplora({ bases, fetch: f, clock, limiter: new PoliteLimiter({ clock, minIntervalMs: 0 }) })), f };
}

const stats = (funded: number, fundedSum: number, spent: number, spentSum: number) => ({
  funded_txo_count: funded,
  funded_txo_sum: fundedSum,
  spent_txo_count: spent,
  spent_txo_sum: spentSum,
  tx_count: funded + spent,
});

test("p2pk is read by plain sha256 script hash (checked by hand against mempool.space for the genesis key)", () => {
  const a = parseAddress(GENESIS_KEY)!;
  assert.equal(scriptHash(a.script), "3318537dfb3135df9f3d950dbdf8a7ae68dd7c7dfef61ed17963ff80f3850474");
  assert.equal(targetPath(a), "/scripthash/3318537dfb3135df9f3d950dbdf8a7ae68dd7c7dfef61ed17963ff80f3850474");
  assert.equal(targetPath(parseAddress("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")!), "/address/bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu");
});

test("activity adds confirmed and mempool figures", async () => {
  const { r } = reader(() => ({ chain_stats: stats(3, 10_000, 1, 4_000), mempool_stats: stats(1, 500, 1, 500) }));
  const a = await r.activity(parseAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")!);
  assert.equal(a.balance, 6_000n);
  assert.equal(a.spentCount, 2);
  assert.equal(a.mempoolSpentCount, 1);
  assert.equal(a.txCount, 6);
});

test("UTXOs are parsed, sorted and typed as bigint", async () => {
  const { r } = reader(() => [
    { txid: "bb".repeat(32), vout: 1, value: 2000, status: { confirmed: true, block_height: 800000 } },
    { txid: "aa".repeat(32), vout: 0, value: 1000, status: { confirmed: false } },
  ]);
  const u = await r.utxos(parseAddress("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")!);
  assert.deepEqual(u, [
    { txid: "aa".repeat(32), vout: 0, value: 1000n, confirmed: false },
    { txid: "bb".repeat(32), vout: 1, value: 2000n, confirmed: true, height: 800000 },
  ]);
});

test("an address with too many UTXOs gets a clear error", async () => {
  const { r } = reader(() => reply(400, "Too many unspent transaction outputs (>500). Contact support to raise limits."));
  await assert.rejects(r.utxos(parseAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")!), TooManyUtxos);
});

test("malformed UTXO answers are rejected", async () => {
  const { r } = reader(() => [{ txid: "zz", vout: 0, value: 1 }]);
  await assert.rejects(r.utxos(parseAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")!), /malformed/);
});

test("raw transactions are fetched once and cached", async () => {
  const { r, f } = reader(() => "0200000000");
  assert.equal(await r.txHex("cc".repeat(32)), "0200000000");
  assert.equal(await r.txHex("cc".repeat(32)), "0200000000");
  assert.equal(f.calls.length, 1);
  await assert.rejects(r.txHex("nope"), /not a txid/);
});

test("fee rates: mempool.space recommendations, else Esplora estimates", async () => {
  const mempool = reader((p) => (p === "/v1/fees/recommended" ? { fastestFee: 12, halfHourFee: 8, hourFee: 5, economyFee: 2, minimumFee: 1 } : undefined));
  assert.deepEqual(await mempool.r.feeRates(), { fastest: 12, halfHour: 8, hour: 5, economy: 2, minimum: 1 });
  const esplora = reader((p) => (p === "/fee-estimates" ? { "1": 20.5, "3": 10.1, "6": 6, "144": 1.2 } : undefined));
  assert.deepEqual(await esplora.r.feeRates(), { fastest: 20.5, halfHour: 10.1, hour: 6, economy: 1.2, minimum: 1 });
});

test("tip height", async () => {
  const { r } = reader(() => "873210\n");
  assert.equal(await r.tipHeight(), 873210);
});
