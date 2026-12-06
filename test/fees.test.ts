import { test } from "node:test";
import assert from "node:assert/strict";
import { dustLimit, estimateVsize, feeFor, inputSize, outputSize, resolveFeeRate } from "../src/fees.js";

test("one p2wpkh input to one p2wpkh output is about 110 vB", () => {
  const e = estimateVsize([inputSize("p2wpkh")], ["p2wpkh"]);
  assert.equal(e.vbytes, 110); // 10.5 + 68 + 31 = 109.5
  assert.equal(e.assumed, false);
});

test("legacy inputs have no witness discount", () => {
  assert.equal(estimateVsize([inputSize("p2pkh")], ["p2wpkh"]).vbytes, 189); // 10 + 148 + 31
  assert.equal(estimateVsize([inputSize("p2pk")], ["p2wpkh"]).vbytes, 155);
});

test("Taproot and nested SegWit", () => {
  assert.equal(estimateVsize([inputSize("p2tr"), inputSize("p2tr")], ["p2wpkh"]).vbytes, 157); // 10.5 + 115 + 31 = 156.5
  assert.equal(estimateVsize([inputSize("p2sh", true)], ["p2wpkh"]).vbytes, 133); // 10.5 + 91 + 31
});

test("unknown scripts are flagged as assumed", () => {
  assert.equal(estimateVsize([inputSize("p2wsh")], ["p2wpkh"]).assumed, true);
  assert.equal(estimateVsize([inputSize("p2sh")], ["p2wpkh"]).assumed, true);
  assert.throws(() => inputSize("p2mr-draft"), /cannot spend/);
});

test("many inputs use a 3-byte count", () => {
  const ins = Array.from({ length: 253 }, () => inputSize("p2wpkh"));
  assert.equal(estimateVsize(ins, ["p2wpkh"]).vbytes, Math.ceil(4 + 4 + 3 + 1 + 0.5 + 253 * 68 + 31));
});

test("fees round up", () => {
  assert.equal(feeFor(110, 1), 110n);
  assert.equal(feeFor(110, 2.5), 275n);
  assert.equal(feeFor(109, 1.01), 111n);
});

test("output sizes and dust limits", () => {
  assert.equal(outputSize("p2tr"), 43);
  assert.equal(dustLimit("p2wpkh"), 294n);
  assert.equal(dustLimit("p2pkh"), 546n);
  assert.throws(() => outputSize("p2pk"), /cannot pay/);
});

test("fee rate input: numbers and presets", async () => {
  assert.deepEqual(await resolveFeeRate("12"), { rate: 12, source: "set by you" });
  assert.equal((await resolveFeeRate("2.5")).rate, 2.5);
  await assert.rejects(resolveFeeRate("0.05"), /at least 0.1/);
  await assert.rejects(resolveFeeRate("fast"), /fee rate must be/);
  await assert.rejects(resolveFeeRate("economy"), /needs the API/);
  const chain = { feeRates: async () => ({ fastest: 20, halfHour: 10, hour: 6, economy: 2, minimum: 1 }) } as any;
  assert.deepEqual(await resolveFeeRate("half-hour", chain), { rate: 10, source: "half-hour (from the API)" });
});
