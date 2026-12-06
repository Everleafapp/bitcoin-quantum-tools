import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { ChainReader } from "../chain.js";
import { Esplora, type FetchLike } from "../esplora.js";
import { PoliteLimiter, realClock, type Clock } from "../limiter.js";
import { network, type Network } from "../network.js";

/** Everything a command touches outside itself, so tests can run offline. */
export interface Io {
  out(s: string): void;
  err(s: string): void;
  env: Record<string, string | undefined>;
  fetch?: FetchLike;
  clock?: Clock;
  readFile?(path: string): string;
  writeFile?(path: string, data: string): void;
  exists?(path: string): boolean;
}

export const defaultIo: Io = {
  out: (s) => process.stdout.write(s + "\n"),
  err: (s) => process.stderr.write(s + "\n"),
  env: process.env,
  readFile: (p) => readFileSync(p, "utf8"),
  // 0o600: a PSBT shows which coins you own and where they go.
  writeFile: (p, d) => writeFileSync(p, d, { mode: 0o600, flag: "wx" }),
  exists: (p) => existsSync(p),
};

export class UsageError extends Error {}

/** Options shared by the commands that read the chain. */
export const CHAIN_OPTIONS = {
  network: { type: "string", default: "mainnet" },
  api: { type: "string", multiple: true },
  "min-interval-ms": { type: "string", default: "250" },
  "timeout-ms": { type: "string", default: "15000" },
  json: { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
} as const;

export const CHAIN_HELP = `Network and API:
  --network <name>       mainnet (default), testnet, testnet4, signet, regtest
  --api <url>            an Esplora API base URL; repeat for fallbacks (default: mempool.space, then blockstream.info).
                         Also BQT_API (comma-separated).
  --min-interval-ms <n>  gap between requests, at least 100 (default 250: at most 4 requests a second)
  --timeout-ms <n>       per-request timeout (default 15000)
  --json                 machine-readable output`;

export function intOption(v: string | undefined, name: string, min: number): number {
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < min) throw new UsageError(`--${name} must be a whole number >= ${min}`);
  return Number(v);
}

export function chainFrom(values: { network?: string; api?: string[]; "min-interval-ms"?: string; "timeout-ms"?: string }, io: Io): { net: Network; chain: ChainReader } {
  let net: Network;
  try {
    net = network(values.network ?? "mainnet");
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  const fromEnv = io.env.BQT_API?.split(",").map((s) => s.trim()).filter(Boolean);
  const bases = values.api?.length ? values.api : fromEnv?.length ? fromEnv : net.esplora;
  if (!bases.length) throw new UsageError(`${net.name} has no public API: pass --api <url> for your own Esplora`);
  const clock = io.clock ?? realClock;
  const limiter = new PoliteLimiter({ minIntervalMs: intOption(values["min-interval-ms"], "min-interval-ms", 100), clock });
  const api = new Esplora({ bases, fetch: io.fetch, limiter, clock, timeoutMs: intOption(values["timeout-ms"], "timeout-ms", 1000) });
  return { net, chain: new ChainReader(api) };
}
