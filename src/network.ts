/**
 * Bitcoin networks: address prefixes and the public Esplora APIs read by default.
 *
 * Every API list can be replaced (for example by your own Esplora or mempool instance); the defaults need no key.
 */

export type NetworkName = "mainnet" | "testnet" | "testnet4" | "signet" | "regtest";

export interface Network {
  name: NetworkName;
  /** bech32 human-readable part. */
  bech32: string;
  /** base58 version bytes. */
  pubKeyHash: number;
  scriptHash: number;
  /** BIP-32 version bytes of a plain xpub/tpub. */
  xpub: number;
  /** Esplora-compatible REST APIs, tried in order. */
  esplora: readonly string[];
}

export const NETWORKS: Readonly<Record<NetworkName, Network>> = {
  mainnet: {
    name: "mainnet",
    bech32: "bc",
    pubKeyHash: 0x00,
    scriptHash: 0x05,
    xpub: 0x0488b21e,
    esplora: ["https://mempool.space/api", "https://blockstream.info/api"],
  },
  testnet: {
    name: "testnet",
    bech32: "tb",
    pubKeyHash: 0x6f,
    scriptHash: 0xc4,
    xpub: 0x043587cf,
    esplora: ["https://mempool.space/testnet/api", "https://blockstream.info/testnet/api"],
  },
  testnet4: {
    name: "testnet4",
    bech32: "tb",
    pubKeyHash: 0x6f,
    scriptHash: 0xc4,
    xpub: 0x043587cf,
    esplora: ["https://mempool.space/testnet4/api"],
  },
  signet: {
    name: "signet",
    bech32: "tb",
    pubKeyHash: 0x6f,
    scriptHash: 0xc4,
    xpub: 0x043587cf,
    esplora: ["https://mempool.space/signet/api"],
  },
  regtest: {
    name: "regtest",
    bech32: "bcrt",
    pubKeyHash: 0x6f,
    scriptHash: 0xc4,
    xpub: 0x043587cf,
    esplora: [],
  },
};

export function network(name: string = "mainnet"): Network {
  const n = NETWORKS[name as NetworkName];
  if (!n) throw new Error(`unknown network "${name}" (use ${Object.keys(NETWORKS).join(", ")})`);
  return n;
}

/** The parameters @scure/btc-signer expects for addresses on this network. */
export function btcNetwork(n: Network): { bech32: string; pubKeyHash: number; scriptHash: number; wif: number } {
  return { bech32: n.bech32, pubKeyHash: n.pubKeyHash, scriptHash: n.scriptHash, wif: n.name === "mainnet" ? 0x80 : 0xef };
}

/** True when two networks share an address format (testnet, testnet4 and signet all use tb1 / m / n / 2). */
export function sameAddressSpace(a: Network, b: Network): boolean {
  return a.bech32 === b.bech32 && a.pubKeyHash === b.pubKeyHash && a.scriptHash === b.scriptHash;
}
