/**
 * Watch-only wallet scan: derive addresses from an xpub or descriptor and audit them, stopping each branch after
 * `gapLimit` consecutive never-used addresses (BIP-44's gap limit, 20 by default).
 */
import { checkNetwork, auditTarget, summarise, type AddressAudit, type AuditReport, type AuditTarget, type Origin } from "./audit.js";
import type { ChainReader } from "./chain.js";
import { addressForKey } from "./derive.js";
import { formatPath, type WatchSpec } from "./descriptor.js";
import type { Network } from "./network.js";
import { deriveChildKey, fingerprintHex } from "./xpub.js";

export interface ScanOptions {
  /** Consecutive unused addresses before a branch is considered finished. Default 20. */
  gapLimit?: number;
  /** Hard stop per branch. Default 1000. */
  maxIndex?: number;
  /** Called after each address, for progress output. */
  onAddress?: (a: AddressAudit) => void;
}

export interface BranchScan {
  branch: string;
  /** Addresses checked on this branch. */
  scanned: number;
  /** Highest index with any history, or -1. */
  lastUsed: number;
  /** Set when the scan stopped early (API down, max index). */
  stopped?: string;
}

export interface ScanReport extends AuditReport {
  branches: BranchScan[];
}

function originFor(spec: Extract<WatchSpec, { source: "xpub" }>, steps: number[], index: number, d: ReturnType<typeof addressForKey>): Origin {
  const relative = spec.ranged ? [...steps, index] : steps;
  const o: Origin = {
    branch: spec.branches.find((b) => b.steps === steps)?.name ?? steps.join("/"),
    index: spec.ranged ? index : (steps.at(-1) ?? 0),
    pubkey: d.pubkey,
    ...(d.redeemScript ? { redeemScript: d.redeemScript } : {}),
    ...(d.tapInternalKey ? { tapInternalKey: d.tapInternalKey } : {}),
  };
  if (spec.origin) {
    o.fingerprint = spec.origin.fingerprint;
    o.path = formatPath([...spec.origin.path, ...relative]);
  } else {
    // No origin given: the extended key itself is the best root we know. Hardware signers may not recognise it.
    o.fingerprint = fingerprintHex(spec.key);
    o.path = formatPath(relative);
  }
  return o;
}

export async function scanSpecs(chain: ChainReader, specs: readonly WatchSpec[], net: Network, o: ScanOptions = {}): Promise<ScanReport> {
  const gap = Math.max(1, o.gapLimit ?? 20);
  const max = Math.max(1, o.maxIndex ?? 1000);
  const addresses: AddressAudit[] = [];
  const branches: BranchScan[] = [];
  const seen = new Set<string>();
  const record = (a: AddressAudit) => {
    addresses.push(a);
    o.onAddress?.(a);
  };

  for (const spec of specs) {
    if (spec.source === "address") {
      checkNetwork(spec.address, net);
      if (!seen.has(spec.address.address)) seen.add(spec.address.address), record(await auditTarget(chain, { address: spec.address }));
      continue;
    }
    if (spec.source === "pubkey") {
      const d = addressForKey(spec.kind, spec.pubkey, net);
      const origin: Origin = { branch: "fixed", index: 0, pubkey: d.pubkey, ...(d.redeemScript ? { redeemScript: d.redeemScript } : {}), ...(d.tapInternalKey ? { tapInternalKey: d.tapInternalKey } : {}) };
      if (spec.origin) (origin.fingerprint = spec.origin.fingerprint), (origin.path = formatPath(spec.origin.path));
      if (!seen.has(d.address.address)) seen.add(d.address.address), record(await auditTarget(chain, { address: d.address, origin }));
      continue;
    }
    const want = net.name === "mainnet" ? "main" : "test";
    if (spec.chain !== want) throw new Error(`the extended key is for ${spec.chain === "main" ? "mainnet" : "a test network"}, but the network is ${net.name}`);
    for (const b of spec.branches) {
      const scan: BranchScan = { branch: b.name, scanned: 0, lastUsed: -1 };
      branches.push(scan);
      const branchKey = spec.ranged ? deriveChildKey(spec.key, b.steps) : null;
      let unused = 0;
      let unreadRun = 0;
      for (let i = 0; spec.ranged ? i < max : i < 1; i++) {
        const pub = branchKey ? branchKey.deriveChild(i).publicKey! : deriveChildKey(spec.key, b.steps).publicKey!;
        const d = addressForKey(spec.kind, pub, net);
        if (seen.has(d.address.address)) continue;
        seen.add(d.address.address);
        const t: AuditTarget = { address: d.address, origin: originFor(spec, b.steps, i, d) };
        const a = await auditTarget(chain, t);
        record(a);
        scan.scanned++;
        if (a.exposure === "unread") {
          if (++unreadRun >= 3) {
            scan.stopped = "the API stopped answering";
            break;
          }
          continue;
        }
        unreadRun = 0;
        if ((a.activity?.txCount ?? 0) > 0) (scan.lastUsed = i), (unused = 0);
        else if (++unused >= gap) break;
        if (spec.ranged && i === max - 1) scan.stopped = `reached the maximum index (${max})`;
      }
    }
  }
  return { ...summarise(addresses, net, chain.api.requests), branches };
}
