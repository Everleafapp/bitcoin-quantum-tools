/** BIP-380 descriptor checksums: an 8-character BCH code over the descriptor text. */

const INPUT_CHARSET = "0123456789()[],'/*abcdefgh@:$%{}IJKLMNOPQRSTUVWXYZ&+-.;<=>?!^_|~ijklmnopqrstuvwxyzABCDEFGH`#\"\\ ";
const CHECKSUM_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATOR = [0xf5dee51989n, 0xa9fdca3312n, 0x1bab10e32dn, 0x3706b1677an, 0x644d626ffdn];

function polymod(symbols: number[]): bigint {
  let chk = 1n;
  for (const value of symbols) {
    const top = chk >> 35n;
    chk = ((chk & 0x7ffffffffn) << 5n) ^ BigInt(value);
    for (let i = 0; i < 5; i++) if ((top >> BigInt(i)) & 1n) chk ^= GENERATOR[i];
  }
  return chk;
}

function expand(s: string): number[] | null {
  const groups: number[] = [];
  const symbols: number[] = [];
  for (const c of s) {
    const v = INPUT_CHARSET.indexOf(c);
    if (v < 0) return null;
    symbols.push(v & 31);
    groups.push(v >> 5);
    if (groups.length === 3) {
      symbols.push(groups[0] * 9 + groups[1] * 3 + groups[2]);
      groups.length = 0;
    }
  }
  if (groups.length === 1) symbols.push(groups[0]);
  else if (groups.length === 2) symbols.push(groups[0] * 3 + groups[1]);
  return symbols;
}

/** The checksum of a descriptor written without one. Throws on characters outside the descriptor set. */
export function descriptorChecksum(desc: string): string {
  const symbols = expand(desc);
  if (!symbols) throw new Error("descriptor has characters outside the BIP-380 set");
  const c = polymod([...symbols, 0, 0, 0, 0, 0, 0, 0, 0]) ^ 1n;
  let out = "";
  for (let i = 0; i < 8; i++) out += CHECKSUM_CHARSET[Number((c >> BigInt(5 * (7 - i))) & 31n)];
  return out;
}

export function addChecksum(desc: string): string {
  return `${desc}#${descriptorChecksum(desc)}`;
}

/**
 * Split "desc#checksum" and verify the checksum when present. A descriptor without one is accepted (BIP-380 makes it
 * optional); a wrong one is refused.
 */
export function checkDescriptor(input: string): { body: string; checksum: string | null } {
  const s = input.trim();
  const hash = s.indexOf("#");
  if (hash < 0) {
    if (!expand(s)) throw new Error("descriptor has characters outside the BIP-380 set");
    return { body: s, checksum: null };
  }
  const body = s.slice(0, hash);
  const sum = s.slice(hash + 1);
  if (sum.length !== 8) throw new Error(`descriptor checksum must be 8 characters, got ${sum.length}`);
  if (descriptorChecksum(body) !== sum) throw new Error("descriptor checksum does not match: check for a typo");
  return { body, checksum: sum };
}
