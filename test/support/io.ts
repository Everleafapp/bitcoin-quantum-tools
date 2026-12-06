import type { Io } from "../../src/cli/util.js";
import { fakeClock } from "../../src/limiter.js";

/** A CLI Io that records output and keeps files in memory. Never touches the network or the disk. */
export function capture(o: { fetch?: any; env?: Record<string, string>; files?: Record<string, string> } = {}) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const files: Record<string, string> = { ...(o.files ?? {}) };
  const io: Io & { stdout: string[]; stderr: string[]; files: Record<string, string>; text(): string } = {
    stdout,
    stderr,
    files,
    out: (s) => stdout.push(s),
    err: (s) => stderr.push(s),
    env: o.env ?? {},
    fetch: o.fetch ?? (async () => {
      throw new Error("test: no network");
    }),
    clock: fakeClock(),
    readFile: (p) => {
      if (!(p in files)) throw new Error(`ENOENT: ${p}`);
      return files[p];
    },
    writeFile: (p, d) => {
      if (p in files) throw new Error(`EEXIST: ${p}`);
      files[p] = d;
    },
    exists: (p) => p in files,
    text: () => stdout.join("\n"),
  };
  return io;
}
