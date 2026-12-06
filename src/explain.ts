/**
 * Plain-words explanations of what each Bitcoin output type shows of its public key.
 *
 * The quantum concern: a large enough quantum computer running Shor's algorithm could, in principle, work out a
 * private key from its public key. Hashes are not broken that way. So coins are only exposed where the public key
 * itself is on the chain: in the output (p2pk, bare multisig, Taproot), or because the address has already spent once
 * and the key was shown in that spending transaction (address reuse).
 */
import { parseAddress, type AddressType, type ParsedAddress, type ScriptType } from "./address.js";

/** When the public key becomes visible on-chain. */
export type KeyVisibility = "always" | "after-spend" | "not-active" | "no-key";

export interface Explanation {
  type: ScriptType;
  name: string;
  /** What these addresses or scripts look like. */
  looksLike: string;
  visibility: KeyVisibility;
  /** What the chain shows today for a funded output of this type. */
  onChain: string;
  /** When the key (or script) becomes public. */
  exposure: string;
  /** What to do about it. */
  advice: string;
}

const MOVE_AT_ONCE =
  "When you move coins, spend everything on the address in one transaction to a fresh address that has never been used, so nothing is left behind a key that is now public.";

export const EXPLANATIONS: Readonly<Record<ScriptType, Explanation>> = {
  p2pk: {
    type: "p2pk",
    name: "Pay to public key",
    looksLike: "No address. The output script is the public key followed by OP_CHECKSIG. Mostly early mining rewards (2009-2010).",
    visibility: "always",
    onChain: "The full public key, in the output itself.",
    exposure: "Exposed from the moment the coins arrive, whether or not they have ever moved.",
    advice: "These coins sit behind a public key today. The only fix available now is to move them to a fresh hashed address (p2wpkh or p2pkh) that has never spent.",
  },
  p2ms: {
    type: "p2ms",
    name: "Bare multisig",
    looksLike: "No address. The output script lists every public key (OP_m <keys> OP_n OP_CHECKMULTISIG).",
    visibility: "always",
    onChain: "Every public key in the multisig, in the output itself.",
    exposure: "Exposed from the moment the coins arrive.",
    advice: "Move the coins to a fresh hashed address. If you need multisig, use p2wsh, which keeps the keys hidden until the first spend.",
  },
  p2pkh: {
    type: "p2pkh",
    name: "Pay to public key hash (legacy)",
    looksLike: 'Addresses starting with "1" (mainnet) or "m"/"n" (test networks).',
    visibility: "after-spend",
    onChain: "Only a 20-byte hash of the public key.",
    exposure:
      "The public key is written into the chain the first time the address spends. After that, anything still on the address, or sent to it later, sits behind a public key.",
    advice: `Use each address once. ${MOVE_AT_ONCE}`,
  },
  p2wpkh: {
    type: "p2wpkh",
    name: "Pay to witness public key hash (native SegWit)",
    looksLike: 'Addresses starting with "bc1q" that are 42 characters long ("tb1q" on test networks).',
    visibility: "after-spend",
    onChain: "Only a 20-byte hash of the public key.",
    exposure:
      "The public key appears in the witness the first time the address spends. Coins left on it, or received later, are then behind a public key.",
    advice: `Use each address once. ${MOVE_AT_ONCE}`,
  },
  p2sh: {
    type: "p2sh",
    name: "Pay to script hash",
    looksLike: 'Addresses starting with "3" (mainnet) or "2" (test networks). Often wrapped SegWit or multisig.',
    visibility: "after-spend",
    onChain: "Only a 20-byte hash of a script.",
    exposure:
      "The script, and every public key in it, is shown the first time the address spends. Coins left on it are then behind those keys.",
    advice: `Use each address once. ${MOVE_AT_ONCE}`,
  },
  p2wsh: {
    type: "p2wsh",
    name: "Pay to witness script hash (native SegWit script)",
    looksLike: 'Addresses starting with "bc1q" that are 62 characters long. Usually multisig.',
    visibility: "after-spend",
    onChain: "Only a 32-byte hash of a script.",
    exposure: "The script and its public keys are shown in the witness the first time the address spends.",
    advice: `Use each address once. ${MOVE_AT_ONCE}`,
  },
  p2tr: {
    type: "p2tr",
    name: "Pay to Taproot",
    looksLike: 'Addresses starting with "bc1p" ("tb1p" on test networks).',
    visibility: "always",
    onChain: "The 32-byte output public key itself: a Taproot address is a public key.",
    exposure:
      "Exposed from the moment the coins arrive, even if the address never spends. Taproot's key-path spend is what a quantum attacker would target.",
    advice:
      "For long-term storage against this specific risk, prefer a fresh p2wpkh address, which hides its key until it spends. Taproot is a fine choice for other reasons; this is a narrow trade-off.",
  },
  "p2mr-draft": {
    type: "p2mr-draft",
    name: "SegWit v2 (BIP-360 Pay-to-Merkle-Root, draft)",
    looksLike: 'Addresses starting with "bc1z" with a 32-byte program.',
    visibility: "not-active",
    onChain: "A Merkle root of scripts, with no key-path key.",
    exposure:
      "BIP-360 is a draft. It is not active on Bitcoin, so the network does not enforce any spending rule for these outputs today.",
    advice: "Do not send coins to SegWit v2 addresses until a soft fork defines and activates them. This tool refuses them as destinations.",
  },
  "witness-future": {
    type: "witness-future",
    name: "Future SegWit version",
    looksLike: "A SegWit address with a version or program length no soft fork has defined yet.",
    visibility: "not-active",
    onChain: "A witness program the network does not interpret yet.",
    exposure: "No rules apply to these outputs today.",
    advice: "Do not send coins here. This tool refuses them as destinations.",
  },
  op_return: {
    type: "op_return",
    name: "OP_RETURN data",
    looksLike: "No address. Data carried in a transaction, not spendable.",
    visibility: "no-key",
    onChain: "Data only.",
    exposure: "Nothing to expose: it holds no spendable coins.",
    advice: "Nothing to do.",
  },
  unknown: {
    type: "unknown",
    name: "Non-standard script",
    looksLike: "A script that is none of the standard types.",
    visibility: "after-spend",
    onChain: "The script itself.",
    exposure: "Depends on the script. Any public key in it is visible now; keys revealed when spending are visible after the first spend.",
    advice: "Inspect the script by hand before relying on it.",
  },
};

export const ADDRESS_TYPES: readonly AddressType[] = ["p2pk", "p2pkh", "p2sh", "p2wpkh", "p2wsh", "p2tr", "p2mr-draft", "witness-future"];

/** The honest summary this tool gives everywhere. */
export const STAY_SAFE =
  "Until Bitcoin adopts a quantum-resistant output type by soft fork, the best protection is to keep coins on addresses whose public key has never been revealed: hashed types (p2wpkh, p2pkh, p2sh, p2wsh) that have never spent, with every address used only once.";

export function explainType(type: ScriptType): Explanation {
  const e = EXPLANATIONS[type];
  if (!e) throw new Error(`unknown type: ${type}`);
  return e;
}

/** Explain an address, a raw public key (p2pk) or a type name such as "p2tr". */
export function explain(input: string): { address: ParsedAddress | null; explanation: Explanation } {
  const key = input.trim().toLowerCase();
  if (key in EXPLANATIONS) return { address: null, explanation: EXPLANATIONS[key as ScriptType] };
  const a = parseAddress(input);
  if (!a) throw new Error("not a Bitcoin address, public key or address type");
  return { address: a, explanation: EXPLANATIONS[a.type] };
}
