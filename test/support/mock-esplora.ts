import type { FetchLike, FetchResponse } from "../../src/esplora.js";

export type Route = (path: string, base: string) => unknown | Response | undefined;

/** A JSON or text reply; `undefined` from a route means 404. */
export function reply(status: number, body: unknown = null, headers: Record<string, string> = {}): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    json: async () => body,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

/** A fetch that answers from a function of the path, and records every call. Never touches the network. */
export function mockFetch(route: (path: string, base: string) => FetchResponse | unknown | undefined): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const f = (async (url: string, init: { method: string }) => {
    if (init.method !== "GET") throw new Error("mock: only GET is allowed");
    calls.push(url);
    const u = new URL(url);
    const m = /^(.*\/api)(\/.*)$/.exec(u.pathname);
    const base = u.origin + (m ? m[1] : "");
    const path = m ? m[2] : u.pathname;
    const out = route(path, base);
    if (out === undefined) return reply(404, "not found");
    if (out && typeof out === "object" && "status" in out && "json" in out) return out as FetchResponse;
    return reply(200, out);
  }) as unknown as FetchLike & { calls: string[] };
  f.calls = calls;
  return f;
}
