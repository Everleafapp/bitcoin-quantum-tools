/**
 * Transaction size and fee estimates for a sweep. Sizes are worst-case (72-byte signatures) so the real fee rate is
 * never below the one you chose.
 */
import type { AddressType } from "./address.js";
import type { ChainReader, FeeRates } from "./chain.js";

export interface InputSize {
  vbytes: number;
  /** True when the size is a guess because the spending script is not known (p2sh, p2wsh, bare multisig). */
  assumed: boolean;
  witness: boolean;
}

/** Virtual size of one input when spent. `nested` marks a p2sh input known to wrap p2wpkh. */
export function inputSize(type: AddressType | "p2ms", nested = false): InputSize {
  switch (type) {
    case "p2pkh":
      return { vbytes: 148, assumed: false, witness: false };
    case "p2pk":
      return { vbytes: 114, assumed: false, witness: false };
    case "p2wpkh":
      return { vbytes: 68, assumed: false, witness: true };
    case "p2tr":
      return { vbytes: 57.5, assumed: false, witness: true };
    case "p2sh":
      // A p2sh-p2wpkh input is 91 vB; an unknown p2sh script is assumed to be a 2-of-3 multisig.
      return nested ? { vbytes: 91, assumed: false, witness: true } : { vbytes: 297, assumed: true, witness: false };
    case "p2wsh":
      return { vbytes: 104.5, assumed: true, witness: true }; // 2-of-3 multisig
    case "p2ms":
      return { vbytes: 188, assumed: true, witness: false }; // 2-of-3 bare multisig
    default:
      throw new Error(`cannot spend a ${type} output`);
  }
}

/** Virtual size of one output paying to this type. */
export function outputSize(type: AddressType): number {
  const sizes: Partial<Record<AddressType, number>> = { p2pkh: 34, p2sh: 32, p2wpkh: 31, p2wsh: 43, p2tr: 43 };
  const v = sizes[type];
  if (v === undefined) throw new Error(`cannot pay to a ${type} output`);
  return v;
}

/** The value below which an output of this type is dust and will not relay (Bitcoin Core defaults). */
export function dustLimit(type: AddressType): bigint {
  const limits: Partial<Record<AddressType, bigint>> = { p2pkh: 546n, p2sh: 540n, p2wpkh: 294n, p2wsh: 330n, p2tr: 330n };
  return limits[type] ?? 546n;
}

export interface SizeEstimate {
  vbytes: number;
  /** Some input sizes are guesses (unknown scripts). */
  assumed: boolean;
}

export function estimateVsize(inputs: readonly InputSize[], outputs: readonly AddressType[]): SizeEstimate {
  const varint = (n: number) => (n < 0xfd ? 1 : n <= 0xffff ? 3 : 5);
  const segwit = inputs.some((i) => i.witness);
  let v = 4 + 4 + varint(inputs.length) + varint(outputs.length) + (segwit ? 0.5 : 0);
  for (const i of inputs) v += i.vbytes;
  for (const o of outputs) v += outputSize(o);
  return { vbytes: Math.ceil(v), assumed: inputs.some((i) => i.assumed) };
}

/** Fee for a size at a rate in sat/vB, rounded up to a whole satoshi. */
export function feeFor(vbytes: number, satPerVb: number): bigint {
  return BigInt(Math.ceil(vbytes * satPerVb - 1e-9));
}

export const FEE_PRESETS = ["fastest", "half-hour", "hour", "economy", "minimum"] as const;
export type FeePreset = (typeof FEE_PRESETS)[number];

/** Highest fee rate accepted without --allow-high-fee. */
export const MAX_SANE_RATE = 500;

export function presetRate(rates: FeeRates, p: FeePreset): number {
  return { fastest: rates.fastest, "half-hour": rates.halfHour, hour: rates.hour, economy: rates.economy, minimum: rates.minimum }[p];
}

/** "12" or "12.5" sat/vB, or a preset read from the API. */
export async function resolveFeeRate(input: string, chain?: ChainReader): Promise<{ rate: number; source: string }> {
  const s = input.trim().toLowerCase();
  if ((FEE_PRESETS as readonly string[]).includes(s)) {
    if (!chain) throw new Error("a fee preset needs the API; pass a number of sat/vB instead");
    const rate = presetRate(await chain.feeRates(), s as FeePreset);
    return { rate, source: `${s} (from the API)` };
  }
  if (!/^\d+(\.\d{1,3})?$/.test(s)) throw new Error(`fee rate must be a number of sat/vB or one of ${FEE_PRESETS.join(", ")}`);
  const rate = Number(s);
  if (rate < 0.1) throw new Error("fee rate must be at least 0.1 sat/vB");
  return { rate, source: "set by you" };
}
