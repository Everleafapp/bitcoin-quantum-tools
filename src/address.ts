/**
 * Bitcoin address parsing and output-script classification.
 *
 *   p2pkh   "1..." / "m..." "n..."   pays to the hash of a public key
 *   p2sh    "3..." / "2..."           pays to the hash of a script
 *   p2wpkh  "bc1q..." (20 bytes)      SegWit v0, hash of a public key
 *   p2wsh   "bc1q..." (32 bytes)      SegWit v0, hash of a script
 *   p2tr    "bc1p..."                 SegWit v1 (Taproot), the output key itself
 */
import { base58check, bech32, bech32m, hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

export type AddressType = "p2pkh" | "p2sh" | "p2wpkh" | "p2wsh" | "p2tr";

/** Which address space an address belongs to: mainnet, the shared test networks, or regtest. */
export type Chain = "main" | "test" | "regtest";

export interface ParsedAddress {
  type: AddressType;
  chain: Chain;
  /** The address in its canonical form (bech32 lower-cased). */
  address: string;
  /** The scriptPubKey it pays to. */
  script: Uint8Array;
  /** The hash or witness program carried by the address. */
  program: Uint8Array;
}

const b58c = base58check(sha256);

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) out.set(p, o), (o += p.length);
  return out;
};

export function witnessScript(version: number, program: Uint8Array): Uint8Array {
  return concat(new Uint8Array([version === 0 ? 0x00 : 0x50 + version, program.length]), program);
}

const HRP_CHAIN: Record<string, Chain> = { bc: "main", tb: "test", bcrt: "regtest" };

function parseSegwit(s: string): ParsedAddress | null {
  const lower = s.toLowerCase();
  if (s !== lower && s !== s.toUpperCase()) return null; // BIP-173: no mixed case
  for (const codec of [bech32, bech32m]) {
    let decoded: { prefix: string; words: number[] };
    try {
      decoded = codec.decode(lower as `${string}1${string}`, 90);
    } catch {
      continue;
    }
    const chain = HRP_CHAIN[decoded.prefix];
    if (!chain || !decoded.words.length) return null;
    const version = decoded.words[0];
    // BIP-350: witness version 0 uses bech32, versions 1 to 16 use bech32m.
    if ((version === 0) !== (codec === bech32)) return null;
    if (version > 16) return null;
    let program: Uint8Array;
    try {
      program = codec.fromWords(decoded.words.slice(1));
    } catch {
      return null;
    }
    if (program.length < 2 || program.length > 40) return null;
    const script = witnessScript(version, program);
    if (version === 0 && program.length === 20) return { type: "p2wpkh", chain, address: lower, script, program };
    if (version === 0 && program.length === 32) return { type: "p2wsh", chain, address: lower, script, program };
    if (version === 1 && program.length === 32) return { type: "p2tr", chain, address: lower, script, program };
    return null;
  }
  return null;
}

function parseBase58(s: string): ParsedAddress | null {
  if (!/^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(s)) return null;
  let raw: Uint8Array;
  try {
    raw = b58c.decode(s);
  } catch {
    return null;
  }
  if (raw.length !== 21) return null;
  const version = raw[0];
  const program = raw.slice(1);
  if (version === 0x00 || version === 0x6f) {
    const script = concat(hex.decode("76a914"), program, hex.decode("88ac"));
    return { type: "p2pkh", chain: version === 0x00 ? "main" : "test", address: s, script, program };
  }
  if (version === 0x05 || version === 0xc4) {
    const script = concat(hex.decode("a914"), program, hex.decode("87"));
    return { type: "p2sh", chain: version === 0x05 ? "main" : "test", address: s, script, program };
  }
  return null;
}

/** Parse a Bitcoin address. Returns null when the string is not one this tool understands. */
export function parseAddress(input: string): ParsedAddress | null {
  const s = input.trim();
  if (/^(bc|tb|bcrt)1/i.test(s)) return parseSegwit(s);
  return parseBase58(s);
}
