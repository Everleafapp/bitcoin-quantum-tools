import { test } from "node:test";
import assert from "node:assert/strict";
import { Esplora, EsploraError } from "../src/esplora.js";
import { PoliteLimiter, fakeClock } from "../src/limiter.js";
import { mockFetch, reply } from "./support/mock-esplora.js";

const A = "https://a.test/api";
const B = "https://b.test/api";
const client = (f: any, bases = [A, B]) => {
  const clock = fakeClock();
  return { e: new Esplora({ bases, fetch: f, clock, limiter: new PoliteLimiter({ clock, minIntervalMs: 250 }) }), clock };
};

test("reads JSON and text with GET", async () => {
  const f = mockFetch((p) => (p === "/blocks/tip/height" ? "870000" : { ok: 1 }));
  const { e } = client(f);
  assert.deepEqual(await e.getJson("/x"), { ok: 1 });
  assert.equal(await e.getText("/blocks/tip/height"), "870000");
  assert.deepEqual(f.calls, [`${A}/x`, `${A}/blocks/tip/height`]);
});

test("a server error falls back to the next API", async () => {
  const f = mockFetch((_p, base) => (base === A ? reply(503) : { from: "b" }));
  const { e } = client(f);
  assert.deepEqual(await e.getJson("/x"), { from: "b" });
});

test("a 429 waits (Retry-After) and retries the same API", async () => {
  let n = 0;
  const f = mockFetch(() => (n++ === 0 ? reply(429, null, { "retry-after": "3" }) : { ok: true }));
  const { e, clock } = client(f);
  assert.deepEqual(await e.getJson("/x"), { ok: true });
  assert.equal(f.calls.length, 2);
  assert.ok(f.calls.every((c) => c.startsWith(A)));
  assert.ok(clock.now() >= 3000);
});

test("a 404 is a definite answer, not retried elsewhere", async () => {
  const f = mockFetch(() => undefined);
  const { e } = client(f);
  await assert.rejects(e.getJson("/tx/00"), (err: EsploraError) => err.status === 404);
  assert.equal(f.calls.length, 1);
});

test("all APIs down: one clear error, no URL paths in it", async () => {
  const f = mockFetch(() => reply(500));
  const { e } = client(f, ["https://a.test/api?token=SECRET", B]);
  await assert.rejects(e.getJson("/x"), (err: Error) => /failed on every API/.test(err.message) && !err.message.includes("SECRET"));
});

test("requests are spaced by the limiter", async () => {
  const f = mockFetch(() => ({}));
  const { e, clock } = client(f);
  await Promise.all([e.getJson("/1"), e.getJson("/2"), e.getJson("/3")]);
  assert.equal(clock.now(), 500);
  assert.equal(e.requests, 3);
});

test("refuses empty or non-http API lists", () => {
  assert.throws(() => new Esplora({ bases: [], fetch: mockFetch(() => ({})) }), /no Esplora API/);
  assert.throws(() => new Esplora({ bases: ["file:///etc"], fetch: mockFetch(() => ({})) }), /not an http/);
});
