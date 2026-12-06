import { readFileSync } from "node:fs";
import { mockFetch } from "./mock-esplora.js";

type Quad = [number, number, number, number];
export interface WalletFixture {
  addresses: Record<string, { stats: { chain: Quad; mempool: Quad }; utxo: unknown[] }>;
  scripthashes?: Record<string, { stats: { chain: Quad; mempool: Quad }; utxo: unknown[] }>;
  tx?: Record<string, string>;
  fees?: Record<string, number>;
  tip?: number;
}

export function loadFixture(name: string): WalletFixture {
  return JSON.parse(readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url), "utf8"));
}

const stats = ([fc, fs, sc, ss]: Quad) => ({ funded_txo_count: fc, funded_txo_sum: fs, spent_txo_count: sc, spent_txo_sum: ss, tx_count: fc + sc });

/** An offline Esplora answering from a fixture: unknown addresses have no history, unknown txs are 404. */
export function fixtureFetch(fx: WalletFixture) {
  const empty = { stats: { chain: [0, 0, 0, 0] as Quad, mempool: [0, 0, 0, 0] as Quad }, utxo: [] };
  return mockFetch((path) => {
    let m = /^\/(address|scripthash)\/([^/]+)(\/utxo)?$/.exec(path);
    if (m) {
      const rec = (m[1] === "address" ? fx.addresses[m[2]] : fx.scripthashes?.[m[2]]) ?? empty;
      return m[3] ? rec.utxo : { chain_stats: stats(rec.stats.chain), mempool_stats: stats(rec.stats.mempool) };
    }
    m = /^\/tx\/([0-9a-f]{64})\/hex$/.exec(path);
    if (m) return fx.tx?.[m[1]];
    if (path === "/v1/fees/recommended") return fx.fees;
    if (path === "/blocks/tip/height") return fx.tip === undefined ? undefined : String(fx.tip);
    return undefined;
  });
}
