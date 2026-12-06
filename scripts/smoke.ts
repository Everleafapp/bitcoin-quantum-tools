/**
 * Manual smoke test against the real public APIs. Read-only (GET requests only), slow on purpose, never run by
 * "npm test". Run it yourself with:  npm run smoke
 *
 * It checks that the live Esplora answers still have the shape this tool expects.
 */
import { main } from "../src/cli/main.js";
import type { Io } from "../src/cli/util.js";

const GENESIS_KEY =
  "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";
// Example addresses listed in BIP-360's table of output types.
const BIP360_P2TR = "bc1p92aslsnseq786wxfk3ekra90ds9ku47qttupfjsqmmj4z82xdq4q3rr58u";
const BIP360_P2WPKH = "bc1qsnh5ktku9ztqeqfr89yrqjd05eh58nah884mku";

const lines: string[] = [];
const io: Io = {
  out: (s) => lines.push(s),
  err: (s) => lines.push(`[stderr] ${s}`),
  env: process.env,
  writeFile: () => {
    throw new Error("the smoke test writes nothing");
  },
};

const steps: [string, string[], (out: string) => boolean][] = [
  ["audit: the genesis block key is p2pk and exposed", ["audit", "--json", "--min-interval-ms", "1000", GENESIS_KEY], (o) => JSON.parse(o).addresses[0].exposure === "exposed"],
  ["audit: 1A1zP1... has never spent, so its key is hidden", ["audit", "--json", "--min-interval-ms", "1000", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"], (o) => JSON.parse(o).addresses[0].exposure === "hidden"],
  [
    "audit: BIP-360's example Taproot and SegWit addresses",
    ["audit", "--json", "--min-interval-ms", "1000", BIP360_P2TR, BIP360_P2WPKH],
    (o) => JSON.parse(o).addresses.every((a: { exposure: string }) => a.exposure !== "unread"),
  ],
  ["explain: offline", ["explain", "p2tr"], (o) => /always visible/.test(o)],
];

let failed = 0;
for (const [name, args, ok] of steps) {
  lines.length = 0;
  const code = await main(args, io);
  const out = lines.join("\n");
  let pass = code === 0;
  try {
    pass = pass && ok(out);
  } catch {
    pass = false;
  }
  console.log(`${pass ? "ok  " : "FAIL"} ${name}`);
  if (!pass) failed++, console.log(out.slice(0, 2000));
}
process.exit(failed ? 1 : 0);
