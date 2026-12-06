/**
 * Bitcoin address parsing and output-script classification.
 *
 *   p2pkh   "1..." / "m..." "n..."   pays to the hash of a public key
 *   p2sh    "3..." / "2..."           pays to the hash of a script
 *   p2wpkh  "bc1q..." (20 bytes)      SegWit v0, hash of a public key
 *   p2wsh   "bc1q..." (32 bytes)      SegWit v0, hash of a script
 *   p2tr    "bc1p..."                 SegWit v1 (Taproot), the output key itself
 *   p2mr-draft      "bc1z..."         SegWit v2, 32 bytes: the BIP-360 (P2MR) draft. NOT active on Bitcoin.
 *   witness-future  other SegWit versions reserved for future soft forks. NOT active.
 *   p2pk    (no address)              the public key itself, written as hex here (early coinbase outputs)
 *   p2ms    (no address)              bare multisig: the public keys themselves
 */
import { base58check, bech32, bech32m, hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

export type AddressType = "p2pk" | "p2pkh" | "p2sh" | "p2wpkh" | "p2wsh" | "p2tr" | "p2mr-draft" | "witness-future";

/** Output types that consensus does not define yet: coins sent there today are not protected by any signature rule. */
export const NOT_ACTIVE: ReadonlySet<AddressType> = new Set(["p2mr-draft", "witness-future"]);

/** What an output script is, including the kinds that have no address. */
export type ScriptType = AddressType | "p2ms" | "op_return" | "unknown";

/** Which address space an address belongs to: mainnet, the shared test networks, or regtest. */
export type Chain = "main" | "test" | "regtest";

export interface ParsedAddress {
  type: AddressType;
  chain: Chain;
  /** The address in its canonical form (bech32 lower-cased). */
  address: string;
  /** The scriptPubKey it pays to. */
  script: Uint8Array;
  /** The hash or witness program carried by the address (the public key itself for p2pk). */
  program: Uint8Array;
}

/** A compressed (33-byte) or uncompressed (65-byte) public key in hex: the closest thing p2pk has to an address. */
const PUBKEY_HEX = /^(0[23][0-9a-fA-F]{64}|04[0-9a-fA-F]{128})$/;

export function p2pkScript(pubkey: Uint8Array): Uint8Array {
  return concat(new Uint8Array([pubkey.length]), pubkey, new Uint8Array([0xac]));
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
    if (version === 0) return null; // BIP-141: v0 programs are 20 or 32 bytes only
    if (version === 2 && program.length === 32) return { type: "p2mr-draft", chain, address: lower, script, program };
    return { type: "witness-future", chain, address: lower, script, program };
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
  if (PUBKEY_HEX.test(s)) {
    // A raw key does not say which network it is for; the caller's network decides.
    const pubkey = hex.decode(s.toLowerCase());
    return { type: "p2pk", chain: "main", address: s.toLowerCase(), script: p2pkScript(pubkey), program: pubkey };
  }
  if (/^(bc|tb|bcrt)1/i.test(s)) return parseSegwit(s);
  return parseBase58(s);
}

const isPubkey = (b: Uint8Array): boolean => (b.length === 33 && (b[0] === 2 || b[0] === 3)) || (b.length === 65 && b[0] === 4);

/** Classify a scriptPubKey (as found in a UTXO). */
export function classifyScript(script: Uint8Array): ScriptType {
  const n = script.length;
  if ((n === 35 || n === 67) && script[0] === n - 2 && script[n - 1] === 0xac && isPubkey(script.subarray(1, n - 1))) return "p2pk";
  if (n === 25 && script[0] === 0x76 && script[1] === 0xa9 && script[2] === 0x14 && script[23] === 0x88 && script[24] === 0xac) return "p2pkh";
  if (n === 23 && script[0] === 0xa9 && script[1] === 0x14 && script[22] === 0x87) return "p2sh";
  if (n === 22 && script[0] === 0x00 && script[1] === 0x14) return "p2wpkh";
  if (n === 34 && script[0] === 0x00 && script[1] === 0x20) return "p2wsh";
  if (n === 34 && script[0] === 0x51 && script[1] === 0x20) return "p2tr";
  if (n === 34 && script[0] === 0x52 && script[1] === 0x20) return "p2mr-draft";
  if (n >= 4 && n <= 42 && script[0] >= 0x51 && script[0] <= 0x60 && script[1] === n - 2) return "witness-future";
  if (n > 0 && script[0] === 0x6a) return "op_return";
  if (isBareMultisig(script)) return "p2ms";
  return "unknown";
}

/** OP_m <pubkey>... OP_n OP_CHECKMULTISIG, with 1 <= m <= n <= 16 (BIP-11 style bare multisig). */
function isBareMultisig(s: Uint8Array): boolean {
  if (s.length < 37 || s[s.length - 1] !== 0xae) return false;
  const m = s[0] - 0x50;
  const n = s[s.length - 2] - 0x50;
  if (m < 1 || n < m || n > 16) return false;
  let i = 1;
  let keys = 0;
  while (i < s.length - 2) {
    const len = s[i];
    if (len !== 33 && len !== 65) return false;
    if (!isPubkey(s.subarray(i + 1, i + 1 + len))) return false;
    i += 1 + len;
    keys++;
  }
  return i === s.length - 2 && keys === n;
}

/** The public keys written in an output script itself (p2pk, bare multisig, Taproot's output key). */
export function keysInScript(script: Uint8Array): Uint8Array[] {
  const t = classifyScript(script);
  if (t === "p2pk") return [script.slice(1, script.length - 1)];
  if (t === "p2tr") return [script.slice(2)];
  if (t !== "p2ms") return [];
  const keys: Uint8Array[] = [];
  for (let i = 1; i < script.length - 2; i += 1 + script[i]) keys.push(script.slice(i + 1, i + 1 + script[i]));
  return keys;
}
