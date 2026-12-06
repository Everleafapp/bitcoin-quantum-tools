import { test } from "node:test";
import assert from "node:assert/strict";
import { explain, explainType, EXPLANATIONS, ADDRESS_TYPES, STAY_SAFE } from "../src/explain.js";

test("p2pk, bare multisig and Taproot always show their key", () => {
  for (const t of ["p2pk", "p2ms", "p2tr"] as const) assert.equal(explainType(t).visibility, "always", t);
});

test("hashed types show their key only after the first spend", () => {
  for (const t of ["p2pkh", "p2wpkh", "p2sh", "p2wsh"] as const) {
    const e = explainType(t);
    assert.equal(e.visibility, "after-spend", t);
    assert.match(e.exposure, /first time/);
    assert.match(e.advice, /once/);
  }
});

test("the SegWit v2 draft is explained as not active", () => {
  const { explanation } = explain("bc1zzmv50jjgxxhww6ve4g5zpewrkjqhr06fyujpm20tuezdlxmfphcqfc80ve");
  assert.equal(explanation.visibility, "not-active");
  assert.match(explanation.exposure, /not active/);
  assert.match(explanation.advice, /Do not send/);
});

test("explain takes an address, a raw key or a type name", () => {
  assert.equal(explain("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa").explanation.type, "p2pkh");
  assert.equal(explain("P2TR").explanation.type, "p2tr");
  assert.equal(explain("P2TR").address, null);
  assert.equal(explain("02" + "11".repeat(32)).explanation.type, "p2pk");
  assert.throws(() => explain("hello"), /not a Bitcoin address/);
});

test("every address type has a complete explanation", () => {
  for (const t of ADDRESS_TYPES) {
    const e = EXPLANATIONS[t];
    for (const k of ["name", "looksLike", "onChain", "exposure", "advice"] as const) assert.ok(e[k].length > 10, `${t}.${k}`);
  }
  assert.match(STAY_SAFE, /never been revealed/);
});
