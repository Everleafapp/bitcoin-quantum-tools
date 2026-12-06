import { test } from "node:test";
import assert from "node:assert/strict";
import { auditTargets, targetsFromInputs, verdict } from "../src/audit.js";
import { ChainReader } from "../src/chain.js";
import { Esplora } from "../src/esplora.js";
import { PoliteLimiter, fakeClock } from "../src/limiter.js";
import { NETWORKS } from "../src/network.js";
import { fixtureFetch, loadFixture } from "./support/fixture-esplora.js";

const activity = (o: Partial<Record<string, number | bigint>>) => ({
  fundedCount: 1,
  fundedSum: 0n,
  spentCount: 0,
  spentSum: 0n,
  mempoolSpentCount: 0,
  txCount: 1,
  balance: 0n,
  ...o,
}) as any;

test("verdicts: key types are exposed when funded, hashed types once they have spent", () => {
  assert.equal(verdict("p2tr", activity({ balance: 5n })).exposure, "exposed");
  assert.equal(verdict("p2pk", activity({ balance: 5n })).exposure, "exposed");
  assert.equal(verdict("p2tr", activity({})).exposure, "empty");
  assert.equal(verdict("p2wpkh", activity({ balance: 5n })).exposure, "hidden");
  assert.equal(verdict("p2wpkh", activity({ balance: 5n, spentCount: 1 })).exposure, "exposed");
  assert.match(verdict("p2sh", activity({ balance: 5n, spentCount: 1 })).reason, /script and keys/);
  assert.match(verdict("p2pkh", activity({ spentCount: 1 })).reason, /do not receive here again/);
  assert.match(verdict("p2wpkh", activity({ txCount: 0, fundedCount: 0 })).reason, /never used/);
  assert.equal(verdict("p2mr-draft", activity({ balance: 5n })).exposure, "not-active");
  assert.match(verdict("p2wpkh", activity({ balance: 5n, spentCount: 1, mempoolSpentCount: 1 })).reason, /mempool/);
});

test("audit a list of addresses from offline fixtures", async () => {
  const fx = loadFixture("wallet.json");
  const clock = fakeClock();
  const chain = new ChainReader(
    new Esplora({ bases: ["https://esplora.test/api"], fetch: fixtureFetch(fx), clock, limiter: new PoliteLimiter({ clock, minIntervalMs: 0 }) }),
  );
  const targets = targetsFromInputs(Object.keys(fx.addresses), NETWORKS.mainnet);
  const r = await auditTargets(chain, targets, NETWORKS.mainnet);
  const by = Object.fromEntries(r.addresses.map((a) => [a.address, a]));

  assert.equal(by["bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"].exposure, "exposed"); // reused
  assert.equal(by["bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"].atRisk, 100_000n);
  assert.equal(by["bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g"].exposure, "hidden");
  assert.equal(by["bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g"].hidden, 70_000n);
  assert.equal(by["bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr"].exposure, "exposed"); // taproot
  assert.equal(by["1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA"].exposure, "empty"); // spent in mempool, emptied
  assert.equal(by["bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el"].reason.includes("never used"), true);

  assert.equal(r.exposedUtxos.length, 2);
  assert.equal(r.totals.atRisk, 142_000n);
  assert.equal(r.totals.hidden, 70_000n);
  assert.equal(r.totals.exposedAddresses, 2);
  assert.equal(r.exposedUtxos[0].script.length, 22);
  // Hidden and empty addresses are not asked for their UTXOs: 5 activity reads + 2 UTXO reads.
  assert.equal(r.requests, 7);
});

test("an unreachable API is reported per address, not thrown", async () => {
  const clock = fakeClock();
  const down = (async () => ({ ok: false, status: 503, json: async () => null, text: async () => "" })) as any;
  const chain = new ChainReader(new Esplora({ bases: ["https://down.test/api"], fetch: down, clock, limiter: new PoliteLimiter({ clock, minIntervalMs: 0 }) }));
  const r = await auditTargets(chain, targetsFromInputs(["1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"], NETWORKS.mainnet), NETWORKS.mainnet);
  assert.equal(r.addresses[0].exposure, "unread");
  assert.equal(r.totals.unread, 1);
});

test("inputs: wrong network, junk and private keys are refused", () => {
  assert.throws(() => targetsFromInputs(["tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"], NETWORKS.mainnet), /network is mainnet/);
  assert.throws(() => targetsFromInputs(["bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"], NETWORKS.signet), /mainnet address/);
  assert.throws(() => targetsFromInputs(["hello"], NETWORKS.mainnet), /not a Bitcoin address/);
  assert.throws(() => targetsFromInputs(["L4rK1yDtCWekvXuE6oXD9jCYfFNV2cWRpVuPLBcCU2z8TrisoyY1"], NETWORKS.mainnet), /watch-only/);
  assert.equal(targetsFromInputs(["02" + "11".repeat(32)], NETWORKS.signet)[0].address.type, "p2pk");
});
