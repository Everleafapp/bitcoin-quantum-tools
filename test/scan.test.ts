import { test } from "node:test";
import assert from "node:assert/strict";
import { scanSpecs } from "../src/scan.js";
import { parseDescriptor } from "../src/descriptor.js";
import { ChainReader } from "../src/chain.js";
import { Esplora } from "../src/esplora.js";
import { PoliteLimiter, fakeClock } from "../src/limiter.js";
import { NETWORKS } from "../src/network.js";
import { fixtureFetch, loadFixture } from "./support/fixture-esplora.js";

const ZPUB = "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const XPUB84 = "xpub6CatWdiZiodmUeTDp8LT5or8nmbKNcuyvz7WyksVFkKB4RHwCD3XyuvPEbvqAQY3rAPshWcMLoP2fMFMKHPJ4ZeZXYVUhLv1VMrjPC7PW6V";

function chain() {
  const clock = fakeClock();
  return new ChainReader(
    new Esplora({ bases: ["https://esplora.test/api"], fetch: fixtureFetch(loadFixture("zpub-wallet.json")), clock, limiter: new PoliteLimiter({ clock, minIntervalMs: 0 }) }),
  );
}

test("a zpub scan walks receive and change until the gap limit", async () => {
  const r = await scanSpecs(chain(), [parseDescriptor(ZPUB)], NETWORKS.mainnet, { gapLimit: 5 });
  assert.deepEqual(
    r.branches.map((b) => [b.branch, b.scanned, b.lastUsed]),
    [
      ["receive", 7, 1],
      ["change", 6, 0],
    ],
  );
  assert.equal(r.totals.atRisk, 100_000n);
  assert.equal(r.totals.hidden, 70_000n);
  const exposed = r.exposedUtxos[0];
  assert.equal(exposed.address, "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu");
  assert.equal(exposed.origin?.branch, "receive");
  assert.equal(exposed.origin?.index, 0);
  assert.equal(exposed.origin?.pubkey?.length, 33);
  assert.equal(exposed.origin?.path, "m/0/0"); // no key origin given: relative to the zpub
});

test("a descriptor with key origin gives full paths for the signer", async () => {
  // The same account key as the zpub, written as an xpub inside a descriptor with its origin.
  const d = parseDescriptor(`wpkh([73c5da0a/84h/0h/0h]${XPUB84}/<0;1>/*)`);
  const r = await scanSpecs(chain(), [d], NETWORKS.mainnet, { gapLimit: 3 });
  const exposed = r.exposedUtxos[0];
  assert.equal(exposed.address, "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu");
  assert.equal(exposed.origin?.fingerprint, "73c5da0a");
  assert.equal(exposed.origin?.path, "m/84h/0h/0h/0/0");
});

test("wrong network and progress callback", async () => {
  await assert.rejects(scanSpecs(chain(), [parseDescriptor(ZPUB)], NETWORKS.signet), /network is signet/);
  let n = 0;
  await scanSpecs(chain(), [parseDescriptor(ZPUB)], NETWORKS.mainnet, { gapLimit: 1, onAddress: () => n++ });
  assert.equal(n, 5); // receive 0, 1 (used) and 2 (unused: stop); change 0 (used) and 1 (unused: stop)
});
