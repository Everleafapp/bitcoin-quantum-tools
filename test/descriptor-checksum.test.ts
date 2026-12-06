import { test } from "node:test";
import assert from "node:assert/strict";
import { addChecksum, checkDescriptor, descriptorChecksum } from "../src/descriptor-checksum.js";

// BIP-380 "Test Vectors": checksum and character set.
test("BIP-380 valid checksum", () => {
  assert.equal(descriptorChecksum("raw(deadbeef)"), "89f8spxm");
  assert.deepEqual(checkDescriptor("raw(deadbeef)#89f8spxm"), { body: "raw(deadbeef)", checksum: "89f8spxm" });
});

test("BIP-380: no checksum is accepted", () => {
  assert.deepEqual(checkDescriptor("raw(deadbeef)"), { body: "raw(deadbeef)", checksum: null });
});

test("BIP-380 invalid checksums", () => {
  for (const bad of [
    "raw(deadbeef)#", // missing
    "raw(deadbeef)#89f8spxmx", // too long
    "raw(deadbeef)#89f8spx", // too short
    "raw(deedbeef)#89f8spxm", // error in payload
    "raw(deedbeef)##9f8spxm", // error in checksum
    "raw(Ü)#00000000", // invalid characters
  ]) {
    assert.throws(() => checkDescriptor(bad), Error, bad);
  }
});

test("addChecksum round-trips through checkDescriptor", () => {
  assert.equal(addChecksum("raw(deadbeef)"), "raw(deadbeef)#89f8spxm");
  const d = "wpkh([deadbeef/84h/0h/0h]0260b2003c386519fc9eadf2b5cf124dd8eea4c4e68d5e154050a9346ea98ce600)";
  assert.equal(checkDescriptor(addChecksum(d)).body, d);
});
