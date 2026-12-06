import { parseAddress } from "../address.js";
import { checkNetwork } from "../audit.js";
import { parseDescriptor, type WatchSpec } from "../descriptor.js";
import { refuseSecrets } from "../secrets.js";
import type { Network } from "../network.js";
import type { ChainReader } from "../chain.js";
import { scanSpecs, type ScanReport } from "../scan.js";
import type { ScriptKind } from "../xpub.js";
import { intOption, UsageError, type Io } from "./util.js";

export const WATCH_OPTIONS = {
  file: { type: "string", multiple: true },
  script: { type: "string" },
  "gap-limit": { type: "string", default: "20" },
} as const;

export const WATCH_HELP = `What to watch (any mix, watch-only):
  <address>              any Bitcoin address; a raw public key (hex) for p2pk coins
  <xpub|ypub|zpub>       an account key: receive (0/*) and change (1/*) branches are scanned
  <descriptor>           pkh(), wpkh(), sh(wpkh()), tr(KEY) or addr(), with key origin and <0;1> multipath
  --file <path>          read inputs from a file, one per line ("#" starts a comment)
  --script <kind>        script type for a plain xpub/tpub: pkh, sh-wpkh, wpkh or tr
  --gap-limit <n>        stop a branch after n unused addresses in a row (default 20)`;

const DESCRIPTOR = /^(pkh|wpkh|sh|tr|addr)\(|^[xyztuv]pub|^\[/;
const KINDS = ["pkh", "sh-wpkh", "wpkh", "tr"];

export function readInputs(positionals: string[], files: string[] | undefined, io: Io): string[] {
  const out = [...positionals];
  for (const f of files ?? []) {
    if (!io.readFile) throw new UsageError("reading files is not available here");
    const text = io.readFile(f);
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/#(?![0-9a-z]{8}\s*$).*$/, "").trim(); // keep a trailing descriptor checksum
      if (line) out.push(line);
    }
  }
  if (!out.length) throw new UsageError("give at least one address, xpub or descriptor (or --file)");
  return out;
}

export function specsFromInputs(inputs: string[], kind: string | undefined, net: Network): WatchSpec[] {
  if (kind !== undefined && !KINDS.includes(kind)) throw new UsageError(`--script must be one of ${KINDS.join(", ")}`);
  return inputs.map((input) => {
    refuseSecrets(input);
    if (DESCRIPTOR.test(input.trim())) {
      try {
        return parseDescriptor(input, { kind: kind as ScriptKind | undefined });
      } catch (e) {
        throw new UsageError((e as Error).message);
      }
    }
    const a = parseAddress(input);
    if (!a) throw new UsageError(`not an address, public key, xpub or descriptor: ${input.trim().slice(0, 90)}`);
    try {
      checkNetwork(a, net);
    } catch (e) {
      throw new UsageError((e as Error).message);
    }
    return { kind: "addr", source: "address", address: a } as WatchSpec;
  });
}

export async function watch(
  positionals: string[],
  values: { file?: string[]; script?: string; "gap-limit"?: string; json?: boolean },
  net: Network,
  chain: ChainReader,
  io: Io,
): Promise<ScanReport> {
  const specs = specsFromInputs(readInputs(positionals, values.file, io), values.script, net);
  const gapLimit = intOption(values["gap-limit"], "gap-limit", 1);
  let n = 0;
  const ranged = specs.some((s) => s.source === "xpub");
  return scanSpecs(chain, specs, net, {
    gapLimit,
    onAddress: () => {
      if (ranged && !values.json && ++n % 25 === 0) io.err(`  ... ${n} addresses checked`);
    },
  });
}
