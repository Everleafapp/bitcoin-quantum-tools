/**
 * Extended public keys (BIP-32), including the SLIP-132 prefixes wallets use to hint at the script type:
 *
 *   xpub / tpub   any script (legacy p2pkh by convention, BIP-44); Taproot (BIP-86) also uses xpub/tpub
 *   ypub / upub   p2sh-p2wpkh (BIP-49)
 *   zpub / vpub   p2wpkh (BIP-84)
 *
 * Public keys only: an extended private key is refused before parsing.
 */
import { base58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { HDKey } from "@scure/bip32";
import { refuseSecrets } from "./secrets.js";

export type ScriptKind = "pkh" | "sh-wpkh" | "wpkh" | "tr";

interface Prefix {
  name: string;
  chain: "main" | "test";
  hint: ScriptKind | null;
}

const PUBLIC_VERSIONS: Record<number, Prefix> = {
  0x0488b21e: { name: "xpub", chain: "main", hint: null },
  0x049d7cb2: { name: "ypub", chain: "main", hint: "sh-wpkh" },
  0x04b24746: { name: "zpub", chain: "main", hint: "wpkh" },
  0x043587cf: { name: "tpub", chain: "test", hint: null },
  0x044a5262: { name: "upub", chain: "test", hint: "sh-wpkh" },
  0x045f1cf6: { name: "vpub", chain: "test", hint: "wpkh" },
};

/** SLIP-132 multisig prefixes: recognised only to give a clear refusal. */
const MULTISIG_VERSIONS = new Set([0x0295b43f, 0x02aa7ed3, 0x024289ef, 0x02575483]);

const STANDARD = { main: 0x0488b21e, test: 0x043587cf } as const;

export interface ExtendedPublicKey {
  key: HDKey;
  chain: "main" | "test";
  /** The prefix the input used ("zpub", ...). */
  prefix: string;
  /** The script type that prefix implies, if any. */
  hint: ScriptKind | null;
  /** The same key with the standard xpub/tpub version, as descriptors write it. */
  standard: string;
}

const b58c = base58check(sha256);

export function parseExtendedKey(input: string): ExtendedPublicKey {
  const s = input.trim();
  refuseSecrets(s);
  let raw: Uint8Array;
  try {
    raw = b58c.decode(s);
  } catch {
    throw new Error("not a valid extended public key (bad base58 checksum)");
  }
  if (raw.length !== 78) throw new Error("not a valid extended public key (wrong length)");
  const version = ((raw[0] << 24) | (raw[1] << 16) | (raw[2] << 8) | raw[3]) >>> 0;
  if (MULTISIG_VERSIONS.has(version)) throw new Error("multisig extended keys (Ypub/Zpub/Upub/Vpub) are not supported: use a full wsh(multi(...)) wallet tool");
  const p = PUBLIC_VERSIONS[version];
  if (!p) throw new Error("unknown extended key version");
  // The private version is irrelevant (we never load one); any value distinct from the public version will do.
  const key = HDKey.fromExtendedKey(s, { public: version, private: 0 });
  if (key.privateKey) throw new Error("expected a public key");
  const std = new HDKey({
    versions: { public: STANDARD[p.chain], private: 0 },
    depth: key.depth,
    index: key.index,
    parentFingerprint: key.parentFingerprint,
    chainCode: key.chainCode!,
    publicKey: key.publicKey!,
  });
  return { key, chain: p.chain, prefix: p.name, hint: p.hint, standard: std.publicExtendedKey };
}

/** Derive a non-hardened child path such as [0, 5] (receive branch, index 5). */
export function deriveChildKey(key: HDKey, path: readonly number[]): HDKey {
  let k = key;
  for (const i of path) {
    if (!Number.isInteger(i) || i < 0 || i >= 0x80000000) throw new Error("hardened derivation needs the private key: use non-hardened steps after the xpub");
    k = k.deriveChild(i);
  }
  return k;
}

/** Hex fingerprint (4 bytes) of a key, as written in descriptor key origins. */
export function fingerprintHex(key: HDKey): string {
  return key.fingerprint.toString(16).padStart(8, "0");
}
