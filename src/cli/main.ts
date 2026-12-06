/**
 * bitcoin-quantum-tools: watch-only Bitcoin tools for quantum exposure.
 *
 *   explain [address|type]   what an address type shows of its key, in plain words
 *   audit <address|xpub|descriptor ...>   which coins sit behind a revealed public key
 *   plan-move ...            an unsigned PSBT moving those coins to fresh addresses
 */
import { explainCommand } from "./explain.js";
import { auditCommand } from "./audit.js";
import { planMoveCommand } from "./plan-move.js";
import { defaultIo, UsageError, type Io } from "./util.js";
import { PrivateKeyRefused } from "../secrets.js";
import { VERSION } from "../index.js";

export const HELP = `bitcoin-quantum-tools <command> [options]   (watch-only: never asks for a private key)

Commands:
  explain [address|type]   what each address type shows of its public key, and when
  audit <inputs...>        list coins that sit behind an already revealed public key
                           (addresses, raw public keys, an xpub/ypub/zpub or a descriptor)
  plan-move <inputs...>    build an unsigned PSBT that moves those coins to fresh addresses you give
                           (never signs, never broadcasts)

Run "bitcoin-quantum-tools <command> --help" for a command's options.

Until a soft fork adds a quantum-resistant output type, the best protection is to keep coins on addresses whose
public key has never been revealed, and never to reuse an address.`;

type Command = (argv: string[], io: Io) => Promise<number>;

export const COMMANDS: Record<string, Command> = {
  explain: explainCommand,
  audit: auditCommand,
  "plan-move": planMoveCommand,
};

export async function main(argv: string[], io: Io = defaultIo): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") return io.out(HELP), 0;
  if (cmd === "--version" || cmd === "-v") return io.out(VERSION), 0;
  const run = COMMANDS[cmd];
  if (!run) return io.err(`unknown command: ${cmd}\n\n${HELP}`), 64;
  try {
    return await run(rest, io);
  } catch (e) {
    if (e instanceof PrivateKeyRefused) return io.err(`refused: ${e.message}`), 65;
    if (e instanceof UsageError || (e as { code?: string })?.code?.startsWith?.("ERR_PARSE_ARGS")) return io.err(String((e as Error).message)), 64;
    io.err(`error: ${(e as Error)?.message ?? e}`);
    return 1;
  }
}
