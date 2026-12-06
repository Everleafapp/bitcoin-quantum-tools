/**
 * Output descriptors (BIP-380 to BIP-386, BIP-389 multipath) for single-key wallets, watch-only:
 *
 *   pkh(KEY)  wpkh(KEY)  sh(wpkh(KEY))  tr(KEY)  addr(ADDRESS)
 *
 * KEY is a hex public key or an extended public key with optional origin and derivation:
 *   [d34db33f/84h/0h/0h]xpub.../0/*      one branch
 *   [d34db33f/84h/0h/0h]xpub.../<0;1>/*  receive and change (BIP-389)
 *
 * A bare xpub/ypub/zpub (no descriptor) is read as an account key with receive (0) and change (1) branches.
 * Multisig, Taproot script trees and hardened wildcards are refused with a clear message.
 */
import { hex } from "@scure/base";
import type { HDKey } from "@scure/bip32";
import { parseAddress, type ParsedAddress } from "./address.js";
import { checkDescriptor } from "./descriptor-checksum.js";
import { parseExtendedKey, type ScriptKind } from "./xpub.js";
import { refuseSecrets } from "./secrets.js";

const H = 0x80000000;

export interface KeyOrigin {
  fingerprint: string;
  /** Steps from the master key to the extended key, hardened ones with the 0x80000000 bit. */
  path: number[];
}

export interface Branch {
  /** "receive", "change", or the step number for other branches. */
  name: string;
  /** Non-hardened steps from the extended key to the branch, before the wildcard index. */
  steps: number[];
}

export type WatchSpec =
  | { kind: ScriptKind; source: "xpub"; key: HDKey; chain: "main" | "test"; origin?: KeyOrigin; branches: Branch[]; ranged: boolean }
  | { kind: ScriptKind; source: "pubkey"; pubkey: Uint8Array; origin?: KeyOrigin }
  | { kind: "addr"; source: "address"; address: ParsedAddress };

export function formatPath(path: readonly number[]): string {
  return ["m", ...path.map((i) => (i >= H ? `${i - H}h` : String(i)))].join("/");
}

function parseStep(s: string, allowHardened: boolean): number {
  const m = /^(\d+)(h|')?$/.exec(s);
  if (!m) throw new Error(`invalid derivation step "${s}"`);
  const n = Number(m[1]);
  if (n >= H) throw new Error(`derivation index out of range: ${s}`);
  if (m[2] && !allowHardened) throw new Error("hardened steps after an xpub need the private key; this tool is watch-only");
  return m[2] ? n + H : n;
}

function parseOrigin(s: string): KeyOrigin {
  const parts = s.split("/");
  const fp = parts.shift()!;
  if (!/^[0-9a-fA-F]{8}$/.test(fp)) throw new Error("key origin fingerprint must be 8 hex characters");
  if (parts.some((p) => p === "")) throw new Error("empty step in key origin");
  return { fingerprint: fp.toLowerCase(), path: parts.map((p) => parseStep(p, true)) };
}

const branchName = (steps: number[]) => (steps.length === 1 && steps[0] === 0 ? "receive" : steps.length === 1 && steps[0] === 1 ? "change" : steps.join("/"));

function parseKey(expr: string, kind: ScriptKind): WatchSpec {
  let rest = expr;
  let origin: KeyOrigin | undefined;
  if (rest.startsWith("[")) {
    const end = rest.indexOf("]");
    if (end < 0) throw new Error("unclosed key origin");
    origin = parseOrigin(rest.slice(1, end));
    rest = rest.slice(end + 1);
    if (rest.startsWith("[")) throw new Error("more than one key origin");
  } else if (rest.includes("]")) throw new Error("key origin is missing its [");
  if (/^(0[23][0-9a-fA-F]{64}|04[0-9a-fA-F]{128})$/.test(rest)) {
    const pubkey = hex.decode(rest.toLowerCase());
    if (pubkey.length !== 33 && kind !== "pkh") throw new Error("SegWit and Taproot need a compressed public key");
    if (pubkey.length !== 33) throw new Error("uncompressed keys: use addr() with the p2pkh address instead");
    return { kind, source: "pubkey", pubkey, ...(origin ? { origin } : {}) };
  }
  const [xkey, ...steps] = rest.split("/");
  const x = parseExtendedKey(xkey);
  let ranged = false;
  let multi: number[] | null = null;
  const fixed: number[] = [];
  steps.forEach((s, i) => {
    const last = i === steps.length - 1;
    if (s === "*") {
      if (!last) throw new Error("the wildcard must be the last step");
      ranged = true;
      return;
    }
    if (/^\*(h|')$/.test(s)) throw new Error("hardened wildcards need the private key; this tool is watch-only");
    const mp = /^<([^>]+)>$/.exec(s);
    if (mp) {
      if (multi) throw new Error("only one multipath step is allowed");
      multi = mp[1].split(";").map((p) => parseStep(p, false));
      if (multi.length < 2) throw new Error("a multipath step needs two or more branches");
      fixed.push(-1); // placeholder
      return;
    }
    fixed.push(parseStep(s, false));
  });
  const branchSteps: number[][] = multi ? (multi as number[]).map((b) => fixed.map((f) => (f === -1 ? b : f))) : [fixed];
  return {
    kind,
    source: "xpub",
    key: x.key,
    chain: x.chain,
    ranged,
    branches: branchSteps.map((s) => ({ name: branchName(s), steps: s })),
    ...(origin ? { origin } : {}),
  };
}

/** Parse one descriptor, or a bare extended public key. `kind` decides the script for a plain xpub/tpub. */
export function parseDescriptor(input: string, opts: { kind?: ScriptKind } = {}): WatchSpec {
  refuseSecrets(input);
  const s = input.trim();
  if (/^[xyztuv]pub[1-9A-HJ-NP-Za-km-z]+$/.test(s)) {
    const x = parseExtendedKey(s);
    const kind = opts.kind ?? x.hint;
    if (!kind) throw new Error(`a plain ${x.prefix} does not say its script type: pass --script pkh|sh-wpkh|wpkh|tr, or use a descriptor`);
    if (x.hint && opts.kind && x.hint !== opts.kind) throw new Error(`a ${x.prefix} is for ${x.hint}, not ${opts.kind}`);
    return {
      kind,
      source: "xpub",
      key: x.key,
      chain: x.chain,
      ranged: true,
      branches: [
        { name: "receive", steps: [0] },
        { name: "change", steps: [1] },
      ],
    };
  }
  const { body } = checkDescriptor(s);
  const m = /^(pkh|wpkh|tr|sh|addr)\((.*)\)$/.exec(body);
  if (!m) {
    if (/^(wsh|sh\(wsh|multi|sortedmulti|combo|raw|rawtr|musig)/.test(body)) throw new Error("only single-key descriptors are supported: pkh, wpkh, sh(wpkh), tr and addr");
    throw new Error("not a descriptor or extended public key this tool understands");
  }
  const [, fn, inner] = m;
  if (fn === "addr") {
    const a = parseAddress(inner);
    if (!a || a.type === "p2pk") throw new Error("addr() needs a Bitcoin address");
    return { kind: "addr", source: "address", address: a };
  }
  if (fn === "sh") {
    const w = /^wpkh\((.*)\)$/.exec(inner);
    if (!w) throw new Error("only sh(wpkh(KEY)) is supported inside sh()");
    return parseKey(w[1], "sh-wpkh");
  }
  if (fn === "tr" && inner.includes(",")) throw new Error("Taproot script trees are not supported: use tr(KEY) for key-path wallets");
  return parseKey(inner, fn as ScriptKind);
}
