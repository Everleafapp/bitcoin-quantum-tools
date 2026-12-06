import { parseArgs } from "node:util";
import { checkDestinations } from "../destinations.js";
import { resolveFeeRate, FEE_PRESETS } from "../fees.js";
import { planMove, type SplitMode } from "../plan.js";
import { formatAudit, formatPlan, toJson } from "../report.js";
import { CHAIN_HELP, CHAIN_OPTIONS, chainFrom, intOption, UsageError, type Io } from "./util.js";
import { WATCH_HELP, WATCH_OPTIONS, watch } from "./inputs.js";

export const PLAN_HELP = `bitcoin-quantum-tools plan-move <inputs...> --to <fresh address> --fee-rate <rate> [options]

Audits the inputs (like "audit"), then builds an unsigned PSBT (BIP-174) that moves every coin found behind a
revealed public key to fresh, never-used addresses you supply from your own wallet. It never asks for a private
key, never signs and never broadcasts: load the PSBT into your wallet, check it, sign and broadcast there.

${WATCH_HELP}

Where and how:
  --to <address>         a fresh address from your own wallet; repeat with --split per-address
  --fee-rate <rate>      sat/vB (e.g. 3 or 2.5), or ${FEE_PRESETS.join(", ")} (read from the API)
  --split <mode>         single (default): one PSBT to one address
                         per-address: one PSBT per swept address, each to its own --to (does not link them)
  --coin <txid:vout>     only move these coins (repeatable); default every exposed coin
  --out <path>           write the PSBT(s) here (base64; "-1", "-2" ... added when there are several).
                         Without --out the PSBT is printed.
  --dry-run              show the plan and fees, write nothing
  --allow-taproot        accept a Taproot destination (its key is visible as soon as coins arrive)
  --allow-high-fee       accept fee rates above 500 sat/vB or fees above half the amount
  --skip-fresh-check     do not check destinations for past use (you must be sure they are fresh)
  --lock-time <height>   set nLockTime (default: the current block height)

${CHAIN_HELP}

Example:
  plan-move zpub6r... --to bc1q<fresh> --fee-rate hour --out sweep.psbt`;

export async function planMoveCommand(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      ...CHAIN_OPTIONS,
      ...WATCH_OPTIONS,
      to: { type: "string", multiple: true },
      "fee-rate": { type: "string" },
      split: { type: "string", default: "single" },
      coin: { type: "string", multiple: true },
      out: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "allow-taproot": { type: "boolean", default: false },
      "allow-high-fee": { type: "boolean", default: false },
      "skip-fresh-check": { type: "boolean", default: false },
      "lock-time": { type: "string" },
    },
  });
  if (values.help) return io.out(PLAN_HELP), 0;
  if (!values.to?.length) throw new UsageError("--to <fresh address> is required: a never-used address from your own wallet");
  if (!values["fee-rate"]) throw new UsageError(`--fee-rate is required: sat/vB, or one of ${FEE_PRESETS.join(", ")}`);
  if (values.split !== "single" && values.split !== "per-address") throw new UsageError("--split must be single or per-address");
  const lockTime = values["lock-time"] === undefined ? undefined : intOption(values["lock-time"], "lock-time", 0);
  const coins = values.coin?.map((c) => {
    if (!/^[0-9a-f]{64}:\d+$/.test(c)) throw new UsageError(`--coin must be txid:vout, got ${c.slice(0, 80)}`);
    return c;
  });
  if (values.out && io.exists?.(values.out)) throw new UsageError(`${values.out} already exists: choose another --out`);

  const { net, chain } = chainFrom(values, io);
  const report = await watch(positionals, values, net, chain, io);
  let utxos = report.exposedUtxos;
  if (coins) {
    const want = new Set(coins);
    const missing = coins.filter((c) => !utxos.some((u) => `${u.txid}:${u.vout}` === c));
    if (missing.length) throw new UsageError(`not among the exposed coins found: ${missing.join(", ")}`);
    utxos = utxos.filter((u) => want.has(`${u.txid}:${u.vout}`));
  }
  if (!utxos.length) {
    io.out(values.json ? toJson({ audit: report, plan: null }) : formatAudit(report) + "\n\nNothing to move.");
    return 0;
  }
  if (report.totals.unread > 0 && !values.json) io.err(`warning: ${report.totals.unread} address(es) could not be read; coins there are not in this plan.`);

  const fee = await resolveFeeRate(values["fee-rate"], chain);
  const dest = await checkDestinations(values.to, {
    net,
    chain: values["skip-fresh-check"] ? null : chain,
    sources: new Set(report.addresses.map((a) => a.address)),
    allowTaproot: values["allow-taproot"],
  });
  const plan = await planMove({
    utxos,
    destinations: dest.addresses,
    feeRate: fee.rate,
    feeSource: fee.source,
    net,
    chain,
    split: values.split as SplitMode,
    allowHighFee: values["allow-high-fee"],
    lockTime,
  });
  plan.warnings.unshift(...dest.warnings);

  let files: string[] | undefined;
  if (values.out && !values["dry-run"]) {
    if (!io.writeFile) throw new UsageError("writing files is not available here");
    const base = values.out.replace(/\.psbt$/, "");
    files = plan.psbts.length === 1 ? [values.out] : plan.psbts.map((_, n) => `${base}-${n + 1}.psbt`);
    files.forEach((f, n) => io.writeFile!(f, plan.psbts[n].psbt + "\n"));
  }
  if (values.json) {
    io.out(toJson({ dryRun: values["dry-run"], files: files ?? null, plan: values["dry-run"] ? { ...plan, psbts: plan.psbts.map(({ psbt: _p, ...rest }) => rest) } : plan }));
    return 0;
  }
  io.out(formatPlan(plan, { dryRun: values["dry-run"], files }));
  if (!values["dry-run"] && !files) {
    io.out("");
    plan.psbts.forEach((p, n) => io.out(`PSBT ${n + 1} (base64):\n${p.psbt}`));
  }
  return 0;
}
