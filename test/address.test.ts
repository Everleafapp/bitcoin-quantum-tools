import { test } from "node:test";
import assert from "node:assert/strict";
import { hex } from "@scure/base";
import { parseAddress, classifyScript, keysInScript } from "../src/address.js";

// BIP-173 / BIP-350 / BIP-86 example addresses and their scriptPubKeys.
const cases: [string, string, string][] = [
  ["1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", "p2pkh", "76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac"],
  ["3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", "p2sh", "a914b472a266d0bd89c13706a4132ccfb16f7c3b9fcb87"],
  ["BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4", "p2wpkh", "0014751e76e8199196d454941c45d1b3a323f1433bd6"],
  [
    "bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3",
    "p2wsh",
    "00201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262",
  ],
  [
    "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr",
    "p2tr",
    "5120a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c",
  ],
];

for (const [addr, type, script] of cases) {
  test(`${type}: ${addr.slice(0, 14)}...`, () => {
    const a = parseAddress(addr);
    assert.ok(a);
    assert.equal(a.type, type);
    assert.equal(a.chain, "main");
    assert.equal(hex.encode(a.script), script);
  });
}

test("bech32 addresses come back lower-cased", () => {
  assert.equal(parseAddress("BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4")?.address, "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4");
});

test("test network and regtest addresses", () => {
  assert.equal(parseAddress("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx")?.chain, "test");
  assert.equal(parseAddress("mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn")?.type, "p2pkh");
  assert.equal(parseAddress("mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn")?.chain, "test");
  assert.equal(parseAddress("2MzQwSSnBHWHqSAqtTVQ6v47XtaisrJa1Vc")?.type, "p2sh");
  assert.equal(parseAddress("bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080")?.chain, "regtest");
});

test("invalid addresses are refused (BIP-173 and BIP-350 invalid vectors)", () => {
  for (const bad of [
    "",
    "not an address",
    "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5", // bad checksum
    "BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7Kv8f3t4", // mixed case
    "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd", // v1 with bech32 checksum
    "bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs", // v2 with bech32 checksum
    "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb", // base58 checksum
    "bc1gmk9yu", // empty program
  ]) {
    assert.equal(parseAddress(bad), null, bad);
  }
});

// The genesis block's coinbase key (p2pk, uncompressed).
const GENESIS_KEY =
  "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";

test("a raw public key parses as p2pk with the key in the script", () => {
  const a = parseAddress(GENESIS_KEY);
  assert.ok(a);
  assert.equal(a.type, "p2pk");
  assert.equal(hex.encode(a.script), `41${GENESIS_KEY}ac`);
  assert.equal(parseAddress("02" + "11".repeat(32))?.type, "p2pk");
  assert.equal(parseAddress("05" + "11".repeat(32)), null);
});

test("output scripts are classified, including the ones without an address", () => {
  assert.equal(classifyScript(hex.decode(`41${GENESIS_KEY}ac`)), "p2pk");
  for (const [addr, type] of cases) assert.equal(classifyScript(parseAddress(addr)!.script), type);
  assert.equal(classifyScript(hex.decode("6a0461626364")), "op_return");
  const k1 = "02" + "aa".repeat(32);
  const k2 = "03" + "bb".repeat(32);
  assert.equal(classifyScript(hex.decode(`5121${k1}21${k2}52ae`)), "p2ms");
  assert.equal(classifyScript(hex.decode(`5221${k1}21${k2}51ae`)), "unknown"); // m > n
  assert.equal(classifyScript(hex.decode("5220" + "00".repeat(32))), "unknown"); // witness v2: not active
});

test("keys written in the script itself: p2pk, bare multisig, Taproot", () => {
  const k1 = "02" + "aa".repeat(32);
  const k2 = "03" + "bb".repeat(32);
  assert.deepEqual(keysInScript(hex.decode(`5121${k1}21${k2}52ae`)).map(hex.encode), [k1, k2]);
  assert.deepEqual(keysInScript(hex.decode(`41${GENESIS_KEY}ac`)).map(hex.encode), [GENESIS_KEY]);
  assert.equal(keysInScript(parseAddress(cases[4][0])!.script)[0].length, 32);
  assert.deepEqual(keysInScript(parseAddress(cases[0][0])!.script), []);
});
