/**
 * The chain facts this tool needs, read through Esplora: address activity, UTXOs, raw transactions, fee rates.
 *
 * p2pk outputs have no address, so they are read by script hash (sha256 of the output script, hex, not reversed).
 */
import { hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { Esplora, EsploraError } from "./esplora.js";

export interface Activity {
  /** Outputs received and their total, confirmed plus mempool. */
  fundedCount: number;
  fundedSum: bigint;
  /** Outputs spent and their total, confirmed plus mempool. A spend reveals the key of a hashed address. */
  spentCount: number;
  spentSum: bigint;
  /** Spends still in the mempool (the key is already public once broadcast). */
  mempoolSpentCount: number;
  txCount: number;
  balance: bigint;
}

export interface Utxo {
  txid: string;
  vout: number;
  value: bigint;
  confirmed: boolean;
  height?: number;
}

export interface FeeRates {
  /** sat/vB */
  fastest: number;
  halfHour: number;
  hour: number;
  economy: number;
  minimum: number;
}

export class TooManyUtxos extends Error {
  constructor() {
    super("the API will not list this many UTXOs for one address (mempool.space stops at 500). Use your own Esplora instance with --api.");
    this.name = "TooManyUtxos";
  }
}

interface Stats {
  funded_txo_count: number;
  funded_txo_sum: number;
  spent_txo_count: number;
  spent_txo_sum: number;
  tx_count: number;
}

export function scriptHash(script: Uint8Array): string {
  return hex.encode(sha256(script));
}

/** The Esplora path for an address, or for a p2pk script (which has no address). */
export function targetPath(t: { type: string; address: string; script: Uint8Array }): string {
  return t.type === "p2pk" ? `/scripthash/${scriptHash(t.script)}` : `/address/${t.address}`;
}

const TXID = /^[0-9a-f]{64}$/;

export class ChainReader {
  private readonly txCache = new Map<string, string>();

  constructor(readonly api: Esplora) {}

  async activity(t: { type: string; address: string; script: Uint8Array }): Promise<Activity> {
    const j = await this.api.getJson<{ chain_stats: Stats; mempool_stats: Stats }>(targetPath(t));
    const c = j?.chain_stats;
    const m = j?.mempool_stats;
    if (!c || !m) throw new EsploraError("malformed address answer");
    const fundedSum = BigInt(c.funded_txo_sum) + BigInt(m.funded_txo_sum);
    const spentSum = BigInt(c.spent_txo_sum) + BigInt(m.spent_txo_sum);
    return {
      fundedCount: c.funded_txo_count + m.funded_txo_count,
      fundedSum,
      spentCount: c.spent_txo_count + m.spent_txo_count,
      spentSum,
      mempoolSpentCount: m.spent_txo_count,
      txCount: c.tx_count + m.tx_count,
      balance: fundedSum - spentSum,
    };
  }

  async utxos(t: { type: string; address: string; script: Uint8Array }): Promise<Utxo[]> {
    let list: { txid: string; vout: number; value: number; status?: { confirmed?: boolean; block_height?: number } }[];
    try {
      list = await this.api.getJson(targetPath(t) + "/utxo");
    } catch (e) {
      if (e instanceof EsploraError && /too many/i.test(e.detail ?? e.message)) throw new TooManyUtxos();
      throw e;
    }
    if (!Array.isArray(list)) throw new EsploraError("malformed UTXO answer");
    return list
      .map((u) => {
        if (!TXID.test(u.txid) || !Number.isInteger(u.vout) || !Number.isSafeInteger(u.value)) throw new EsploraError("malformed UTXO entry");
        const out: Utxo = { txid: u.txid, vout: u.vout, value: BigInt(u.value), confirmed: !!u.status?.confirmed };
        if (u.status?.block_height !== undefined) out.height = u.status.block_height;
        return out;
      })
      .sort((a, b) => (a.txid === b.txid ? a.vout - b.vout : a.txid < b.txid ? -1 : 1));
  }

  /** The full previous transaction, hex (legacy inputs need it in the PSBT). */
  async txHex(txid: string): Promise<string> {
    if (!TXID.test(txid)) throw new EsploraError("not a txid");
    const hit = this.txCache.get(txid);
    if (hit) return hit;
    const raw = (await this.api.getText(`/tx/${txid}/hex`)).trim();
    if (!/^([0-9a-f]{2})+$/.test(raw)) throw new EsploraError("malformed transaction hex");
    this.txCache.set(txid, raw);
    return raw;
  }

  async tipHeight(): Promise<number> {
    const h = Number((await this.api.getText("/blocks/tip/height")).trim());
    if (!Number.isSafeInteger(h) || h < 0) throw new EsploraError("malformed tip height");
    return h;
  }

  /** mempool.space's recommended fees, or Esplora's /fee-estimates (targets 1, 3, 6, 144 blocks) as a fallback. */
  async feeRates(): Promise<FeeRates> {
    try {
      const r = await this.api.getJson<Record<string, number>>("/v1/fees/recommended");
      const f: FeeRates = { fastest: r.fastestFee, halfHour: r.halfHourFee, hour: r.hourFee, economy: r.economyFee, minimum: r.minimumFee };
      if (Object.values(f).every((v) => typeof v === "number" && v > 0)) return f;
    } catch {
      /* not mempool.space: try the Esplora estimates */
    }
    const e = await this.api.getJson<Record<string, number>>("/fee-estimates");
    const at = (n: number) => {
      const v = e?.[String(n)];
      if (typeof v !== "number" || !(v > 0)) throw new EsploraError("no fee estimate available");
      return v;
    };
    return { fastest: at(1), halfHour: at(3), hour: at(6), economy: at(144), minimum: Math.min(1, at(144)) };
  }
}
