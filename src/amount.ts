/** Satoshi amounts as bigint, shown as BTC strings without floating point. */

export const SATS_PER_BTC = 100_000_000n;
/** 21 million BTC: no real amount is larger. */
export const MAX_SATS = 21_000_000n * SATS_PER_BTC;

/** 150000000n -> "1.5", 1n -> "0.00000001", 0n -> "0". */
export function formatBtc(sats: bigint): string {
  const neg = sats < 0n;
  const v = neg ? -sats : sats;
  const frac = (v % SATS_PER_BTC).toString().padStart(8, "0").replace(/0+$/, "");
  return (neg ? "-" : "") + (v / SATS_PER_BTC).toString() + (frac ? "." + frac : "");
}

/** "1.5 BTC (150,000,000 sat)". */
export function describeSats(sats: bigint): string {
  return `${formatBtc(sats)} BTC (${sats.toLocaleString("en-US")} sat)`;
}

/** Parse "0.5" or "0.5btc" as BTC, "1200sat" or "1200sats" as satoshis. */
export function parseAmount(input: string): bigint {
  const s = input.trim().toLowerCase().replace(/_/g, "");
  let m = /^(\d+)\s*sats?$/.exec(s);
  if (m) return check(BigInt(m[1]));
  m = /^(\d+)(?:\.(\d{1,8}))?\s*(?:btc)?$/.exec(s);
  if (!m) throw new Error(`not an amount: "${input}" (use BTC like 0.01, or satoshis like 1000sat)`);
  return check(BigInt(m[1]) * SATS_PER_BTC + BigInt((m[2] ?? "").padEnd(8, "0") || "0"));
}

function check(v: bigint): bigint {
  if (v > MAX_SATS) throw new Error("amount is larger than 21 million BTC");
  return v;
}
