import { test } from "node:test";
import assert from "node:assert/strict";
import { main } from "../src/cli/main.js";
import { decodePsbt, summarisePsbt } from "../src/psbt.js";
import { parseAddress } from "../src/address.js";
import { capture } from "./support/io.js";
import { fixtureFetch, type WalletFixture } from "./support/fixture-esplora.js";
import { prevTx } from "./support/prev-tx.js";

const API = ["--api", "https://esplora.test/api"];
const REUSED = "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu";
const TAPROOT = "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr";
const HIDDEN = "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g";
const FRESH = "bc1qggnasd834t54yulsep6fta8lpjekv4zj6gv5rf";
const FRESH2 = "bc1qp59yckz4ae5c4efgw2s5wfyvrz0ala7rgvuz8z";

/** A fixture whose UTXOs point at real (synthetic) previous transactions. */
function wallet(): WalletFixture {
  const a = prevTx(parseAddress(REUSED)!.script, 100_000n, 1, 21);
  const b = prevTx(parseAddress(TAPROOT)!.script, 42_000n, 0, 22);
  const c = prevTx(parseAddress(HIDDEN)!.script, 70_000n, 0, 23);
  const u = (p: typeof a, vout: number, value: number) => [{ txid: p.txid, vout, value, status: { confirmed: true, block_height: 860000 } }];
  return {
    addresses: {
      [REUSED]: { stats: { chain: [2, 150000, 1, 50000], mempool: [0, 0, 0, 0] }, utxo: u(a, 1, 100000) },
      [TAPROOT]: { stats: { chain: [1, 42000, 0, 0], mempool: [0, 0, 0, 0] }, utxo: u(b, 0, 42000) },
      [HIDDEN]: { stats: { chain: [1, 70000, 0, 0], mempool: [0, 0, 0, 0] }, utxo: u(c, 0, 70000) },
    },
    tx: { [a.txid]: a.hex, [b.txid]: b.hex, [c.txid]: c.hex },
    fees: { fastestFee: 12, halfHourFee: 8, hourFee: 5, economyFee: 2, minimumFee: 1 },
    tip: 870123,
  };
}

test("plan-move prints an unsigned PSBT that moves only the exposed coins", async () => {
  const f = fixtureFetch(wallet());
  const io = capture({ fetch: f });
  assert.equal(await main(["plan-move", ...API, REUSED, TAPROOT, HIDDEN, "--to", FRESH, "--fee-rate", "2"], io), 0);
  const t = io.text();
  assert.match(t, /Move plan: 1 unsigned PSBT, fee rate 2 sat\/vB \(set by you\), lock time 870123/);
  assert.match(t, /belong to one owner/);
  const b64 = /PSBT 1 \(base64\):\n(\S+)/.exec(t)![1];
  const s = summarisePsbt(decodePsbt(b64));
  assert.equal(s.unsigned, true);
  assert.equal(s.inputs.length, 2); // the hidden address is left alone
  assert.equal(s.inputs.reduce((x, i) => x + i.value!, 0n), 142_000n);
  assert.equal(s.fee, 334n); // 10.5 + 68 + 57.5 + 31 = 167 vB at 2 sat/vB
  // Only GET requests were made, and nothing was broadcast.
  assert.ok(f.calls.every((c: string) => !/\/tx$/.test(c)));
});

test("--out writes one file per PSBT, never overwriting; --split per-address", async () => {
  const io = capture({ fetch: fixtureFetch(wallet()) });
  const args = ["plan-move", ...API, REUSED, TAPROOT, "--to", FRESH, "--to", FRESH2, "--split", "per-address", "--fee-rate", "hour", "--out", "sweep.psbt"];
  assert.equal(await main(args, io), 0);
  assert.deepEqual(Object.keys(io.files).sort(), ["sweep-1.psbt", "sweep-2.psbt"]);
  for (const f of ["sweep-1.psbt", "sweep-2.psbt"]) assert.equal(summarisePsbt(decodePsbt(io.files[f])).unsigned, true);
  assert.match(io.text(), /fee rate 5 sat\/vB \(hour \(from the API\)\)/);
  assert.ok(!/belong to one owner/.test(io.text()));
  assert.ok(!/base64/.test(io.text()));

  const again = capture({ fetch: fixtureFetch(wallet()), files: { "sweep.psbt": "x" } });
  assert.equal(await main(["plan-move", ...API, REUSED, "--to", FRESH, "--fee-rate", "1", "--out", "sweep.psbt"], again), 64);
  assert.match(again.stderr[0], /already exists/);
});

test("--dry-run writes nothing and prints no PSBT; --json omits it too", async () => {
  const io = capture({ fetch: fixtureFetch(wallet()) });
  assert.equal(await main(["plan-move", ...API, REUSED, "--to", FRESH, "--fee-rate", "1", "--out", "s.psbt", "--dry-run"], io), 0);
  assert.deepEqual(io.files, {});
  assert.match(io.text(), /^Dry run: nothing written/);
  assert.ok(!/cHNidP8/.test(io.text()));
  const j = capture({ fetch: fixtureFetch(wallet()) });
  assert.equal(await main(["plan-move", ...API, REUSED, "--to", FRESH, "--fee-rate", "1", "--dry-run", "--json"], j), 0);
  const parsed = JSON.parse(j.text());
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.plan.psbts[0].psbt, undefined);
  assert.equal(parsed.plan.psbts[0].fee, "110");
});

test("--coin picks coins; unknown coins are refused", async () => {
  const w = wallet();
  const tr = (w.addresses[TAPROOT].utxo[0] as { txid: string }).txid;
  const io = capture({ fetch: fixtureFetch(w) });
  assert.equal(await main(["plan-move", ...API, REUSED, TAPROOT, "--to", FRESH, "--fee-rate", "1", "--coin", `${tr}:0`, "--json"], io), 0);
  const p = JSON.parse(io.text()).plan;
  assert.equal(p.psbts[0].inputs.length, 1);
  assert.equal(p.psbts[0].inputs[0].type, "p2tr");
  const bad = capture({ fetch: fixtureFetch(w) });
  assert.equal(await main(["plan-move", ...API, REUSED, "--to", FRESH, "--fee-rate", "1", "--coin", `${"ab".repeat(32)}:0`], bad), 64);
});

test("destinations: used, Taproot, or a swept address are refused", async () => {
  const used = capture({ fetch: fixtureFetch(wallet()) });
  assert.equal(await main(["plan-move", ...API, REUSED, "--to", HIDDEN, "--fee-rate", "1"], used), 1);
  assert.match(used.stderr[0], /used before/);
  const tr = capture({ fetch: fixtureFetch(wallet()) });
  assert.equal(await main(["plan-move", ...API, REUSED, "--to", "bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh", "--fee-rate", "1"], tr), 1);
  assert.match(tr.stderr[0], /--allow-taproot/);
  const swept = capture({ fetch: fixtureFetch(wallet()) });
  assert.equal(await main(["plan-move", ...API, REUSED, "--to", REUSED, "--fee-rate", "1", "--skip-fresh-check"], swept), 1);
  assert.match(swept.stderr[0], /being swept/);
});

test("nothing exposed: no plan, exit 0", async () => {
  const io = capture({ fetch: fixtureFetch(wallet()) });
  assert.equal(await main(["plan-move", ...API, HIDDEN, "--to", FRESH, "--fee-rate", "1"], io), 0);
  assert.match(io.text(), /Nothing to move/);
});

test("usage errors", async () => {
  for (const [args, re] of [
    [["plan-move", REUSED, "--fee-rate", "1"], /--to/],
    [["plan-move", REUSED, "--to", FRESH], /--fee-rate is required/],
    [["plan-move", REUSED, "--to", FRESH, "--fee-rate", "1", "--split", "random"], /--split/],
    [["plan-move", REUSED, "--to", FRESH, "--fee-rate", "1", "--coin", "nope"], /txid:vout/],
  ] as [string[], RegExp][]) {
    const io = capture();
    assert.equal(await main(args, io), 64, args.join(" "));
    assert.match(io.stderr.join("\n"), re);
  }
});
