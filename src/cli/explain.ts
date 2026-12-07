import { parseArgs } from "node:util";
import { ADDRESS_TYPES, EXPLANATIONS, STAY_SAFE, explain, type Explanation } from "../explain.js";
import { refuseSecrets } from "../secrets.js";
import { toJson } from "../report.js";
import { UsageError, type Io } from "./util.js";
import { PROPOSALS, formatProposals, proposalsFor, PROPOSALS_CHECKED } from "../proposals.js";
import type { AddressType } from "../address.js";

export const EXPLAIN_HELP = `bitcoin-quantum-tools explain [address | public key | type ...]

Explains, in plain words, what an output type shows of its public key and when.
With no argument, lists every type. Works offline: no API call is made.

Examples:
  explain bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr
  explain p2wpkh
  explain

Options:
  --proposals  the Bitcoin proposals about quantum computers (BIP-360, BIP-361, Hourglass, QRAMP, SHRINCS),
               dated, with sources; with an address or type, only those that would affect it
  --json       machine-readable output`;

const VISIBLE: Record<Explanation["visibility"], string> = {
  always: "always visible",
  "after-spend": "hidden until the first spend",
  "not-active": "not an active output type",
  "no-key": "no key",
};

function render(e: Explanation, subject?: string): string {
  return [
    subject ? `${subject}\n  type:        ${e.type} (${e.name})` : `${e.type}: ${e.name}`,
    `  looks like:  ${e.looksLike}`,
    `  public key:  ${VISIBLE[e.visibility]}`,
    `  on chain:    ${e.onChain}`,
    `  exposure:    ${e.exposure}`,
    `  what to do:  ${e.advice}`,
  ].join("\n");
}

export async function explainCommand(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: "boolean", default: false }, proposals: { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false } } });
  if (values.help) return io.out(EXPLAIN_HELP), 0;
  if (values.proposals) {
    let list = [...PROPOSALS];
    if (positionals.length) {
      const types = new Set(positionals.map((p) => {
        refuseSecrets(p);
        try {
          return explain(p).explanation.type;
        } catch (e) {
          throw new UsageError(`${(e as Error).message}: ${p.slice(0, 90)}`);
        }
      }));
      list = list.filter((x) => [...types].some((t) => proposalsFor(t as AddressType).includes(x)));
    }
    if (values.json) return io.out(toJson({ checked: PROPOSALS_CHECKED, active: [], proposals: list })), 0;
    io.out(list.length ? formatProposals(list) : `No tracked proposal would directly affect this type (checked ${PROPOSALS_CHECKED}).`);
    return 0;
  }
  if (!positionals.length) {
    const list = ADDRESS_TYPES.map((t) => EXPLANATIONS[t]).concat(EXPLANATIONS.p2ms);
    if (values.json) return io.out(toJson({ types: list, summary: STAY_SAFE })), 0;
    io.out(list.map((e) => render(e)).join("\n\n") + `\n\n${STAY_SAFE}`);
    return 0;
  }
  const results = positionals.map((p) => {
    refuseSecrets(p);
    try {
      return { input: p, ...explain(p) };
    } catch (e) {
      throw new UsageError(`${(e as Error).message}: ${p.slice(0, 90)}`);
    }
  });
  if (values.json) {
    io.out(toJson(results.map((r) => ({ input: r.input, address: r.address?.address ?? null, chain: r.address?.chain ?? null, ...r.explanation }))));
    return 0;
  }
  io.out(results.map((r) => render(r.explanation, r.address ? r.address.address : undefined)).join("\n\n") + `\n\n${STAY_SAFE}`);
  return 0;
}
