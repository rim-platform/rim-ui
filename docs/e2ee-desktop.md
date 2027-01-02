# End-to-end encrypted DMs and groups on the desktop

DMs and groups are end-to-end encrypted with MLS (RFC 9420); channels stay plaintext. The
contract is rim-server `docs/specs/e2ee-mls-v1.md`; the engine is the `rim_mls` crate
(`docs/rim-mls.md`). This page is how the desktop app puts them together.

## What lives where

| Where | What |
|---|---|
| `src-tauri/crates/rim_mls` | MLS through OpenMLS: identity, key packages, groups, Commits, Welcomes, encrypt and decrypt once, content and authenticated-data rules, franking, attachments |
| `src-tauri/src/e2ee/` | The app's side: Tauri commands, the change-feed handler that decrypts into the cache, leaf verification (`DeviceDirectory` over key logs and device certificates), sends with stored plaintext, attachments over raw IPC, sender-side link previews |
| `src-tauri/src/message_cache/` | The SQLCipher cache: MLS state (`mls_storage`, schema v5), the e2ee tables (schema v6) and the pins (schema v7) live in the same file as the messages |
| `src-tauri/src/key_identity/` | The device key; it signs `mls-key` statements and re-add requests (`sign_mls`) and nothing else for e2ee |
| `src/features/e2ee/api/` | `documents.ts` (every e2ee GraphQL document), `e2eeApi.ts` (server calls), `e2eeCommands.ts` (Tauri commands) |
| `src/features/e2ee/runtime/` | The webview's driver: client loop inputs, groups (create, commit, settle, join, re-add, recovery), membership ranking, sending, events, the 12-hour key package refresh |
| `src/features/e2ee/` components, hooks, utils | Timeline notices, composer notices, lock marks, encrypted attachments, mention and keyword rules |

The webview makes every server call (through `serverFetch`, which carries the session) and hands
the answers to the e2ee commands; those commands never talk to the server (apart from link
previews, which only the sender fetches).

### Cache tables (schemas v6 and v7)

- `message.e2ee_state`: `decrypted`, `invalid` (decrypted, broke a rule, stored without content),
  `placeholder` (this device cannot decrypt it: sent before it joined, or in an older
  incarnation) or `outgoing` (sent here, not acknowledged yet). `NULL` for plaintext rows.
- `e2ee_conversation`: per conversation, the incarnation this device holds, an incarnation it
  is creating, the first epoch it can read, whether it was removed, whether leaves wait for
  verification, devices that failed verification, a committer whose Commit was refused for
  lying, a pending re-add request, the last update path, who reset each incarnation, and
  (`membership`, v7) the principals processed Commits added and removed.
- `e2ee_outgoing`: messages and edits until the server acknowledges them, with the content and
  franking key to resend them in a newer epoch.
- `e2ee_verified_device`: devices whose certificate verified, with the certified key.
- `e2ee_readd_honored`: when this device last acted on a device's re-add request.
- `e2ee_pin` (v7): conversations this device knows are encrypted, with the server's
  `encryptedAt` as first seen and a direct message's two principals. Never deleted, `forget`
  included. The migration pins every conversation whose group this device held, was creating
  or waited to be re-added to.
- `e2ee_peer` (v7): per principal, the seq and hash of the head of the longest key log verified
  here, and the device ids seen revoked.

The row upsert keeps "higher version wins", with two exceptions: a placeholder never replaces
a readable row, and a readable row (decrypted, or restored from the archive) replaces a
placeholder whatever the versions. `RESET` drops plaintext rows and placeholders and keeps
decrypted ones. The archive skips placeholders and outgoing rows; decrypted rows carry
`payload.e2ee` (`docs/specs/history-archive-v1.md`).

## The client loop

The cache sync (`docs/local-message-cache.md`) drives it; nothing decrypts outside the feed.

```text
per feed page:
  for each conversation in it that is encrypted or has local group state:
    fetch mlsCommits(incarnation, from the local epoch)          (webview)
    fetch thread(id).rootMessageId for encrypted thread replies   (webview)
  message_cache_sync_apply(page, those inputs)                     (Tauri, one transaction)
    per encrypted entry, in version order:
      older incarnation, before the join epoch, or > 2 epochs back -> placeholder
      past the local epoch -> apply the handed-in Commits up to it first
      decrypt once -> decrypted row | invalid row | own message (keeps its stored plaintext)
    feed drained -> apply the remaining Commits
  notes -> webview: what stopped, leaves to verify, decrypted messages for keyword toasts
```

A conversation stops (its cursor stays, nothing past the entry is stored) when a Commit or a
thread root is missing, when the device has no state for the entry's incarnation, or when its
group waits for a re-add. The webview resolves it and syncs again: Welcomes are processed; a
device the server counts in the group but that has no state asks to be re-added; a device that
is not in the group gets placeholders.

Real-time `NewMessage` / `MessageUpdated` of encrypted messages are only signals, like
`MlsCommitAccepted`; the timeline re-reads the cache after each page.

The timeline of an encrypted conversation reads its messages from the cache and their reactions,
pins and threads (`reactions`, `isPinned`, `rootThreadId`) from the server's `messages` query
for the same window: the server keeps those in the clear and the change feed does not version
them, so a cached copy is as of the message's last change. The same holds for the web app's
store. Without an answer from the server the cached copy shows.

## Sending

`sendEncrypted` (and `editEncrypted`) run under the conversation's lock:

1. Catch up (the loop above for this conversation). No group yet: create it. Pending removals,
   and pending adds with a key package: commit them first, so a new device reads the message.
   Adds that cannot be committed do not stop the message; pending removals do.
2. Encrypt files on the Tauri side (`e2ee_attachment_encrypt`: the secret stays there until the
   message is encrypted) and fetch link previews (`e2ee_link_preview`). A preview is fetched only
   from the public internet, under the server's outbound address policy (`src-tauri/src/outbound.rs`):
   each hop's host is resolved and every address checked before connecting, the connection goes
   to the checked addresses, at most 3 redirects are followed, each checked the same way, and no
   proxy is used. A link to this computer, the local network, a link-local or metadata address, or
   one that redirects there gets no preview. The whole fetch takes at most 5 seconds.
3. `e2ee_encrypt_message`: the content (client-chosen UUID v7, `<@principalId>` mentions,
   `replyTo`, `threadRootId`, `forwardedFrom`, attachments, previews) is encrypted and its
   plaintext row stored as `outgoing` in the same transaction.
4. `sendEncryptedMessage`. `STALE_EPOCH`: catch up, `e2ee_reencrypt_message` (same id, content
   and franking key), send again. `MLS_COMMIT_REQUIRED`: commit, re-encrypt, send. No answer:
   send the same bytes again. Any other refusal undoes the row (a refused edit puts the old
   text back) and gives the body back to the composer.
5. Upload the blobs with `blobSha256`, file name `encrypted`, type `application/octet-stream`.

Edits send the whole new content at `rev + 1`. Deletes, reactions and pins are unchanged.
Forwards into an encrypted conversation send new content (an encrypted source's blobs are
uploaded again under the new message); an encrypted message forwarded into a plaintext
conversation asks first, then uses `sendMessage(forwardedFromMessageId)`.

## Membership

`Conversation.mlsGroup` lists the group devices, pending adds and removes, and re-add requests.
On `MlsMembershipChanged` the device rechecks every leaf against fresh key logs and device lists,
then, if it can commit, waits `min(rank, 8) × 15 s` plus up to 3 s and commits every pending
change at once (after refetching and checking that its epoch is the server's). The device that
added or removed members commits at once; a member's own other device ranks first for its new
device. Also scheduled per conversation: creating a group nobody created within a minute, the
weekly self-update (a day's spread after it falls due), a new incarnation when a re-add waits
over 10 minutes or the group runs another suite.

A pending add the claim leaves out (no key package, or a device whose pending Welcomes leave no
room for one more) waits for a later round; nothing is committed when it was the only change. A
Commit refused because an added device ran out of room since the claim (`VALIDATION`, `… has
too many pending Welcomes`) is dropped and built again, within the 3 attempts a Commit gets, and
the next claim leaves that device out; a first Commit is built once more, as when it leaves a
member out.

## Welcomes

On start, every 12 hours, on `MlsWelcomeAvailable` for this device, and when a conversation
stops for lack of group state, the webview reads `myMlsWelcomes` from this relay and then from
each host of a space on another relay, 100 at a time and at most 3 pages per server (past the
256 a device may hold). Each page is joined (join, catch up with the Commits since), then
acknowledged whatever became of each Welcome (`ackMlsWelcomes`, at most 100 per call), then the
leaves of the conversations it joined are checked. The next page starts after the last Welcome
read (`after`), so a page whose acknowledgement did not take is not read twice in one pass; a
page shorter than 100 ends it. A Welcome left over is read again on the next pass, where it is
refused as a replay and acknowledged. This relay's failures end the pass; another host that
does not answer is skipped until next time.

A leaf that does not verify (after one refetch) stops sending in the conversation, shows
"Unverified device present", and is removed at once if the server agrees.

## Key packages and identity

On start and every 12 hours: `e2ee_ensure_identity` (the MLS key and its `mls-key` statement,
signed by the device key), then `myMlsKeyPackageStatus` → `e2ee_key_packages` (prune, top up to
20 below 10, a new last-resort package when needed) → `uploadMlsKeyPackages`. A re-add request
uploads 5 fresh one-time packages after the request. While the app is used, a new last-resort
package goes up about every 30 days, which keeps the device counted as active. The same runs
right after sign-up, while the recovery kit is shown. A key package's lifetime runs from an hour
before it was made to an hour short of 90 days after, so a server whose clock is behind this
one still accepts it.

## Hardening

What this device holds the server to, whatever it answers later:

- **Encryption pin.** A conversation whose group this device holds, creates or waits to be
  re-added to, that it saw an encrypted feed entry in, or that it saw `encryptedAt` on is pinned
  in `e2ee_pin` for good. The UI treats a conversation as encrypted when the server says so or
  it is pinned. A pinned conversation the server answers `encryptedAt: null` for shows
  "Encryption was reset by the server" and stops sending; every plaintext write (`sendMessage`,
  `replyToMessage`, `editMessage`, `forwardMessage`, a plugin's post) asks the pin first and is
  refused; it is never upgraded again.
- **Direct messages.** A DM is pinned to its two principals on first use (the two the server
  lists, one of them this device's). Pending adds of anyone else are never committed and the
  conversation says "The server tried to add <name> to this conversation" and stops sending
  until they are gone; leaf verification counts only the two as members, so a third principal's
  leaf is "Unverified device present" and removed.
- **Membership lines.** "<name> was added" and "<name> was removed" come from the Commits this
  device processed (principals that gained their first leaf or lost their last), placed before
  the first message of the epoch the Commit made, never from the server's member list.
- **Sender.** A feed entry whose author has no principal id, or whose `senderDeviceId` is not the
  decrypted sender's device, is stored as "could not be verified". A decrypted message is shown
  as its MLS sender's: device to principal to workspace member.
- **Welcomes.** A Welcome to an epoch this device's state of that incarnation already reached is
  refused (`E2EE_STALE_WELCOME`, acknowledged, no re-add request) unless the group waits for a
  re-add. A Welcome that does not open while the device holds working state of its incarnation
  is a leftover, not a reason to ask for a re-add.
- **Commits.** A Commit whose proposals are not exactly the adds and removes its summary names,
  or that carries any proposal other than Add and Remove, is never merged: the group waits for
  a re-add and the committer is named as misbehaving.
- **Peer keys.** Another device's HPKE public key must be 1,216 bytes, an X-Wing key of suite
  0x004F. A key package with a key of another length is not added, a Commit that leaves one in
  the tree is never merged (the group waits for a re-add, the committer is named as
  misbehaving), a Welcome whose tree holds one is refused, and this device's own Commit fails
  rather than encrypt to one, unless it removes that device.
- **Key logs.** The first key log verified for a principal pins its head (`e2ee_peer`). A served
  log must contain the pinned head; a shorter or forked one is refused ("<name>'s identity
  changed in a way RIM cannot verify", reason `keyLogForked`) and the pin moves only along valid
  rotations.
- **Certificates.** A device certificate signed at a `keySeq` that a recovery rotation follows is
  refused, as the server refuses such plugin manifests.
- **Revocations.** A `revocation` is verified (by an identity key of the log, or by the revoked
  device's own key). A verified revocation or a `revokedAt` is remembered with the head pin, so a
  server that stops listing it changes nothing here; one that does not verify keeps the device
  out this time only.
- **Principals from another relay.** A principal this relay cannot answer for is fetched with
  `remoteIdentity` from their own relay (`relay-client.md`) and goes through the same checks,
  the head pin and the revocation memory; its profile card must also verify against the log's
  head, or nothing served about it is used ("keyLogInvalid").
- **Keys.** Ed25519 keys must be canonically encoded points that are not of small order, an
  inception's or rotation's identity key must differ from its recovery key, and key log entries
  with unknown fields are refused, as on the server.

## What the person sees

- A lock beside encrypted messages and conversations.
- "Messages from here on are end-to-end encrypted" where the conversation became encrypted, and
  "sent before encryption" on older plaintext messages.
- "Earlier messages were sent before this device joined", one line per run of placeholders,
  with "Restore from history archive" when an archive is set up.
- "Encryption was reset by <name>'s <device>" between incarnations.
- "A message from <sender> could not be verified" for invalid messages.
- "<name> was added" and "<name> was removed" where processed Commits changed who is in the
  group.
- Above the composer: "Not encrypted yet: <name> has not set up encryption on a desktop device";
  the unverified-device warning (sending stops); "This device can't read new messages until
  another device re-adds it". The web app runs the same flows once the browser is a linked
  device (`e2ee-web.md`).
- Keyword notifications for encrypted groups at the "mentions" level are matched on this
  device after decrypting, as a desktop notification without an inbox entry.
- Notification inbox entries and desktop notifications of encrypted messages show the text this
  device decrypted, read from the cache; "Encrypted message" while the cache does not hold it
  decrypted. The inbox refreshes when the cache changes. A desktop notification usually arrives
  while the sync its message started is still decrypting it, so it waits for the sync to
  announce the message (`MESSAGES_DECRYPTED` on the event bus), at most 4 seconds. The web app
  reads its own store.
  Settings > Notifications > "Hide text of encrypted messages" keeps that text out of desktop
  and browser notifications on this device, which then say only who sent the message.
  Messages are decrypted for the open workspace and Direct messages, so a notification from an
  encrypted conversation of another workspace waits up to four seconds and then reads "Encrypted
  message".

New DMs and groups are created with `encrypted: true` when the creator has a device set up for
encryption (`PrincipalDevice.mlsActive`); members who are not ready yet are invited and join when
they accept with a ready device. Existing ones are upgraded by an eligible member's desktop when
it opens them and everyone is ready.

## Plugins, the agent, pipelines and lenses

The server cannot read an encrypted conversation, so whatever reads its text does it on this
device, and only when the person allowed it.

- **Plugins** read and post through the client message service (`docs/plugin-chat-methods.md`):
  reads come from the cache, posts go through the encrypted send path. An encrypted DM or group
  needs `chat.read.encrypted` or `chat.write.encrypted` on top of the plain capability, each
  with its own consent line, and the plugin's Activity in Settings counts the encrypted
  messages it read per day. A plugin never sees franking keys, attachment secrets, MLS state or
  ciphertext, nor placeholders or messages that could not be verified.
- **The assistant** is off in every encrypted conversation until the person turns it on from the
  conversation's menu ("Assistant: off in this conversation"), after the warning that the text of
  the conversation goes to the model provider; the switch is per conversation and kept on this
  device (`useAgentEncryptedStore`). When it is on, `chat.get_recent_messages` and
  `chat.search_messages` read the cache instead of the server, and `chat.post_message` sends
  through the encrypted send path after the person confirms each post
  (`src/features/agent/encrypted/`). A server-wide `chat.search_messages` adds this device's
  hits in the conversations the agent is on in. `chat.create_group` still creates a plaintext
  group on the server; this desktop then upgrades it as any plaintext group
  (`runtime/upgrade.ts`), once every member is ready.
- **Pipelines** run on the server on metadata only: a "Message contains" condition never
  matches an encrypted message, and the editor says so under the pattern.
- **Lenses** are applied on this device in an encrypted conversation, over the loaded pages:
  "Text contains" and "Has links" never match an encrypted message; author, attachments and
  pins match as usual (`src/features/lenses/utils/localLens.ts`). The lens editor says so
  under a text condition.

## Reporting an encrypted message

"Report message…" on an encrypted message sends `reportEncryptedMessage` with what the cache row
keeps in `payload.e2ee`: the exact content bytes (`content`, base64url of its UTF-8), the
franking key, the server's receipt and its key id, the sender's user and device ids, and
`sentAtUs`. The server recomputes the commitment and the receipt; a match stores the content
with the report, so it stays reportable after the sender deletes the message. The dialog says
that the content and attachments go to the moderators and nothing else from the conversation.
A placeholder (this device could not decrypt it), a message that could not be verified, and an
own message the server has not acknowledged yet cannot be reported; the dialog says why.

Moderators see a verified report in Settings → Workspace → Moderation as "Encrypted · verified".
A DM or group lives in the relay's direct space, which has no moderators: the dialog says the
report goes to the people who run the server, and the instance operators see it in Settings →
Instance → Moderation under "Reported direct messages", the same way.
"Show reported message" fetches `messageReport` (each fetch is an audit row, so it is fetched
once per opening) and shows:

- the body as plain text, `<@principalId>` mentions as `@name`;
- each attachment's name and size, downloaded from
  `/api/reports/{reportId}/attachments/{blobSha256}` and decrypted by
  `e2ee_reported_attachment_decrypt` with the entry of the verified content (hash, then size,
  checked), so a moderator outside the conversation can open it;
- the sender, their device, the conversation (its title when this device knows it) and the send
  time, and "Verified: this is the exact message <sender>'s device sent. Other messages in the
  conversation are not shown and are not verified.";
- when the server deletes the content (90 days after the report is closed);
- "Delete message", which deletes the message for everyone, also from a conversation the
  moderator is not in.

## Trying it with two desktops

Needs rim-server with the e2ee server work (S4-1) merged and running locally, and two accounts
that signed in with device keys (a key signup, `docs/device-linking-desktop.md`).

1. Run the server and export its schema: `curl -s http://localhost:8080/api/sdl > schema.graphql
   && npm run codegen`.
2. Start two desktop instances, each with its own app data: two computers or two OS users are
   simplest. On Linux one machine works with a second data directory: run `npm run tauri dev`
   for the first, and the built app (`npm run tauri build`) with
   `XDG_DATA_HOME=/tmp/rim-second src-tauri/target/release/rim-ui` for the second.
3. Sign in as each account. Each uploads key packages on start.
4. Open a new DM from one to the other and send its first message: it is created encrypted,
   and the other side joins from the Welcome. Send, edit, delete, react, reply in a thread, attach a file.
5. For a migration, open an existing plaintext DM: the marker appears where it became
   encrypted.
6. Link a second device to one account: the other members' devices add it after their rank's
   delay; it shows earlier messages as one line and restores them from the history archive.
7. To try reports, make a third account a workspace Moderator. Report a message with an
   attachment from the DM, then open it in the moderator's Settings → Moderation, download the
   attachment and delete the message.

Tests: `cd src-tauri && cargo test e2ee` (against `rim_mls` and real cache databases, with an
in-process server), `cargo test plugin_view`, `npx vitest run src/features/e2ee
src/features/plugins/chat src/features/agent/encrypted`.
