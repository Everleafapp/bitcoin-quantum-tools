/**
 * bitcoin-quantum-tools: watch-only Bitcoin tools for quantum exposure.
 *
 * Nothing in this package handles private keys, signs or broadcasts. It reads public chain data and builds unsigned
 * PSBTs for your own wallet to check and sign.
 */
export const VERSION = "0.2.0";

export { parseAddress, classifyScript, keysInScript, NOT_ACTIVE, type AddressType, type ScriptType, type ParsedAddress, type Chain } from "./address.js";
export { explain, explainType, EXPLANATIONS, ADDRESS_TYPES, STAY_SAFE, type Explanation, type KeyVisibility } from "./explain.js";
export { NETWORKS, network, type Network, type NetworkName } from "./network.js";
export { Esplora, EsploraError, type FetchLike, type EsploraOptions } from "./esplora.js";
export { PoliteLimiter, backoff } from "./limiter.js";
export { ChainReader, TooManyUtxos, scriptHash, type Activity, type Utxo, type FeeRates } from "./chain.js";
export { auditTargets, auditTarget, targetsFromInputs, verdict, type AuditReport, type AddressAudit, type ExposedUtxo, type Exposure, type Origin } from "./audit.js";
export { parseDescriptor, formatPath, type WatchSpec, type KeyOrigin } from "./descriptor.js";
export { descriptorChecksum, addChecksum, checkDescriptor } from "./descriptor-checksum.js";
export { parseExtendedKey, deriveChildKey, type ScriptKind } from "./xpub.js";
export { addressForKey } from "./derive.js";
export { scanSpecs, type ScanReport, type ScanOptions } from "./scan.js";
export { estimateVsize, inputSize, outputSize, feeFor, dustLimit, resolveFeeRate, FEE_PRESETS, type FeePreset } from "./fees.js";
export { checkDestinations, type CheckedDestinations } from "./destinations.js";
export { planMove, type MovePlan, type PlannedPsbt, type PlanOptions, type SplitMode } from "./plan.js";
export { decodePsbt, summarisePsbt, assertUnsigned, psbtToBase64, type PsbtSummary } from "./psbt.js";
export { detectSecret, refuseSecrets, PrivateKeyRefused } from "./secrets.js";
export { formatBtc, parseAmount, describeSats } from "./amount.js";
export { formatAudit, formatPlan, toJson } from "./report.js";
export { PROPOSALS, PROPOSALS_CHECKED, proposalsFor, formatProposals, type Proposal, type ProposalSource, type ProposalStatus } from "./proposals.js";
