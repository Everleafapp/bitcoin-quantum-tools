import { test } from "node:test";
import assert from "node:assert/strict";
import { PROPOSALS, PROPOSALS_CHECKED, proposalsFor, formatProposals } from "../src/proposals.js";
import { main } from "../src/cli/main.js";

const DATE = /^\d{4}-\d{2}(-\d{2})?$/;

test("every proposal is dated, sourced and not active", () => {
  assert.deepEqual(PROPOSALS.map((p) => p.id), ["bip-360", "bip-361", "hourglass", "qramp", "shrincs"]);
  assert.match(PROPOSALS_CHECKED, /^\d{4}-\d{2}-\d{2}$/);
  for (const p of PROPOSALS) {
    assert.equal(p.active, false, p.id);
    assert.match(p.proposed, DATE, `${p.id} proposed`);
    assert.match(p.lastChecked, /^\d{4}-\d{2}-\d{2}$/, `${p.id} lastChecked`);
    assert.ok(p.lastChecked <= PROPOSALS_CHECKED, `${p.id} checked in the future`);
    assert.ok(p.sources.length >= 1, `${p.id} sources`);
    for (const s of p.sources) {
      assert.match(s.url, /^https:\/\//, `${p.id} url`);
      if (s.date) assert.match(s.date, /^\d{4}-\d{2}-\d{2}$/, `${p.id} source date`);
    }
    assert.ok(p.ifActivated.length >= 1 && p.summary.length > 20, p.id);
    assert.doesNotMatch(p.summary + p.ifActivated.join(" "), /quantum-proof|will activate|is coming/i, p.id);
  }
});

test("proposals by address type", () => {
  assert.deepEqual(proposalsFor("p2pk").map((p) => p.id), ["bip-361", "hourglass", "qramp"]);
  assert.deepEqual(proposalsFor("p2wpkh").map((p) => p.id), ["bip-361", "qramp"]);
  assert.deepEqual(proposalsFor("witness-future"), []);
  assert.deepEqual(proposalsFor("p2mr-draft").map((p) => p.id), ["bip-360"]);
  assert.match(formatProposals(), /None is active on mainnet/);
});

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (s: string) => out.push(s), err: (s: string) => err.push(s) }, out, err };
}

test("explain --proposals, all and for one address", async () => {
  const a = io();
  assert.equal(await main(["explain", "--proposals"], a.io as never), 0);
  assert.match(a.out.join("\n"), /BIP-361/);
  assert.match(a.out.join("\n"), /SHRINCS/);
  const b = io();
  // a P2TR address (BIP-86 test vector)
  assert.equal(await main(["explain", "--proposals", "--json", "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr"], b.io as never), 0);
  const j = JSON.parse(b.out.join(""));
  assert.deepEqual(j.active, []);
  assert.deepEqual(j.proposals.map((p: { id: string }) => p.id), ["bip-361", "qramp"]);
  const c = io();
  assert.equal(await main(["explain", "--proposals", "p2ms"], c.io as never), 0);
  assert.match(c.out.join("\n"), /No tracked proposal/);
});
