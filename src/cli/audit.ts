import { parseArgs } from "node:util";
import { formatAudit, toJson } from "../report.js";
import { CHAIN_HELP, CHAIN_OPTIONS, chainFrom, type Io } from "./util.js";
import { WATCH_HELP, WATCH_OPTIONS, watch } from "./inputs.js";

export const AUDIT_HELP = `bitcoin-quantum-tools audit <inputs...> [options]

Lists the coins that sit behind a public key already visible on-chain: p2pk, bare multisig and Taproot outputs,
and hashed addresses (p2pkh, p2wpkh, p2sh, p2wsh) that have spent before. Reads public data only.

${WATCH_HELP}

Output:
  --all                  also list unused derived addresses

${CHAIN_HELP}

Examples:
  audit bc1q... 1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa
  audit zpub6r...
  audit "wpkh([73c5da0a/84h/0h/0h]xpub6C.../<0;1>/*)"`;

export async function auditCommand(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { ...CHAIN_OPTIONS, ...WATCH_OPTIONS, all: { type: "boolean", default: false } },
  });
  if (values.help) return io.out(AUDIT_HELP), 0;
  const { net, chain } = chainFrom(values, io);
  const report = await watch(positionals, values, net, chain, io);
  io.out(values.json ? toJson(report) : formatAudit(report, { all: values.all }));
  return 0;
}
