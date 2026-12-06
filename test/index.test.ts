import { test } from "node:test";
import assert from "node:assert/strict";
import * as api from "../src/index.js";

test("the package exports its version", () => {
  assert.match(api.VERSION, /^\d+\.\d+\.\d+$/);
});

test("the library API covers explain, audit and planning", () => {
  for (const name of ["parseAddress", "explain", "auditTargets", "scanSpecs", "parseDescriptor", "planMove", "decodePsbt", "assertUnsigned", "refuseSecrets", "Esplora", "ChainReader"]) {
    assert.equal(typeof (api as Record<string, unknown>)[name], "function", name);
  }
});

test("the version matches package.json", async () => {
  const { readFileSync } = await import("node:fs");
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(api.VERSION, pkg.version);
});
