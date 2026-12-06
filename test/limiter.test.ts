import { test } from "node:test";
import assert from "node:assert/strict";
import { PoliteLimiter, backoff, fakeClock } from "../src/limiter.js";

test("requests run one at a time, at least the interval apart", async () => {
  const clock = fakeClock(1000);
  const l = new PoliteLimiter({ minIntervalMs: 300, clock });
  const starts: number[] = [];
  let running = 0;
  let maxRunning = 0;
  const job = () =>
    l.run(async () => {
      starts.push(clock.now());
      running++;
      maxRunning = Math.max(maxRunning, running);
      await clock.sleep(10);
      running--;
      return starts.length;
    });
  const results = await Promise.all([job(), job(), job()]);
  assert.deepEqual(results, [1, 2, 3]);
  assert.equal(maxRunning, 1);
  assert.deepEqual(starts, [1000, 1300, 1600]);
});

test("a failing request does not block the queue", async () => {
  const l = new PoliteLimiter({ minIntervalMs: 0, clock: fakeClock() });
  await assert.rejects(l.run(async () => Promise.reject(new Error("boom"))), /boom/);
  assert.equal(await l.run(async () => 7), 7);
});

test("pause holds later requests", async () => {
  const clock = fakeClock(0);
  const l = new PoliteLimiter({ minIntervalMs: 100, clock });
  await l.run(async () => 0);
  await l.pause(5000);
  await l.run(async () => 0);
  assert.ok(clock.now() >= 5000);
});

test("backoff doubles and caps", () => {
  assert.deepEqual([0, 1, 2, 3].map((a) => backoff(a)), [1000, 2000, 4000, 8000]);
  assert.equal(backoff(20), 30_000);
});
