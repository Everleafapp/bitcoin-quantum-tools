import { test } from "node:test";
import assert from "node:assert/strict";
import { hex } from "@scure/base";
import { formatPath, parseDescriptor } from "../src/descriptor.js";
import { addChecksum } from "../src/descriptor-checksum.js";

const XPUB = "xpub6ERApfZwUNrhLCkDtcHTcxd75RbzS1ed54G1LkBUHQVHQKqhMkhgbmJbZRkrgZw4koxb5JaHWkY4ALHY2grBGRjaDMzQLcgJvLJuZZvRcEL";
const ZPUB = "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const PUB = "0260b2003c386519fc9eadf2b5cf124dd8eea4c4e68d5e154050a9346ea98ce600";

test("wpkh with origin and one ranged branch", () => {
  const d = parseDescriptor(`wpkh([deadbeef/84h/0h/0h]${XPUB}/0/*)`);
  assert.equal(d.kind, "wpkh");
  assert.equal(d.source, "xpub");
  if (d.source !== "xpub") return;
  assert.deepEqual(d.origin, { fingerprint: "deadbeef", path: [0x80000054, 0x80000000, 0x80000000] });
  assert.deepEqual(d.branches, [{ name: "receive", steps: [0] }]);
  assert.equal(d.ranged, true);
  assert.equal(formatPath(d.origin!.path), "m/84h/0h/0h");
});

test("BIP-389 multipath gives receive and change", () => {
  const d = parseDescriptor(addChecksum(`tr([deadbeef/86'/0'/0']${XPUB}/<0;1>/*)`));
  if (d.source !== "xpub") return assert.fail();
  assert.equal(d.kind, "tr");
  assert.deepEqual(d.branches, [
    { name: "receive", steps: [0] },
    { name: "change", steps: [1] },
  ]);
});

test("sh(wpkh()), pkh() and fixed keys", () => {
  assert.equal(parseDescriptor(`sh(wpkh(${XPUB}/0/*))`).kind, "sh-wpkh");
  assert.equal(parseDescriptor(`pkh(${XPUB}/1/*)`).kind, "pkh");
  const fixed = parseDescriptor(`wpkh([deadbeef/0h/0h/0h]${PUB})`);
  assert.equal(fixed.source, "pubkey");
  if (fixed.source === "pubkey") assert.equal(hex.encode(fixed.pubkey), PUB);
  const nonRanged = parseDescriptor(`wpkh(${XPUB}/3/4/5)`);
  if (nonRanged.source !== "xpub") return assert.fail();
  assert.equal(nonRanged.ranged, false);
  assert.deepEqual(nonRanged.branches[0].steps, [3, 4, 5]);
});

test("addr() watches a single address", () => {
  const d = parseDescriptor("addr(bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu)");
  assert.equal(d.source, "address");
});

test("a bare zpub is an account: receive and change", () => {
  const d = parseDescriptor(ZPUB);
  if (d.source !== "xpub") return assert.fail();
  assert.equal(d.kind, "wpkh");
  assert.deepEqual(d.branches.map((b) => b.name), ["receive", "change"]);
  assert.throws(() => parseDescriptor(XPUB), /does not say its script type/);
  assert.equal(parseDescriptor(XPUB, { kind: "tr" }).kind, "tr");
  assert.throws(() => parseDescriptor(ZPUB, { kind: "tr" }), /is for wpkh/);
});

test("BIP-380 invalid key expressions are refused", () => {
  for (const bad of [
    `wpkh([deadbeef/0h/0h/0h/*]${PUB})`,
    `wpkh([deadbeef/0h/0h/0h/]${PUB})`,
    `wpkh([deadbef/0h/0h/0h]${PUB})`,
    `wpkh([deadbeeef/0h/0h/0h]${PUB})`,
    `wpkh([deadbeef/0f/0f/0f]${PUB})`,
    `wpkh([deadbeef/-0/-0/-0]${PUB})`,
    `wpkh([deadbeef/0H/0H/0H]${PUB})`,
    `wpkh(${XPUB}/2147483648)`,
    `wpkh(${XPUB}/1aa)`,
    `wpkh([aaaaaaaa][aaaaaaaa]${XPUB}/0)`,
    `wpkh(aaaaaaaa]${XPUB}/0)`,
    `wpkh([gaaaaaaa]${XPUB}/0)`,
    `wpkh([deadbeef])`,
  ]) {
    assert.throws(() => parseDescriptor(bad), Error, bad);
  }
});

test("watch-only limits: hardened steps, multisig, script trees, private keys", () => {
  assert.throws(() => parseDescriptor(`wpkh(${XPUB}/0h/*)`), /watch-only/);
  assert.throws(() => parseDescriptor(`wpkh(${XPUB}/0/*h)`), /watch-only/);
  assert.throws(() => parseDescriptor(`wsh(multi(1,${XPUB}/0/*))`), /single-key/);
  assert.throws(() => parseDescriptor(`tr(${XPUB}/0/*,pk(${PUB}))`), /script trees/);
  assert.throws(() => parseDescriptor("wpkh(L4rK1yDtCWekvXuE6oXD9jCYfFNV2cWRpVuPLBcCU2z8TrisoyY1)"), /watch-only/);
  assert.throws(() => parseDescriptor(`wpkh(${XPUB}/0/*)#aaaaaaaa`), /checksum does not match/);
});
