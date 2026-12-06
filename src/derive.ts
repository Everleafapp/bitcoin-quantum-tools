/** Turn a derived public key into the address a wallet would show for it, plus what a signer needs to spend it. */
import * as btc from "@scure/btc-signer";
import { parseAddress, type ParsedAddress } from "./address.js";
import { btcNetwork, type Network } from "./network.js";
import type { ScriptKind } from "./xpub.js";

export interface DerivedAddress {
  address: ParsedAddress;
  pubkey: Uint8Array;
  redeemScript?: Uint8Array;
  tapInternalKey?: Uint8Array;
}

export function addressForKey(kind: ScriptKind, pubkey: Uint8Array, net: Network): DerivedAddress {
  if (pubkey.length !== 33) throw new Error("expected a compressed public key");
  const n = btcNetwork(net);
  let address: string;
  const out: Partial<DerivedAddress> = { pubkey };
  switch (kind) {
    case "pkh":
      address = btc.p2pkh(pubkey, n).address!;
      break;
    case "wpkh":
      address = btc.p2wpkh(pubkey, n).address!;
      break;
    case "sh-wpkh": {
      const p = btc.p2sh(btc.p2wpkh(pubkey, n), n);
      address = p.address!;
      out.redeemScript = p.redeemScript;
      break;
    }
    case "tr": {
      const xonly = pubkey.slice(1);
      address = btc.p2tr(xonly, undefined, n).address!;
      out.tapInternalKey = xonly;
      break;
    }
    default:
      throw new Error(`unsupported script kind: ${kind as string}`);
  }
  const parsed = parseAddress(address);
  if (!parsed) throw new Error("internal: derived an address this tool cannot parse");
  return { ...(out as DerivedAddress), address: parsed };
}
