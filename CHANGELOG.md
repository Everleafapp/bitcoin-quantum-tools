# Changelog

## 0.2.0 (2026-12-07)

- `explain --proposals`: a dated tracker of BIP-360 (P2MR), BIP-361 (legacy signature sunset), Hourglass, QRAMP and
  SHRINCS, each with status, sources, the date it was last checked and what it would mean for your coins; filtered
  by address or type, with `--json`. None is active. Library: `PROPOSALS`, `proposalsFor`.
- `package.json`: repository, homepage and bugs fields. README no longer says the code is kept local.
- `ci/github-actions.yml`: build, tests on Node 20, 22 and 24, and an offline run of the tracker.

## 0.1.0 (2026-12-06)

First release. Not audited. Watch-only.

- `explain`: plain-words explanations of every output type (p2pk, bare multisig, p2pkh, p2sh, p2wpkh, p2wsh, p2tr)
  and when each shows its public key. SegWit v2 (the BIP-360 P2MR draft) and later versions are recognised and
  marked not active.
- `audit`: coins behind a revealed public key, read from Esplora APIs (mempool.space, blockstream.info, or your
  own) with GET requests only and a polite serial rate limit. It takes addresses, raw public keys (p2pk),
  xpub/ypub/zpub, and single-key descriptors (`pkh`, `wpkh`, `sh(wpkh)`, `tr`, `addr`) with key origins, BIP-389
  multipath and BIP-380 checksums. Ranged keys are scanned with a gap limit.
- `plan-move`: an unsigned BIP-174 PSBT sweeping exposed coins to fresh, never-used addresses you supply.
  - Fee rates as sat/vB or API presets, with worst-case size estimates, a dust guard and high-fee guards.
  - One PSBT, or one per address (`--split per-address`).
  - Coin selection with `--coin`, `--dry-run`, and files written without overwriting.
  - Each previous transaction is checked against its txid, amount and script. BIP-32 derivation and the Taproot
    internal key are included when known.
  - RBF is on and the lock time is set for anti fee-sniping.
  - It never signs and never broadcasts.
- Private keys, extended private keys and recovery phrases are refused, and never echoed back.
- `docs/BIP-360.md`: what the proposal does, its status with dates and sources, and how support would be added if
  it activates.
- Tests, all offline:
  - the BIP-174 PSBT vectors, as round-trip, rejection and creator checks
  - the BIP-173/350 address vectors
  - the BIP-380 checksum and key-expression vectors
  - BIP-32 public derivation, and the BIP-44/49/84/86 address vectors
  - checks on the source tree for the watch-only guarantees
- `npm run smoke`: a manual read-only check against the live public APIs.
