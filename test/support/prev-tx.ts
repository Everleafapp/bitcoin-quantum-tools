import * as btc from "@scure/btc-signer";
import { hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

/**
 * A synthetic previous transaction (unsigned, for fixtures only) whose output `vout` pays `amount` to `script`.
 * Its txid is real for its bytes, so PSBT builders can check nonWitnessUtxo against it.
 */
export function prevTx(script: Uint8Array, amount: bigint, vout = 0, salt = 0): { hex: string; txid: string } {
  const outputs = Array.from({ length: vout + 1 }, (_, i) =>
    i === vout ? { script, amount } : { script: hex.decode("0014" + "00".repeat(19) + (i + 1).toString(16).padStart(2, "0")), amount: 1000n },
  );
  const raw = btc.RawTx.encode({
    version: 2,
    segwitFlag: false,
    inputs: [{ txid: new Uint8Array(32).fill(salt + 1), index: salt, finalScriptSig: new Uint8Array(0), sequence: 0xffffffff }],
    outputs,
    witnesses: [],
    lockTime: 0,
  });
  const txid = hex.encode(sha256(sha256(raw)).reverse());
  return { hex: hex.encode(raw), txid };
}
