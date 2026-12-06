/** Plain-text and JSON renderings of audits and move plans. */
import { describeSats, formatBtc } from "./amount.js";
import type { AuditReport, AddressAudit } from "./audit.js";
import type { ScanReport } from "./scan.js";
import type { MovePlan } from "./plan.js";
import { explainType, STAY_SAFE } from "./explain.js";

/** JSON with bigints as decimal strings and bytes as hex. */
export function toJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_k, v) => (typeof v === "bigint" ? v.toString() : v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v),
    2,
  );
}

const LABEL: Record<AddressAudit["exposure"], string> = {
  exposed: "EXPOSED",
  hidden: "hidden",
  empty: "empty",
  "not-active": "NOT ACTIVE",
  unread: "unread",
};

function line(a: AddressAudit): string {
  const where = a.origin ? ` [${a.origin.branch} ${a.origin.index}${a.origin.path ? ` ${a.origin.path}` : ""}]` : "";
  const amount = a.exposure === "exposed" ? ` ${formatBtc(a.atRisk)} BTC at risk` : a.exposure === "hidden" ? ` ${formatBtc(a.hidden)} BTC` : "";
  return `  ${LABEL[a.exposure].padEnd(10)} ${a.type.padEnd(7)} ${a.address}${where}${amount}\n             ${a.reason}${a.error ? `\n             note: ${a.error}` : ""}`;
}

export function formatAudit(r: AuditReport | ScanReport, o: { all?: boolean } = {}): string {
  const out: string[] = [`Audit (${r.network}), watch-only, ${r.requests} API request${r.requests === 1 ? "" : "s"}`];
  if ("branches" in r) {
    for (const b of r.branches) {
      out.push(`  ${b.branch}: ${b.scanned} address${b.scanned === 1 ? "" : "es"} checked, last used index ${b.lastUsed}${b.stopped ? ` (stopped: ${b.stopped})` : ""}`);
    }
  }
  const shown = o.all ? r.addresses : r.addresses.filter((a) => a.exposure !== "empty" || (a.activity?.txCount ?? 0) > 0 || !a.origin);
  out.push("");
  for (const a of shown) out.push(line(a));
  const hiddenEmpty = r.addresses.length - shown.length;
  if (hiddenEmpty > 0) out.push(`  (${hiddenEmpty} unused derived address${hiddenEmpty === 1 ? "" : "es"} not shown; --all lists them)`);
  out.push("");
  if (r.exposedUtxos.length) {
    out.push(`Coins behind a revealed public key: ${r.exposedUtxos.length}, ${describeSats(r.totals.atRisk)}`);
    for (const u of r.exposedUtxos) out.push(`  ${`${u.txid}:${u.vout}`.padEnd(70)}  ${formatBtc(u.value).padStart(14)} BTC  ${u.type}  ${u.address}${u.confirmed ? "" : "  (unconfirmed)"}`);
    out.push("", 'Next: "plan-move" builds an unsigned PSBT that moves them to a fresh address from your wallet.');
  } else out.push("No coins found behind a revealed public key.");
  if (r.totals.hidden > 0n) out.push(`Held on addresses whose key is still hidden: ${describeSats(r.totals.hidden)}. Leave them; spend each address in full when you move.`);
  if (r.totals.unread > 0) out.push(`${r.totals.unread} address${r.totals.unread === 1 ? "" : "es"} could not be read; run again later.`);
  out.push("", STAY_SAFE);
  return out.join("\n");
}

export function formatPlan(p: MovePlan, o: { dryRun?: boolean; files?: string[] } = {}): string {
  const out: string[] = [
    `${o.dryRun ? "Dry run: nothing written. " : ""}Move plan: ${p.psbts.length} unsigned PSBT${p.psbts.length === 1 ? "" : "s"}, fee rate ${p.feeRate} sat/vB (${p.feeSource}), lock time ${p.lockTime}`,
    "",
  ];
  p.psbts.forEach((x, n) => {
    out.push(`PSBT ${n + 1}${o.files?.[n] ? `: ${o.files[n]}` : ""}`);
    for (const i of x.inputs) out.push(`  in   ${`${i.txid}:${i.vout}`.padEnd(70)}  ${formatBtc(i.value).padStart(14)} BTC  ${i.type}  ${i.address}${i.path ? `  ${i.path}` : ""}`);
    out.push(`  out  ${x.destination}  ${formatBtc(x.send)} BTC (${explainType(x.destinationType).name})`);
    out.push(`  fee  ${describeSats(x.fee)} for ~${x.vbytes} vB (${x.effectiveRate.toFixed(2)} sat/vB)${x.sizeAssumed ? ", size partly estimated" : ""}`);
    out.push("");
  });
  out.push(`Total: ${describeSats(p.totals.inputTotal)} in, ${describeSats(p.totals.send)} out, ${describeSats(p.totals.fee)} fee`);
  if (p.warnings.length) out.push("", "Warnings:", ...p.warnings.map((w) => `  - ${w}`));
  out.push("", ...p.notes.map((n) => `- ${n}`));
  return out.join("\n");
}
