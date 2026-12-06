import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as btc from "@scure/btc-signer";
import { base64, hex } from "@scure/base";
import { assertUnsigned, decodePsbt, psbtToBase64, summarisePsbt } from "../src/psbt.js";

const V = JSON.parse(readFileSync(new URL("../../test/fixtures/bip174-vectors.json", import.meta.url), "utf8"));

test("BIP-174 valid PSBTs round-trip byte for byte", () => {
  assert.equal(V.valid.length, 10);
  for (const c of V.valid) {
    const tx = decodePsbt(c.hex);
    assert.equal(hex.encode(tx.toPSBT(0)), c.hex, c.case);
    // base64 in, base64 out.
    assert.equal(psbtToBase64(decodePsbt(base64.encode(hex.decode(c.hex)))), base64.encode(hex.decode(c.hex)), c.case);
  }
});

test("BIP-174 invalid PSBTs are rejected", () => {
  assert.equal(V.invalid.length, 20);
  for (const c of V.invalid) assert.throws(() => decodePsbt(c.hex), Error, c.case);
});

test("BIP-174 PSBTs that fail signer checks are rejected when their scripts do not match", () => {
  const [witnessForLegacy, ...mismatched] = V.validButFailsSignerChecks;
  assert.equal(hex.encode(decodePsbt(witnessForLegacy.hex).toPSBT(0)), witnessForLegacy.hex);
  for (const c of mismatched) assert.throws(() => decodePsbt(c.hex), /checkScript/, c.case);
});

test("BIP-174 creator vector: the same inputs and outputs give the same bytes", () => {
  const tx = new btc.Transaction({ version: 2, lockTime: 0 });
  for (const i of V.creator.inputs) tx.addInput({ txid: i.txid, index: i.index, sequence: 0xffffffff });
  for (const o of V.creator.outputs) tx.addOutput({ script: hex.decode(o.script), amount: BigInt(o.amount) });
  assert.equal(hex.encode(tx.toPSBT(0)), V.creator.psbt);
});

test("BIP-174 updater vector round-trips and is unsigned", () => {
  const tx = decodePsbt(V.updater);
  assert.equal(hex.encode(tx.toPSBT(0)), V.updater);
  assertUnsigned(tx);
  const s = summarisePsbt(tx);
  assert.equal(s.unsigned, true);
  assert.equal(s.inputs.length, 2);
  assert.equal(s.outputs[0].amount, 149_990_000n);
  assert.equal(s.fee, 10_000n);
});

test("a PSBT with signatures is reported and refused by assertUnsigned", () => {
  const signed = V.valid.find((c: any) => /signed and finalized/.test(c.case));
  const tx = decodePsbt(signed.hex);
  assert.equal(summarisePsbt(tx).unsigned, false);
  assert.throws(() => assertUnsigned(tx), /carries a signature/);
});

test("junk is not a PSBT", () => {
  assert.throws(() => decodePsbt("hello world"), Error);
});
