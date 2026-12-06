import { test } from "node:test";
import assert from "node:assert/strict";
import { network, NETWORKS, btcNetwork, sameAddressSpace } from "../src/network.js";

test("mainnet is the default and reads mempool.space then blockstream.info", () => {
  const n = network();
  assert.equal(n.name, "mainnet");
  assert.equal(n.bech32, "bc");
  assert.deepEqual(n.esplora, ["https://mempool.space/api", "https://blockstream.info/api"]);
});

test("test networks share one address space, regtest has its own prefix", () => {
  assert.ok(sameAddressSpace(NETWORKS.testnet, NETWORKS.signet));
  assert.ok(sameAddressSpace(NETWORKS.testnet, NETWORKS.testnet4));
  assert.ok(!sameAddressSpace(NETWORKS.mainnet, NETWORKS.testnet));
  assert.equal(NETWORKS.regtest.bech32, "bcrt");
  assert.equal(NETWORKS.regtest.esplora.length, 0);
});

test("unknown network names are refused", () => {
  assert.throws(() => network("litecoin"), /unknown network/);
});

test("btc-signer network parameters carry the WIF byte for each chain", () => {
  assert.equal(btcNetwork(NETWORKS.mainnet).wif, 0x80);
  assert.equal(btcNetwork(NETWORKS.signet).wif, 0xef);
});
