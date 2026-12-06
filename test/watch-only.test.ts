/**
 * Guarantees that hold for the whole source tree: no signing, no broadcasting, no key generation, GET requests only,
 * and exact dependency pins. These are checks on the code itself, so they fail if anyone adds such a path later.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : p.endsWith(".ts") ? [p] : [];
  });
}

const files = sources(join(ROOT, "src")).map((p) => ({ p: p.slice(ROOT.length), text: readFileSync(p, "utf8") }));

const FORBIDDEN: [RegExp, string][] = [
  [/\.sign(Idx)?\s*\(/, "signing"],
  [/\.finalize(Idx)?\s*\(/, "finalising inputs"],
  [/\bextract\s*\(/, "extracting a signed transaction"],
  [/method:\s*["']POST["']/, "POST requests (broadcasting)"],
  [/["'`]\/tx["'`]/, "the Esplora broadcast endpoint"],
  [/fromMasterSeed|mnemonicToSeed|privateExtendedKey|randomPrivateKeyBytes|WIF\(\)/, "private key material"],
];

test("the source never signs, finalises, broadcasts or creates private keys", () => {
  assert.ok(files.length > 15);
  for (const { p, text } of files) {
    for (const [re, what] of FORBIDDEN) assert.ok(!re.test(text), `${p} contains ${what}`);
  }
});

test("the only HTTP method is GET", () => {
  const esplora = files.find((f) => f.p.endsWith("esplora.ts"))!;
  assert.match(esplora.text, /method: "GET"/);
  for (const { p, text } of files) assert.ok(!/method:\s*["'](PUT|PATCH|DELETE)["']/.test(text), p);
});

test("dependencies are pinned to exact versions, matching quantum-kit where they overlap", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  for (const deps of [pkg.dependencies, pkg.devDependencies]) {
    for (const [name, v] of Object.entries(deps as Record<string, string>)) assert.match(v, /^\d+\.\d+\.\d+$/, `${name} is not pinned`);
  }
  assert.equal(pkg.dependencies["@noble/hashes"], "2.4.0");
  assert.equal(pkg.dependencies["@scure/base"], "2.4.0");
  assert.equal(pkg.devDependencies.typescript, "5.9.3");
});
