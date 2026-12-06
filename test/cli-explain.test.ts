import { test } from "node:test";
import assert from "node:assert/strict";
import { main } from "../src/cli/main.js";
import { capture } from "./support/io.js";

test("help and version", async () => {
  const io = capture();
  assert.equal(await main([], io), 0);
  assert.match(io.text(), /watch-only/);
  assert.match(io.text(), /plan-move/);
  const v = capture();
  assert.equal(await main(["--version"], v), 0);
  assert.match(v.text(), /^\d+\.\d+\.\d+$/);
  const bad = capture();
  assert.equal(await main(["sign"], bad), 64);
  assert.match(bad.stderr[0], /unknown command: sign/);
});

test("explain an address", async () => {
  const io = capture();
  assert.equal(await main(["explain", "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr"], io), 0);
  const t = io.text();
  assert.match(t, /type:\s+p2tr \(Pay to Taproot\)/);
  assert.match(t, /public key:\s+always visible/);
  assert.match(t, /never been revealed/);
});

test("explain with no argument lists every type", async () => {
  const io = capture();
  assert.equal(await main(["explain"], io), 0);
  for (const t of ["p2pk", "p2pkh", "p2sh", "p2wpkh", "p2wsh", "p2tr", "p2mr-draft", "p2ms"]) assert.match(io.text(), new RegExp(`^${t}: `, "m"));
});

test("explain --json", async () => {
  const io = capture();
  assert.equal(await main(["explain", "--json", "p2wpkh", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"], io), 0);
  const j = JSON.parse(io.text());
  assert.equal(j[0].visibility, "after-spend");
  assert.equal(j[1].type, "p2pkh");
  assert.equal(j[1].chain, "main");
});

test("explain refuses junk and private keys", async () => {
  const junk = capture();
  assert.equal(await main(["explain", "hello"], junk), 64);
  const key = capture();
  assert.equal(await main(["explain", "L4rK1yDtCWekvXuE6oXD9jCYfFNV2cWRpVuPLBcCU2z8TrisoyY1"], key), 65);
  assert.match(key.stderr[0], /refused/);
  assert.ok(!key.stderr[0].includes("L4rK1y"));
});
