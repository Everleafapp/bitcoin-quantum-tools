/**
 * Where swept coins may go: fresh addresses from your own wallet whose key has never been revealed.
 *
 *   - hashed types only by default (p2wpkh, p2pkh, p2sh, p2wsh): the key stays hidden until the coins move again
 *   - never used: no history on chain or in the mempool (checked through the API unless you opt out)
 *   - not one of the addresses being swept, not repeated, on the right network
 *   - never p2pk, SegWit v2 (the BIP-360 draft) or other inactive types
 */
import { NOT_ACTIVE, parseAddress, type ParsedAddress } from "./address.js";
import { checkNetwork } from "./audit.js";
import type { ChainReader } from "./chain.js";
import type { Network } from "./network.js";
import { refuseSecrets } from "./secrets.js";

export interface DestinationOptions {
  net: Network;
  /** Addresses being swept: never valid as destinations. */
  sources?: ReadonlySet<string>;
  /** Accept Taproot destinations (the output key is visible as soon as the coins arrive). */
  allowTaproot?: boolean;
  /** Check each destination has no history. Pass null to skip (offline use); the summary will say so. */
  chain: ChainReader | null;
}

export interface CheckedDestinations {
  addresses: ParsedAddress[];
  /** True when every destination was confirmed unused through the API. */
  freshChecked: boolean;
  warnings: string[];
}

export async function checkDestinations(inputs: readonly string[], o: DestinationOptions): Promise<CheckedDestinations> {
  if (!inputs.length) throw new Error("give at least one fresh destination address from your own wallet (--to)");
  const seen = new Set<string>();
  const addresses: ParsedAddress[] = [];
  const warnings: string[] = [];
  for (const input of inputs) {
    refuseSecrets(input);
    const a = parseAddress(input);
    if (!a) throw new Error(`destination is not a Bitcoin address: ${input.trim().slice(0, 90)}`);
    if (a.type === "p2pk") throw new Error("a raw public key is not a destination: use a fresh address from your wallet");
    if (NOT_ACTIVE.has(a.type)) throw new Error(`${a.address} is a ${a.type} output, which no soft fork has activated: coins sent there would not be protected`);
    checkNetwork(a, o.net);
    if (a.type === "p2tr" && !o.allowTaproot) {
      throw new Error(
        `${a.address} is a Taproot address: its key is visible on-chain as soon as the coins arrive. ` +
          "Use a fresh p2wpkh (bc1q...) address, or pass --allow-taproot if you accept that.",
      );
    }
    if (a.type === "p2tr") warnings.push(`${a.address} is Taproot: the coins will sit behind a visible key again.`);
    if (o.sources?.has(a.address)) throw new Error(`${a.address} is one of the addresses being swept: send to a fresh address`);
    if (seen.has(a.address)) throw new Error(`${a.address} is listed twice`);
    seen.add(a.address);
    addresses.push(a);
  }
  if (!o.chain) {
    warnings.push("Destinations were not checked for past use (offline). Make sure each one has never received or sent coins.");
    return { addresses, freshChecked: false, warnings };
  }
  for (const a of addresses) {
    let txCount: number;
    try {
      txCount = (await o.chain.activity(a)).txCount;
    } catch (e) {
      throw new Error(`could not check ${a.address} for past use (${(e as Error).message}); retry, or pass --offline to skip the check`);
    }
    if (txCount > 0) throw new Error(`${a.address} has been used before (${txCount} transaction${txCount === 1 ? "" : "s"}): pick a fresh address from your wallet`);
  }
  return { addresses, freshChecked: true, warnings };
}
