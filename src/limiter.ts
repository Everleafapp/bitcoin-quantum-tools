/**
 * A polite rate limiter for public APIs: one request at a time, at least `minIntervalMs` apart.
 *
 * Public Esplora instances (mempool.space, blockstream.info) are shared and free; they rate-limit by IP. Going slow
 * and serial is both courteous and faster in the end than collecting 429s.
 */

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export interface LimiterOptions {
  /** Minimum gap between the start of two requests. Default 250 ms (at most 4 requests a second). */
  minIntervalMs?: number;
  clock?: Clock;
}

export class PoliteLimiter {
  readonly minIntervalMs: number;
  private readonly clock: Clock;
  private last = -Infinity;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(o: LimiterOptions = {}) {
    this.minIntervalMs = Math.max(0, o.minIntervalMs ?? 250);
    this.clock = o.clock ?? realClock;
  }

  /** Run `fn` once every earlier call has started and the minimum interval has passed. Calls run one at a time. */
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => {
      const wait = this.last + this.minIntervalMs - this.clock.now();
      if (wait > 0) await this.clock.sleep(wait);
      this.last = this.clock.now();
      return fn();
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Hold every later request for `ms` (after a 429 or a Retry-After). */
  async pause(ms: number): Promise<void> {
    this.last = Math.max(this.last, this.clock.now() + ms - this.minIntervalMs);
  }
}

/** Exponential backoff with a cap: 1 s, 2 s, 4 s ... capped at `maxMs`. */
export function backoff(attempt: number, baseMs = 1000, maxMs = 30_000): number {
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
}

/** A fake clock for tests: sleeping advances time instantly. */
export function fakeClock(start = 0): Clock & { t: number; sleeps: number[] } {
  const c = {
    t: start,
    sleeps: [] as number[],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.sleeps.push(ms);
      c.t += ms;
    },
  };
  return c;
}
