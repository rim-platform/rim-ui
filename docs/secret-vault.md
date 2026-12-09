# Secret vault

The desktop app keeps its secrets in one encrypted file: the message cache keys, the history
archive keys and cloud refresh tokens, the offline session record, the kept session with the
app's server, the key identity records and pending device links, the AI provider keys, the cloud
agents' tokens, and the secret settings of plugins. The OS credential store holds a single entry, the key that opens the file. The code is `src-tauri/src/secret_store.rs`.

What the vault keeps for one account is sealed a second time under that account's data key, and
opens only while the account is unlocked: the keys of its key identity record (its names stay
readable, for the sign-in list), its pending device links, its message cache keys and its plugins' secret
settings (`account-password.md`, "What the data key seals"). The history archive keys, AI provider
keys, the cloud agents' tokens, the offline session record, the kept session with the app's
server and the key identity index are the app's, not an account's, and stay under the vault key
alone.

Keeping the secrets out of the credential store lifts its size limit (Windows Credential Manager
takes about 2.5 KB per credential, and `keyring` stores strings as UTF-16) and asks a Linux
desktop keyring for one key per run instead of one record at a time.

## The key

- 32 random bytes, generated on first use and stored as unpadded base64url in the OS credential
  store under the service `com.rim.rim-ui`, user name `vault-key-v1`. A build in debug mode
  uses the service `com.rim.rim-ui.dev`, so it never reads or replaces the installed app's key.
- macOS: Keychain. Windows: Credential Manager. Linux: the desktop keyring service (Secret
  Service over D-Bus: GNOME Keyring, KWallet or KeePassXC). With no Secret Service running, or
  the keyring locked, every secret fails with an error that says so; nothing falls back to a
  store that would not persist.
- It is read once per run and kept in memory for the rest of it.

## The file

`<app data>/secrets.vault`, next to `message-cache/`, owner-only (`0600`) on Unix:

```json
{
  "format": "rim-secret-vault",
  "v": 1,
  "records": {
    "<name>": { "nonce": "<base64url>", "sealed": "<base64url>" }
  }
}
```

- Each record is sealed on its own with XChaCha20-Poly1305 under the vault key, with a new random
  24-byte nonce on every write. `sealed` is the ciphertext with its 16-byte tag.
- The associated data is `rim-secret-vault v1`, a zero byte, then the record's name, so a record
  copied under another name does not open.
- Base64url is unpadded.
- Every write replaces the whole file: a temporary `secrets.vault.tmp` in the same directory is
  written, flushed to disk and renamed over the vault. A temporary file left by a crash is
  ignored and replaced by the next write.
- One lock in the process serializes every read, write and delete. The file is read on every
  call; besides the key, the only thing remembered between calls is which names the credential
  store does not hold (below).

## The app's server session

The desktop app's session cookies with its own server live in a jar on the Tauri side, never in
the webview ([relay-client.md](relay-client.md#the-desktops-session-with-its-server)). As a
browser keeps them, cookies with `Max-Age` or `Expires` (a session kept signed in) outlive the
app and cookies without (an unkept session) end with it; the first kind is this record, one per
server:

- `home-session:<api base>`, where the base is the server's API origin with its path prefix and
  no trailing slash, such as `home-session:https://relay.rim-platform.org`: JSON
  `{"v": 1, "cookies": {"rim_session": {"value": "…", "expiresAt": 1798000000}, "rim_csrf": {…}}}`,
  `expiresAt` in Unix seconds.
- Written whenever the server sets or removes a persistent cookie; deleted when none remains, on
  sign-out (`home_clear`) and when the server's sign-out answer removes them. Cookies past
  `expiresAt` are dropped when the record is read.
- A base without a record takes the webview's `rim_session` and `rim_csrf` cookies for it once,
  writes them here and deletes them from the webview. When the vault cannot be read they are
  used for that run and left in the webview.
- No command returns the record or a cookie to the webview.

## Cloud agent tokens

Two app-wide records, like the AI provider keys (`provider:*`), hold what the cloud agents need.
No command returns a token to the webview; the app reads the record on every call and makes the
request itself.

- `cloud-agent:github`: JSON `{"token": "…", "login": "…"}`, the GitHub token that starts Copilot
  cloud agent tasks and the login GitHub gave for it. It is written only after GitHub accepted the
  token, and deleted when the person disconnects GitHub.
- `cloud-agent:claude-routines`: a JSON array of the saved Claude Code routines,
  `[{"id": "trig_…", "name": "…", "repos": "…", "url": "…", "token": "sk-ant-…"}]`, where `url` is
  the routine's trigger URL on `https://api.anthropic.com` and `token` its trigger token. The list
  the webview reads holds only `id`, `name` and `repos`. Removing the last routine deletes the
  record.

## Plugin secret settings

A setting a plugin declares with `is_secret` ([manifest](plugin-manifest.md#settings_schema)) is
one record, `plugin-setting-v1:<plugin id>:<account>:<key>`, where the account is the signed-in
account's provisional principal id (`rimp0_…`), which stays the same when the account switches to
a key-based id. The settings form only asks whether the record exists; its value goes to no
screen.

- The value is `sealed-v1:` and the base64url of `nonce ‖ ciphertext ‖ tag`, AES-256-GCM under
  the signed-in account's data key (store key "desktop vault", the record's name as associated
  data). It reads and writes only while that account is unlocked; an account without a key-based
  id, or a locked one, answers as a vault that does not open (below). A value stored before the
  sealing reads as it is and is sealed then.

- Saving the field writes the record, clearing it deletes it.
- **Reset to defaults** deletes the plugin's records of the signed-in account, and uninstalling
  the plugin deletes its records of every account, by the prefix `plugin-setting-v1:<plugin id>:`
  (a plugin id holds no `:`, so no other plugin's records share it). Both open the vault only
  when the plugin declares a secret setting.
- These records never were in the credential store, so deleting them does not ask it.
- While the vault does not open, the form says why in place of the secret fields. A save that
  changes a secret fails with the vault's error and writes nothing; a save that changes no
  secret does not open the vault.

## Moving secrets in from the credential store

Secrets written straight to the credential store move into the vault the first time they are
read, without the app having to list them:

- `read(name)`: the vault's record if there is one. Otherwise the credential store's entry of that
  name is read once; if there is one it is written into the vault, deleted from the store and
  returned. A name the store does not hold is not asked about again in the same run.
- `write(name, value)`: the vault only.
- `delete(name)`: the vault, and the credential store too unless the name is known to be gone from
  it this run. A failure to delete from the store is logged, not returned.

## When the vault does not open

- A file that does not parse, is not a `rim-secret-vault`, or of whose records none opens under
  the key (the key is not the vault's) is never overwritten. It is renamed to
  `secrets.vault.unreadable-<UTC timestamp>`, a warning is logged, and the call that found it
  fails with "the secret vault could not be opened; the keys it held are lost on this
  computer (…)". The next call starts a fresh vault.
- A file where some records open and others do not keeps the ones that open. The others are
  written, as they were, to `secrets.vault.unreadable-records-<UTC timestamp>` (a vault file of
  their own), the vault is saved without them, and a warning names them. Reading one of them
  fails for the rest of the run with "the secret <name> could not be opened and is lost on this
  computer"; writing or deleting it ends that.
- A vault whose key is missing from the credential store (or is not a 32-byte base64url value)
  is the same case, unless the vault holds no records; a new key is generated on the next call.
- A vault of a newer version (`v` above 1) is left untouched and every call fails with "the
  secret vault was written by a newer version of RIM".
- A credential store that cannot be read (no Secret Service, a locked or dismissed keyring)
  fails the call with the store's error and leaves the vault alone.

What each feature does with a lost secret is its own: the message cache deletes the database it
can no longer open and refills from the server, the history archive asks for the passphrase
again, and key sign-in needs the recovery phrase or another linked device.

## Trying it

- The records' names are visible in the file; their values are not. Removing one record from
  `records` while the app is closed loses only that secret: every other record still opens.
- Deleting `vault-key-v1` from the credential store (Seahorse, Keychain Access or Credential
  Manager) and starting the app moves the vault aside on the first secret it needs.
