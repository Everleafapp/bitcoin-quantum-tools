# Security

Please report vulnerabilities to **leaf@everleaf-app.xyz**. Do not open a public issue for a vulnerability.

Status: **not audited**, and new. The tool is watch-only and builds unsigned PSBTs, but a wrong PSBT that you then
sign is still a real loss. Your wallet's review screen is the last check: use it every time.

## What the tool does and does not touch

- **No private keys.** It never asks for a private key, seed or recovery phrase, and it has no code path that
  creates, imports, signs or finalises with one. Inputs that look like an extended private key, a WIF key or a
  recovery phrase are refused before any request is made, and the error does not repeat them. Tests check the
  source tree for signing, finalising and broadcasting calls.
- **No broadcasting.** The HTTP client can only send GET requests. It has no way to POST a transaction.
- **Unsigned output only.** Every PSBT is decoded again and checked to carry no signature before it is shown or
  written. Files are written with mode 0600 and never overwrite an existing file.
- **No data leaves except API lookups.** The addresses you audit, and the addresses derived from your xpub or
  descriptor, are sent to the Esplora API you use: mempool.space and blockstream.info unless you pass `--api`.
  Those services can link the addresses to your IP address. Use your own Esplora instance if that matters to you.

## What to check before you sign a planned PSBT

1. **The inputs.** Are they your coins, and only the ones you meant to move?
2. **The output address.** Did you copy it from your own wallet, and has it never been used? Check it on the
   device screen if you use a hardware wallet.
3. **The fee.** Is the fee, and the fee rate shown by your wallet, what you expect? The planner refuses rates
   above 500 sat/vB, and fees above half the amount, unless you pass `--allow-high-fee`.
4. **Sign and broadcast promptly.** While the transaction waits in the mempool, the keys of the inputs are public.

## Trust boundaries

- **The API is trusted for facts, not for funds.** Esplora answers decide what the audit reports. If an API lies,
  the audit can be wrong.
  - The planner checks each previous transaction it receives against the input's txid, amount and script.
  - Your signer checks the amounts again: the full previous transaction is included for legacy and SegWit v0
    inputs.
  - Taproot inputs commit to every amount in the signature hash, so a wrong amount makes the signature invalid
    rather than paying more fee.
- **Destination freshness** is checked through the same API. `--skip-fresh-check` turns the check off. Use it
  only when you know the address is new.
- **Dependencies** are pinned to exact versions: `@scure/btc-signer`, `@scure/bip32`, `@scure/base`,
  `@noble/hashes`.

## Scope

In scope: anything that could make the tool sign or broadcast, leak private material, write a PSBT that pays
somewhere other than the addresses shown, or report exposed coins as safe.

Out of scope: the quantum threat itself. No software can remove it today. See the README and
[docs/BIP-360.md](docs/BIP-360.md).
