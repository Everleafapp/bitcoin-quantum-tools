/**
 * PSBT (BIP-174) helpers: decode, inspect, and prove that a PSBT carries no signature.
 *
 * Parsing and serialisation are done by @scure/btc-signer, which this repo checks against the BIP-174 test vectors.
 */
import * as btc from "@scure/btc-signer";
import { base64, hex } from "@scure/base";

/**
 * Read a PSBT from base64 or hex. `bareKeyInputs` accepts p2pk inputs, which @scure/btc-signer otherwise rejects
 * ("non-wrapped pk"); it turns off only the redeem/witness-script consistency checks, which p2pk inputs do not have.
 */
export function decodePsbt(input: string | Uint8Array, o: { bareKeyInputs?: boolean } = {}): btc.Transaction {
  let bytes: Uint8Array;
  if (typeof input !== "string") bytes = input;
  else {
    const s = input.trim();
    if (/^70736274ff[0-9a-fA-F]*$/.test(s)) bytes = hex.decode(s.toLowerCase());
    else {
      try {
        bytes = base64.decode(s);
      } catch {
        throw new Error("not a PSBT (expected base64 or hex)");
      }
    }
  }
  // BIP-174: unknown key-value pairs must be kept, so a PSBT passes through this tool unchanged.
  return btc.Transaction.fromPSBT(bytes, { allowUnknown: true, ...(o.bareKeyInputs ? { disableScriptCheck: true } : {}) });
}

export interface PsbtSummary {
  version: number;
  lockTime: number;
  inputs: { txid: string; vout: number; sequence: number; value: bigint | null; signed: boolean }[];
  outputs: { script: string; amount: bigint }[];
  /** Inputs minus outputs, when every input's value is known. */
  fee: bigint | null;
  unsigned: boolean;
}

function inputValue(i: ReturnType<btc.Transaction["getInput"]>): bigint | null {
  if (i.witnessUtxo) return i.witnessUtxo.amount;
  if (i.nonWitnessUtxo && i.index !== undefined) return i.nonWitnessUtxo.outputs[i.index]?.amount ?? null;
  return null;
}

function hasSignature(i: ReturnType<btc.Transaction["getInput"]>): boolean {
  return !!(i.partialSig?.length || i.tapKeySig || i.tapScriptSig?.length || i.finalScriptSig || i.finalScriptWitness);
}

export function summarisePsbt(tx: btc.Transaction): PsbtSummary {
  const inputs = Array.from({ length: tx.inputsLength }, (_, n) => {
    const i = tx.getInput(n);
    return { txid: hex.encode(i.txid!), vout: i.index!, sequence: i.sequence ?? 0xffffffff, value: inputValue(i), signed: hasSignature(i) };
  });
  const outputs = Array.from({ length: tx.outputsLength }, (_, n) => {
    const o = tx.getOutput(n);
    return { script: hex.encode(o.script!), amount: o.amount! };
  });
  const known = inputs.every((i) => i.value !== null);
  const fee = known ? inputs.reduce((s, i) => s + i.value!, 0n) - outputs.reduce((s, o) => s + o.amount, 0n) : null;
  return { version: tx.version, lockTime: tx.lockTime, inputs, outputs, fee, unsigned: inputs.every((i) => !i.signed) };
}

/** Throw if any input carries a signature or a finalised script. */
export function assertUnsigned(tx: btc.Transaction): void {
  for (let n = 0; n < tx.inputsLength; n++) if (hasSignature(tx.getInput(n))) throw new Error(`input ${n} carries a signature: this tool only makes unsigned PSBTs`);
}

export const psbtToBase64 = (tx: btc.Transaction): string => base64.encode(tx.toPSBT(0));
