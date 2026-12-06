import { test } from "node:test";
import assert from "node:assert/strict";
import { formatAudit, formatPlan, toJson } from "../src/report.js";
import type { AuditReport } from "../src/audit.js";
import type { MovePlan } from "../src/plan.js";

const report: AuditReport = {
  network: "mainnet",
  addresses: [
    {
      address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu",
      type: "p2wpkh",
      exposure: "exposed",
      reason: "Pay to witness public key hash (native SegWit): a spend already revealed its public key.",
      exposedUtxos: [],
      atRisk: 100_000n,
      hidden: 0n,
    },
    { address: "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g", type: "p2wpkh", exposure: "hidden", reason: "never spent", exposedUtxos: [], atRisk: 0n, hidden: 70_000n },
  ],
  exposedUtxos: [
    {
      txid: "11".repeat(32),
      vout: 1,
      value: 100_000n,
      confirmed: true,
      address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu",
      type: "p2wpkh",
      script: new Uint8Array([0, 20]),
    },
  ],
  totals: { atRisk: 100_000n, hidden: 70_000n, exposedAddresses: 1, hiddenAddresses: 1, unread: 0 },
  requests: 3,
  checkedAt: 0,
};

test("audit text lists exposed coins, hidden balance and the honest summary", () => {
  const t = formatAudit(report);
  assert.match(t, /EXPOSED\s+p2wpkh\s+bc1qcr8te/);
  assert.match(t, /0\.001 BTC at risk/);
  assert.match(t, /Coins behind a revealed public key: 1, 0\.001 BTC \(100,000 sat\)/);
  assert.match(t, /1{64}:1/);
  assert.match(t, /plan-move/);
  assert.match(t, /key is still hidden: 0\.0007 BTC/);
  assert.match(t, /never been revealed/);
});

test("audit with nothing exposed says so", () => {
  const t = formatAudit({ ...report, exposedUtxos: [], totals: { ...report.totals, atRisk: 0n } });
  assert.match(t, /No coins found behind a revealed public key/);
});

test("JSON output turns bigints into strings and bytes into hex", () => {
  const j = JSON.parse(toJson(report));
  assert.equal(j.totals.atRisk, "100000");
  assert.equal(j.exposedUtxos[0].script, "0014");
});

test("plan text shows inputs, output, fee, warnings and notes", () => {
  const plan: MovePlan = {
    psbts: [
      {
        psbt: "cHNidP8=",
        destination: "bc1qggnasd834t54yulsep6fta8lpjekv4zj6gv5rf",
        destinationType: "p2wpkh",
        sources: ["bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"],
        inputs: [{ txid: "11".repeat(32), vout: 1, value: 100_000n, address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu", type: "p2wpkh", path: "m/84h/0h/0h/0/0" }],
        inputTotal: 100_000n,
        fee: 220n,
        send: 99_780n,
        vbytes: 110,
        sizeAssumed: false,
        effectiveRate: 2,
      },
    ],
    feeRate: 2,
    feeSource: "set by you",
    lockTime: 870000,
    totals: { inputs: 1, inputTotal: 100_000n, fee: 220n, send: 99_780n },
    warnings: ["something to know"],
    notes: ["This PSBT is unsigned."],
  };
  const t = formatPlan(plan, { dryRun: true, files: ["sweep-1.psbt"] });
  assert.match(t, /^Dry run: nothing written/);
  assert.match(t, /PSBT 1: sweep-1\.psbt/);
  assert.match(t, /out  bc1qggnasd834t54yulsep6fta8lpjekv4zj6gv5rf  0\.0009978 BTC/);
  assert.match(t, /fee  0\.0000022 BTC \(220 sat\) for ~110 vB \(2\.00 sat\/vB\)/);
  assert.match(t, /m\/84h\/0h\/0h\/0\/0/);
  assert.match(t, /Warnings:\n  - something to know/);
});
