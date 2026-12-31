# openmls_traits 0.7.0 with RIM's cipher suite number

This is the published `openmls_traits` 0.7.0 (crates.io, SHA-256 of the archive
`dde5fa55156feb1164629d3026842e09904dd23d59015d0656788611893a3206`; openmls commit
`b6ba93c45caede1161d2397e1d346b819ba53d1c`), under its MIT licence. `LICENSE` is the one of that
commit, which the published archive does not carry. `src-tauri/Cargo.toml` puts this copy in place
of the published crate with `[patch.crates-io]`.

## What is changed

Two lines of `src/types.rs`, which give `MLS_128_MLKEM768X25519_AES128GCM_SHA256_Ed25519` the
number 0x004F in place of 0x0010:

- the discriminant of the variant in `enum Ciphersuite`;
- the arm of `Ciphersuite::pq_from_u16` that decodes it.

## Why

Every encrypted conversation uses this suite as 0x004F. MLS signs the number into each message, key
package and group state, so a client that writes 0x0010 can neither read the existing groups nor be
read in them. The number is an enum discriminant, which nothing outside the crate can change.

The key derivation that belongs to 0x004F is kept in `crates/rim_mls/src/provider.rs`.

## Upgrading and removing

- With a new OpenMLS version, copy the `openmls_traits` it requires here and make the same two
  changes. The test `the_suite_keeps_its_number` of `rim_mls` fails when the change is missing.
- `cargo audit` does not check a crate that comes from a path. Look for advisories against
  `openmls_traits` by hand.
- Delete this directory and the `[patch.crates-io]` entry once no conversation uses 0x004F.
