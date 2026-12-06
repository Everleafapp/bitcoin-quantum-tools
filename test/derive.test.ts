import { test } from "node:test";
import assert from "node:assert/strict";
import { hex } from "@scure/base";
import { addressForKey } from "../src/derive.js";
import { deriveChildKey, parseExtendedKey } from "../src/xpub.js";
import { NETWORKS } from "../src/network.js";

const first = (xpub: string, path: number[]) => deriveChildKey(parseExtendedKey(xpub).key, path).publicKey!;

test("BIP-84: zpub receive and change addresses", () => {
  const z = "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
  assert.equal(addressForKey("wpkh", first(z, [0, 0]), NETWORKS.mainnet).address.address, "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu");
  assert.equal(addressForKey("wpkh", first(z, [0, 1]), NETWORKS.mainnet).address.address, "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g");
  assert.equal(addressForKey("wpkh", first(z, [1, 0]), NETWORKS.mainnet).address.address, "bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el");
});

test("BIP-86: Taproot addresses and internal keys", () => {
  const x = "xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ";
  const d0 = addressForKey("tr", first(x, [0, 0]), NETWORKS.mainnet);
  assert.equal(d0.address.address, "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr");
  assert.equal(hex.encode(d0.tapInternalKey!), "cc8a4bc64d897bddc5fbc2f670f7a8ba0b386779106cf1223c6fc5d7cd6fc115");
  assert.equal(addressForKey("tr", first(x, [0, 1]), NETWORKS.mainnet).address.address, "bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh");
  assert.equal(addressForKey("tr", first(x, [1, 0]), NETWORKS.mainnet).address.address, "bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7");
});

test("BIP-49: nested SegWit carries its redeem script", () => {
  const u = "upub5EFU65HtV5TeiSHmZZm7FUffBGy8UKeqp7vw43jYbvZPpoVsgU93oac7Wk3u6moKegAEWtGNF8DehrnHtv21XXEMYRUocHqguyjknFHYfgY";
  const d = addressForKey("sh-wpkh", first(u, [0, 0]), NETWORKS.testnet);
  assert.equal(d.address.type, "p2sh");
  assert.equal(d.address.chain, "test");
  assert.equal(hex.encode(d.address.program), "336caa13e08b96080a32b5d818d59b4ab3b36742");
  assert.equal(hex.encode(d.redeemScript!), "001438971f73930f6c141d977ac4fd4a727c854935b3");
});

test("BIP-44: legacy p2pkh", () => {
  // m/44'/0'/0' for the BIP-39 "abandon ... about" seed.
  const x = "xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj";
  assert.equal(addressForKey("pkh", first(x, [0, 0]), NETWORKS.mainnet).address.address, "1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA");
});

test("uncompressed keys are refused", () => {
  assert.throws(() => addressForKey("wpkh", new Uint8Array(65).fill(4), NETWORKS.mainnet), /compressed/);
});
