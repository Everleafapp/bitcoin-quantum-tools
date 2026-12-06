/**
 * This tool never needs a private key. If one is pasted anyway, refuse it before it goes anywhere (no network call,
 * no file, no log) and never echo it back.
 */
import { base58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

const b58c = base58check(sha256);

export class PrivateKeyRefused extends Error {
  constructor(what: string) {
    super(
      `that looks like ${what}. This tool is watch-only and never needs a private key, seed or recovery phrase. ` +
        `Nothing was sent or stored. If it was a real key, treat it as exposed and move the coins with your own wallet.`,
    );
    this.name = "PrivateKeyRefused";
  }
}

/** Extended private keys: xprv, tprv and the SLIP-132 variants (yprv, zprv, uprv, vprv, Yprv, Zprv, Uprv, Vprv). */
const EXTENDED_PRIVATE = /(^|[^A-Za-z0-9])([xtyzuvYZUV]prv[1-9A-HJ-NP-Za-km-z]{100,112})/;

function isWif(token: string): boolean {
  if (!/^[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(token)) return false;
  try {
    const raw = b58c.decode(token);
    return (raw[0] === 0x80 || raw[0] === 0xef) && (raw.length === 33 || (raw.length === 34 && raw[33] === 0x01));
  } catch {
    return false;
  }
}

/** 12 to 24 short lower-case words: the shape of a BIP-39 recovery phrase. */
function looksLikePhrase(s: string): boolean {
  const words = s.trim().split(/\s+/);
  return [12, 15, 18, 21, 24].includes(words.length) && words.every((w) => /^[a-z]{3,8}$/.test(w));
}

/** What kind of secret the input looks like, or null. */
export function detectSecret(input: string): string | null {
  if (EXTENDED_PRIVATE.test(input)) return "an extended private key (xprv)";
  for (const token of input.split(/[\s,()[\]/]+/)) if (token && isWif(token)) return "a private key in WIF format";
  if (looksLikePhrase(input)) return "a recovery phrase";
  return null;
}

/** Throw (without echoing the input) when it looks like private key material. */
export function refuseSecrets(input: string): void {
  const what = detectSecret(input);
  if (what) throw new PrivateKeyRefused(what);
}
