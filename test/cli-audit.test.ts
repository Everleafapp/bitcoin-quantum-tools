import { test } from "node:test";
import assert from "node:assert/strict";
import { main } from "../src/cli/main.js";
import { capture } from "./support/io.js";
import { fixtureFetch, loadFixture } from "./support/fixture-esplora.js";

const ZPUB = "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const API = ["--api", "https://esplora.test/api"];

test("audit addresses: exposed coins are listed", async () => {
  const fx = loadFixture("wallet.json");
  const io = capture({ fetch: fixtureFetch(fx) });
  assert.equal(await main(["audit", ...API, ...Object.keys(fx.addresses)], io), 0);
  const t = io.text();
  assert.match(t, /Coins behind a revealed public key: 2, 0\.00142 BTC/);
  assert.match(t, /EXPOSED\s+p2tr/);
  assert.match(t, /hidden\s+p2wpkh\s+bc1qnjg0/);
});

test("audit a zpub with a gap limit, as JSON", async () => {
  const io = capture({ fetch: fixtureFetch(loadFixture("zpub-wallet.json")) });
  assert.equal(await main(["audit", ...API, "--gap-limit", "3", "--json", ZPUB], io), 0);
  const j = JSON.parse(io.text());
  assert.equal(j.totals.atRisk, "100000");
  assert.equal(j.branches.length, 2);
  assert.equal(j.exposedUtxos[0].origin.path, "m/0/0");
  assert.equal(io.stderr.length, 0);
});

test("audit reads inputs from a file, keeping descriptor checksums", async () => {
  const io = capture({
    fetch: fixtureFetch(loadFixture("wallet.json")),
    files: { "watch.txt": "# my wallet\nbc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu  # reused\n\naddr(bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g)\n" },
  });
  assert.equal(await main(["audit", ...API, "--file", "watch.txt", "--json"], io), 0);
  assert.equal(JSON.parse(io.text()).addresses.length, 2);
});

test("the API list can come from BQT_API", async () => {
  const fx = loadFixture("wallet.json");
  const f = fixtureFetch(fx);
  const io = capture({ fetch: f, env: { BQT_API: "https://esplora.test/api" } });
  assert.equal(await main(["audit", "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"], io), 0);
  assert.ok(f.calls.every((c: string) => c.startsWith("https://esplora.test/api/")));
});

test("audit usage errors", async () => {
  for (const [args, re] of [
    [["audit"], /at least one/],
    [["audit", "hello"], /not an address/],
    [["audit", "--network", "doge", "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"], /unknown network/],
    [["audit", "--network", "regtest", "bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080"], /no public API/],
    [["audit", ...API, "--network", "signet", "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"], /mainnet address/],
    [["audit", ...API, "--min-interval-ms", "10", "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"], /min-interval-ms/],
    [["audit", ...API, "xpub6ERApfZwUNrhLCkDtcHTcxd75RbzS1ed54G1LkBUHQVHQKqhMkhgbmJbZRkrgZw4koxb5JaHWkY4ALHY2grBGRjaDMzQLcgJvLJuZZvRcEL"], /--script/],
  ] as [string[], RegExp][]) {
    const io = capture();
    assert.equal(await main(args, io), 64, args.join(" "));
    assert.match(io.stderr.join("\n"), re);
  }
});

test("audit refuses private keys before any request", async () => {
  const f = fixtureFetch(loadFixture("wallet.json"));
  const io = capture({ fetch: f });
  assert.equal(await main(["audit", ...API, "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"], io), 65);
  assert.equal(f.calls.length, 0);
});
