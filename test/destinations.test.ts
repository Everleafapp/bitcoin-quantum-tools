import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDestinations } from "../src/destinations.js";
import { ChainReader } from "../src/chain.js";
import { Esplora } from "../src/esplora.js";
import { PoliteLimiter, fakeClock } from "../src/limiter.js";
import { NETWORKS } from "../src/network.js";
import { fixtureFetch, loadFixture } from "./support/fixture-esplora.js";
import { mockFetch, reply } from "./support/mock-esplora.js";

const chainFrom = (f: any) => {
  const clock = fakeClock();
  return new ChainReader(new Esplora({ bases: ["https://esplora.test/api"], fetch: f, clock, limiter: new PoliteLimiter({ clock, minIntervalMs: 0 }) }));
};
const chain = () => chainFrom(fixtureFetch(loadFixture("wallet.json")));

// BIP-84 change address 1 (m/84'/0'/0'/1/1) of the test seed: not in the fixture, so it has no history.
const FRESH = "bc1qggnasd834t54yulsep6fta8lpjekv4zj6gv5rf";
const net = NETWORKS.mainnet;

test("a fresh p2wpkh address passes", async () => {
  const r = await checkDestinations([FRESH], { net, chain: chain() });
  assert.equal(r.freshChecked, true);
  assert.equal(r.addresses[0].type, "p2wpkh");
  assert.deepEqual(r.warnings, []);
});

test("used addresses are refused", async () => {
  await assert.rejects(checkDestinations(["bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g"], { net, chain: chain() }), /used before \(1 transaction\)/);
});

test("Taproot needs an explicit opt-in and keeps a warning", async () => {
  const tr = "bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh";
  await assert.rejects(checkDestinations([tr], { net, chain: chain() }), /Taproot address/);
  const r = await checkDestinations([tr], { net, chain: chain(), allowTaproot: true });
  assert.match(r.warnings[0], /visible key/);
});

test("inactive types, raw keys, sources, repeats and other networks are refused", async () => {
  const o = { net, chain: null, sources: new Set(["bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"]) };
  await assert.rejects(checkDestinations(["bc1zzmv50jjgxxhww6ve4g5zpewrkjqhr06fyujpm20tuezdlxmfphcqfc80ve"], o), /no soft fork has activated/);
  await assert.rejects(checkDestinations(["02" + "11".repeat(32)], o), /raw public key/);
  await assert.rejects(checkDestinations(["bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"], o), /being swept/);
  await assert.rejects(checkDestinations([FRESH, FRESH], o), /listed twice/);
  await assert.rejects(checkDestinations(["tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"], o), /network is mainnet/);
  await assert.rejects(checkDestinations([], o), /at least one/);
});

test("offline: no history check, and the summary says so", async () => {
  const r = await checkDestinations([FRESH], { net, chain: null });
  assert.equal(r.freshChecked, false);
  assert.match(r.warnings[0], /not checked/);
});

test("an API failure stops the plan instead of skipping the check", async () => {
  await assert.rejects(checkDestinations([FRESH], { net, chain: chainFrom(mockFetch(() => reply(503))) }), /could not check/);
});
