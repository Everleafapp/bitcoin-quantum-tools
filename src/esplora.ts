/**
 * A read-only client for Esplora-compatible REST APIs (mempool.space, blockstream.info, or your own instance).
 *
 * GET only: this client has no way to POST, so it cannot broadcast. Each request goes through a polite limiter; a
 * 429 pauses every later request (honouring Retry-After); a server or network error moves on to the next base URL.
 */
import { PoliteLimiter, backoff, realClock, type Clock } from "./limiter.js";

export interface FetchResponse {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}
export type FetchLike = (url: string, init: { method: "GET"; headers: Record<string, string>; signal?: AbortSignal }) => Promise<FetchResponse>;

export interface EsploraOptions {
  /** Base URLs tried in order, e.g. "https://mempool.space/api". */
  bases: readonly string[];
  /** Defaults to globalThis.fetch. */
  fetch?: FetchLike;
  /** Shared limiter; default one request every 250 ms. */
  limiter?: PoliteLimiter;
  /** Per-request timeout. Default 15 s. */
  timeoutMs?: number;
  /** Retries of one base after a 429. Default 3. */
  retries?: number;
  clock?: Clock;
}

export class EsploraError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** The start of the server's error body, for 4xx answers. */
    readonly detail?: string,
  ) {
    super(message);
    this.name = "EsploraError";
  }
}

const USER_AGENT = "bitcoin-quantum-tools (watch-only)";

/** Host only: error messages never carry a full URL (a private instance may put a token in it). */
function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "api";
  }
}

export class Esplora {
  readonly bases: readonly string[];
  readonly limiter: PoliteLimiter;
  private readonly f: FetchLike;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly clock: Clock;
  /** Number of HTTP requests made (for summaries and tests). */
  requests = 0;

  constructor(o: EsploraOptions) {
    if (!o.bases.length) throw new EsploraError("no Esplora API URL given (regtest needs --api)");
    for (const b of o.bases) if (!/^https?:\/\//.test(b)) throw new EsploraError(`not an http(s) URL: ${host(b)}`);
    this.bases = o.bases.map((b) => b.replace(/\/+$/, ""));
    const f = o.fetch ?? (globalThis.fetch as unknown as FetchLike | undefined);
    if (!f) throw new EsploraError("no fetch available: pass one in the options");
    this.f = f;
    this.clock = o.clock ?? realClock;
    this.limiter = o.limiter ?? new PoliteLimiter({ clock: this.clock });
    this.timeoutMs = o.timeoutMs ?? 15_000;
    this.retries = o.retries ?? 3;
  }

  getJson<T>(path: string): Promise<T> {
    return this.get(path, "json") as Promise<T>;
  }

  getText(path: string): Promise<string> {
    return this.get(path, "text") as Promise<string>;
  }

  private async get(path: string, kind: "json" | "text"): Promise<unknown> {
    if (!path.startsWith("/")) throw new EsploraError("path must start with /");
    let last: unknown;
    for (const base of this.bases) {
      for (let attempt = 0; attempt <= this.retries; attempt++) {
        try {
          return await this.limiter.run(() => this.once(base + path, kind));
        } catch (e) {
          last = e;
          if (!(e instanceof EsploraError)) break;
          if (e.status === 429) {
            const wait = (e as EsploraError & { retryAfterMs?: number }).retryAfterMs ?? backoff(attempt);
            await this.limiter.pause(wait);
            continue;
          }
          // A definite answer (400, 404 ...) is not improved by asking another server.
          if (e.status !== undefined && e.status >= 400 && e.status < 500) throw e;
          break; // 5xx, timeout, network: next base
        }
      }
    }
    const e = last as Error;
    throw new EsploraError(`GET ${path} failed on every API (last: ${e?.message ?? e})`, (last as EsploraError)?.status);
  }

  private async once(url: string, kind: "json" | "text"): Promise<unknown> {
    this.requests++;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), this.timeoutMs);
    try {
      const r = await this.f(url, {
        method: "GET",
        headers: { accept: kind === "json" ? "application/json" : "text/plain", "user-agent": USER_AGENT },
        signal: ac.signal,
      });
      if (!r.ok) {
        let detail: string | undefined;
        if (r.status >= 400 && r.status < 500 && r.status !== 429) detail = (await r.text().catch(() => "")).slice(0, 200);
        const err = new EsploraError(`${host(url)}: HTTP ${r.status}${detail ? ` (${detail})` : ""}`, r.status, detail) as EsploraError & {
          retryAfterMs?: number;
        };
        const ra = r.headers?.get("retry-after");
        if (ra && /^\d+$/.test(ra)) err.retryAfterMs = Math.min(120_000, Number(ra) * 1000);
        throw err;
      }
      return kind === "json" ? await r.json() : await r.text();
    } catch (e) {
      if (e instanceof EsploraError) throw e;
      const msg = (e as Error)?.name === "AbortError" ? "timed out" : String((e as Error)?.message ?? e);
      throw new EsploraError(`${host(url)}: ${msg}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
