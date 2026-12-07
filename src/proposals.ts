/**
 * A dated tracker of Bitcoin proposals about quantum computers. Facts only, each with its source and the date we
 * last checked it. None of these proposals is active on Bitcoin mainnet. This is not a forecast or advocacy: if a
 * proposal's own text says otherwise, the text wins.
 */
import type { AddressType } from "./address.js";

export type ProposalStatus = "draft-bip" | "draft-bip-unmerged" | "mailing-list-idea" | "opcode-sketch";

export interface ProposalSource {
  title: string;
  url: string;
  /** Publication date of the source (YYYY-MM-DD), if it has one. */
  date?: string;
}

export interface Proposal {
  id: string;
  name: string;
  authors: string;
  /** First public date (YYYY-MM-DD, or YYYY-MM when only the month is known). */
  proposed: string;
  status: ProposalStatus;
  /** One line, in plain words. */
  summary: string;
  /** What it would change for a holder, if it ever activated. */
  ifActivated: string[];
  /** Address types it would affect directly, if any. */
  affects: AddressType[];
  active: false;
  lastChecked: string;
  sources: ProposalSource[];
}

export const PROPOSALS_CHECKED = "2026-12-07";

export const PROPOSALS: readonly Proposal[] = [
  {
    id: "bip-360",
    name: "BIP-360: Pay-to-Merkle-Root (P2MR)",
    authors: "Hunter Beast, Ethan Heilman and others",
    proposed: "2024-06-09",
    status: "draft-bip",
    summary:
      "A new SegWit v2 output type (bc1z…) that commits only to a script tree, with no public key on-chain until a script is spent. It adds no post-quantum signature scheme.",
    ifActivated: [
      "Coins could be moved to outputs that show no public key while they sit (protection against long exposure).",
      "A spend still reveals the key of the leaf it uses, so it does not protect a spend waiting in the mempool.",
      "This tool would treat bc1z… outputs as hidden-key outputs; until then it refuses them as destinations.",
    ],
    affects: ["p2mr-draft"],
    active: false,
    lastChecked: "2026-12-06",
    sources: [
      { title: "BIP-360 text (version 0.12.1, 2026-07-24), merged as Draft on 2026-02-11", url: "https://github.com/bitcoin/bips/blob/master/bip-0360.mediawiki", date: "2026-07-24" },
      { title: "BIP-360 rendered", url: "https://bips.dev/360/" },
      { title: "bitcoindev: Proposing a P2QRH BIP towards a quantum resistant soft fork", url: "https://gnusha.org/pi/bitcoindev/?q=s%3A%22Proposing+a+P2QRH+BIP+towards+a+quantum+resistant+soft+fork%22", date: "2024-06-09" },
      { title: "Delving Bitcoin: BIP-360 P2MR implemented in Bitcoin Core on regtest", url: "https://delvingbitcoin.org/t/bip-360-p2mr-implemented-in-bitcoin-core-on-regtest-vector-results-measurements-spec-feedback/2751", date: "2026-07-28" },
    ],
  },
  {
    id: "bip-361",
    name: "BIP-361: Post Quantum Migration and Legacy Signature Sunset",
    authors: "Jameson Lopp and others",
    proposed: "2026-04",
    status: "draft-bip",
    summary:
      "A phased plan: Phase A stops sends to quantum-vulnerable output types, Phase B freezes coins still in them, and an optional Phase C would allow recovery with a proof of the BIP-39 seed. Its authors call it a contingency plan; it is contested.",
    ifActivated: [
      "Phase A: you could no longer send to vulnerable output types. This tool's plan-move would have to refuse them as destinations.",
      "Phase B: coins left behind a vulnerable output type would be frozen unless a recovery path applies.",
      "Moving coins to outputs whose key has never been revealed, and not reusing addresses, is the step that does not depend on which proposal wins.",
    ],
    // a sunset of legacy (ECDSA and Schnorr) signatures reaches every output type in use today
    affects: ["p2pk", "p2pkh", "p2sh", "p2wpkh", "p2wsh", "p2tr"],
    active: false,
    lastChecked: PROPOSALS_CHECKED,
    sources: [
      { title: "The Block: Bitcoin researchers propose phased sunset of legacy signatures", url: "https://www.theblock.co/news/ecosystems/2026-04-15-bitcoin-researchers-propose-phased-sunset-of-legacy-signatures-to-address-quantum-risks-397556", date: "2026-04-15" },
      { title: "Cointelegraph: Bitcoin devs and researchers propose freezing quantum-vulnerable coins (BIP-361)", url: "https://cointelegraph.com/news/bitcoin-devs-and-researchers-propose-freezing-quantum-vulnerable-coins-bip-361" },
    ],
  },
  {
    id: "hourglass",
    name: "Hourglass",
    authors: "Hunter Beast",
    proposed: "2025-04-29",
    status: "mailing-list-idea",
    summary:
      "Rate-limit spends from P2PK outputs to one input per block (about 1 BTC per block), so a quantum attacker could not drain the old pay-to-public-key coins at once. A second version was posted later.",
    ifActivated: [
      "P2PK coins could still move, but only slowly across the whole network; other output types would be unchanged.",
    ],
    affects: ["p2pk"],
    active: false,
    lastChecked: PROPOSALS_CHECKED,
    sources: [
      { title: "bitcoindev mailing list: Hourglass", url: "https://groups.google.com/g/bitcoindev/c/zmg3U117aNc", date: "2025-04-29" },
      { title: "bitcoindev mailing list: Hourglass V2", url: "https://groups.google.com/g/bitcoindev/c/0E1UyyQIUA0" },
    ],
  },
  {
    id: "qramp",
    name: "QRAMP: Quantum-Resistant Address Migration Protocol",
    authors: "Agustin Cruz",
    proposed: "2025-02",
    status: "mailing-list-idea",
    summary: "A mandatory migration deadline after which coins on quantum-vulnerable outputs could no longer be spent.",
    ifActivated: ["Coins not moved to a quantum-resistant output type before the deadline would become unspendable."],
    affects: ["p2pk", "p2pkh", "p2sh", "p2wpkh", "p2wsh", "p2tr"],
    active: false,
    lastChecked: PROPOSALS_CHECKED,
    sources: [{ title: "bitcoindev mailing list: QRAMP", url: "https://groups.google.com/g/bitcoindev/c/8PM6iZCeDMc" }],
  },
  {
    id: "shrincs",
    name: "SHRINCS / OP_CHECKSHRINCS",
    authors: "Blockstream",
    proposed: "2026-05-12",
    status: "opcode-sketch",
    summary:
      "A hash-based signature (a stateful/stateless hybrid, about 324 to 580 bytes) and a script opcode to check it. Running on the Liquid sidechain since March 2026; a draft BIP followed around 2026-08-26; its security proof was still marked to do when we checked.",
    ifActivated: [
      "Scripts could require a hash-based signature, which also covers a spend waiting in the mempool.",
      "Wallets would have to keep state for the stateful part, like any one-time or few-time signature scheme.",
    ],
    affects: [],
    active: false,
    lastChecked: PROPOSALS_CHECKED,
    sources: [
      { title: "Blockstream: OP_CHECKSHRINCS, a hash-based signature opcode for post-quantum Bitcoin", url: "https://blog.blockstream.com/op_checkshrincs-a-hash-based-signature-opcode-for-post-quantum-bitcoin/", date: "2026-05-12" },
      { title: "Cointelegraph: SHRINCS BIP is published", url: "https://cointelegraph.com/news/shrincs-bip-is-published-quantum-secure-bitcoin-comes-with-a-catch" },
      { title: "Ledger: SHRINCS and Bitcoin's post-quantum migration", url: "https://www.ledger.com/blog-shrincs-bitcoin-post-quantum-migration" },
    ],
  },
];

export function proposalsFor(type: AddressType): Proposal[] {
  return PROPOSALS.filter((p) => p.affects.includes(type));
}

export function formatProposals(list: readonly Proposal[] = PROPOSALS): string {
  const out: string[] = [`Bitcoin proposals about quantum computers (checked ${PROPOSALS_CHECKED}). None is active on mainnet.`, ""];
  for (const p of list) {
    out.push(`${p.name}`);
    out.push(`  ${p.authors}, first public ${p.proposed}; status: ${p.status}; last checked ${p.lastChecked}`);
    out.push(`  ${p.summary}`);
    for (const l of p.ifActivated) out.push(`  - ${l}`);
    for (const s of p.sources) out.push(`  source: ${s.title}${s.date ? ` (${s.date})` : ""} ${s.url}`);
    out.push("");
  }
  return out.join("\n").trimEnd();
}
