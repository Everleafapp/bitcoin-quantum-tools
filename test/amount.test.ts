import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBtc, describeSats, parseAmount, MAX_SATS } from "../src/amount.js";

test("formatBtc never uses floating point", () => {
  assert.equal(formatBtc(150_000_000n), "1.5");
  assert.equal(formatBtc(1n), "0.00000001");
  assert.equal(formatBtc(0n), "0");
  assert.equal(formatBtc(-2_100n), "-0.000021");
  assert.equal(formatBtc(MAX_SATS), "21000000");
});

test("describeSats shows both units", () => {
  assert.equal(describeSats(123_456_789n), "1.23456789 BTC (123,456,789 sat)");
});

test("parseAmount reads BTC and satoshis", () => {
  assert.equal(parseAmount("0.5"), 50_000_000n);
  assert.equal(parseAmount("1btc"), 100_000_000n);
  assert.equal(parseAmount("1200sat"), 1200n);
  assert.equal(parseAmount("1_000 sats"), 1000n);
  assert.equal(parseAmount("0.00000001"), 1n);
  assert.throws(() => parseAmount("0.000000001"), /not an amount/);
  assert.throws(() => parseAmount("-1"), /not an amount/);
  assert.throws(() => parseAmount("21000001"), /21 million/);
});
