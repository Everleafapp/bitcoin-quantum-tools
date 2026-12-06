import { test } from "node:test";
import assert from "node:assert/strict";
import { detectSecret, refuseSecrets, PrivateKeyRefused } from "../src/secrets.js";

// Public test vectors only (BIP-32 test vector 1, BIP-380 examples, the BIP-39 "abandon" phrase).
const XPRV = "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi";
const XPUB = "xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8";

test("extended private keys are refused, alone or inside a descriptor", () => {
  assert.match(detectSecret(XPRV)!, /extended private key/);
  assert.match(detectSecret(`wpkh([deadbeef/84h/0h/0h]${XPRV}/0/*)`)!, /extended private key/);
  assert.equal(detectSecret(XPUB), null);
  assert.equal(detectSecret(`wpkh(${XPUB}/0/*)`), null);
});

test("WIF private keys are refused", () => {
  assert.match(detectSecret("L4rK1yDtCWekvXuE6oXD9jCYfFNV2cWRpVuPLBcCU2z8TrisoyY1")!, /WIF/);
  assert.match(detectSecret("5KYZdUEo39z3FPrtuX2QbbwGnNP5zTd7yyr2SC1j299sBCnWjss")!, /WIF/);
  assert.match(detectSecret("pkh(L4rK1yDtCWekvXuE6oXD9jCYfFNV2cWRpVuPLBcCU2z8TrisoyY1)")!, /WIF/);
});

test("recovery phrases are refused", () => {
  const phrase = "abandon ".repeat(11) + "about";
  assert.match(detectSecret(phrase)!, /recovery phrase/);
  assert.equal(detectSecret("abandon abandon"), null);
});

test("addresses, public keys and txids pass", () => {
  for (const ok of [
    "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu",
    "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa",
    "0260b2003c386519fc9eadf2b5cf124dd8eea4c4e68d5e154050a9346ea98ce600",
    "4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b",
  ]) {
    assert.equal(detectSecret(ok), null, ok);
  }
});

test("the refusal never echoes the secret", () => {
  try {
    refuseSecrets(XPRV);
    assert.fail("should refuse");
  } catch (e) {
    assert.ok(e instanceof PrivateKeyRefused);
    assert.ok(!(e as Error).message.includes(XPRV.slice(4, 20)));
    assert.match((e as Error).message, /watch-only/);
  }
});
