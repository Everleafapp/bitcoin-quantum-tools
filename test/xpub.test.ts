import { test } from "node:test";
import assert from "node:assert/strict";
import { hex } from "@scure/base";
import { deriveChildKey, fingerprintHex, parseExtendedKey } from "../src/xpub.js";

// BIP-32 test vector 1.
const M_0H_1_2H = "xpub6D4BDPcP2GT577Vvch3R8wDkScZWzQzMMUm3PWbmWvVJrZwQY4VUNgqFJPMM3No2dFDFGTsxxpG5uJh7n7epu4trkrX7x7DogT5Uv6fcLW5";
const M_0H_1_2H_2 = "xpub6FHa3pjLCk84BayeJxFW2SP4XRrFd1JYnxeLeU8EqN3vDfZmbqBqaGJAyiLjTAwm6ZLRQUMv1ZACTj37sR62cfN7fe5JnJ7dh8zL4fiyLHV";
const M_0H_1_2H_2_1000000000 =
  "xpub6H1LXWLaKsWFhvm6RVpEL9P4KfRZSW7abD2ttkWP3SSQvnyA8FSVqNTEcYFgJS2UaFcxupHiYkro49S8yGasTvXEYBVPamhGW6cFJodrTHy";

test("BIP-32 vector 1: public derivation from an xpub", () => {
  const x = parseExtendedKey(M_0H_1_2H);
  assert.equal(x.prefix, "xpub");
  assert.equal(x.chain, "main");
  assert.equal(x.hint, null);
  assert.equal(deriveChildKey(x.key, [2]).publicExtendedKey, M_0H_1_2H_2);
  assert.equal(deriveChildKey(x.key, [2, 1000000000]).publicExtendedKey, M_0H_1_2H_2_1000000000);
});

test("hardened steps are refused after an xpub", () => {
  const x = parseExtendedKey(M_0H_1_2H);
  assert.throws(() => deriveChildKey(x.key, [0x80000000]), /hardened/);
});

test("BIP-84 zpub: script hint and standard xpub form", () => {
  const z = parseExtendedKey("zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs");
  assert.equal(z.prefix, "zpub");
  assert.equal(z.hint, "wpkh");
  assert.match(z.standard, /^xpub/);
  assert.equal(parseExtendedKey(z.standard).key.publicKey!.toString(), z.key.publicKey!.toString());
  // m/84'/0'/0'/0/0 public key from BIP-84.
  assert.equal(hex.encode(deriveChildKey(z.key, [0, 0]).publicKey!), "0330d54fd0dd420a6e5f8d3624f5f3482cae350f79d5f0753bf5beef9c2d91af3c");
});

test("BIP-49 upub (testnet)", () => {
  const u = parseExtendedKey("upub5EFU65HtV5TeiSHmZZm7FUffBGy8UKeqp7vw43jYbvZPpoVsgU93oac7Wk3u6moKegAEWtGNF8DehrnHtv21XXEMYRUocHqguyjknFHYfgY");
  assert.equal(u.chain, "test");
  assert.equal(u.hint, "sh-wpkh");
  assert.match(u.standard, /^tpub/);
  assert.equal(hex.encode(deriveChildKey(u.key, [0, 0]).publicKey!), "03a1af804ac108a8a51782198c2d034b28bf90c8803f5a53f76276fa69a4eae77f");
});

test("fingerprints are 8 hex characters", () => {
  assert.match(fingerprintHex(parseExtendedKey(M_0H_1_2H).key), /^[0-9a-f]{8}$/);
});

test("private, damaged and unknown keys are refused", () => {
  assert.throws(
    () => parseExtendedKey("xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi"),
    /watch-only/,
  );
  assert.throws(() => parseExtendedKey(M_0H_1_2H.slice(0, -1) + "6"), /checksum/);
  assert.throws(() => parseExtendedKey("hello"), /not a valid/);
});
