# Connect an agent

An agent is a program on your computer that works with its own AI model, such as Claude
Code. You can connect it to the RIM desktop app, choose which channels it may read, and approve
each message before it posts, or let it post in channels you choose without asking. This page shows
how. It is for the person using RIM.

## The short way

This is the quickest route, with an agent RIM starts itself; the rest of the page is the detail
and the other ways.

1. Install the desktop app and sign in ([Install](install.md)). Agents need the desktop app; the
   web app can't start or connect them.
2. Open **Settings > Agents** and turn on **Let agents on this computer connect**. Under **More >
   Supported agents**, choose **Install** next to an agent such as Claude Code, or **Add** next to
   one that shows **Found on this computer**. Sign in to the agent itself if it asks.
3. Choose **Open agent sessions**, then **Start a session**: pick the agent and the folder it
   works in. Each agent RIM runs also has **Start a session** in **Settings > Agents**.
4. In a channel's header choose **Ask an agent** (or **Ask agent about #channel** in its menu),
   pick the session, and answer **Let it read #channel**. Until you do, the agent can read
   nothing in RIM.
5. Tell it what to do. When it wants to post, RIM shows you the whole message, and it is sent
   under your name only after you press **Send**.

The detail: [Agents RIM starts](#agents-rim-starts), [Sessions](#sessions),
[Choose what it can read](#choose-what-it-can-read), [When it wants to post](#when-it-wants-to-post)
and [What RIM can't promise](#what-rim-cant-promise).

## Which one do I need?

- The **Assistant** is built into RIM, uses your own AI provider key and answers in a panel
  (<kbd>Ctrl+Shift+A</kbd>). It is set up in Settings > Assistant ([The assistant](ai-agent.md)).
- **Agents** are programs on your computer, such as Claude Code or Codex, that you connect to RIM
  or that RIM starts, and they see only what you grant. This page is about them, and about
  **cloud agents**, which work on your repositories in their provider's cloud
  ([Cloud agents](#cloud-agents)).
- Both are in the desktop app only, and RIM works the same without either.

The two are separate: what you allow one doesn't carry over to the other. Settings > Agents
starts with a line saying what agents are for, with a link to Assistant.

## Before you start

- **You need the desktop app.** The web app can't connect agents.
- **The agent runs on the same computer** as the app. Nothing on another computer can connect.
- **It's optional, and off until you turn it on.** RIM works the same without it.
- **Your account must be unlocked** while you connect an agent.

## Turn it on

Open **Settings > Agents** and turn on **Let agents on this computer connect**. The app then
listens on a port that only this computer can reach. If another program already uses that port,
the tab says so.

While the switch is off, nothing listens. Agents you connected earlier stay in the list, but they
can't reach RIM until you turn it on again.

If other people sign in to this computer, read
[On a computer other people sign in to](#on-a-computer-other-people-sign-in-to) first.

## Connect Claude Code

RIM ships a plugin for Claude Code. Claude Code fetches it from GitHub itself, so there is nothing
to clone or download by hand. Install it once: open a terminal and run

```sh
claude plugin marketplace add rim-platform/rim-ui --sparse .claude-plugin integrations/claude-code
claude plugin install rim@rim-platform
```

These two lines go in a terminal, not in Claude Code's chat.

- `rim-platform/rim-ui` is the plugin's repository on GitHub. The full address,
  `https://github.com/rim-platform/rim-ui.git`, works the same.
- `--sparse` makes Claude Code check out only the two folders the plugin needs, not the whole app.
- Claude Code reads the repository's default branch. To stay on one release, add `#` and its tag
  after the repository, as in `rim-platform/rim-ui#<tag>`.
- Building RIM from source, or trying the plugin before a release? Add it from your checkout
  instead: `claude plugin marketplace add /path/to/rim-ui`. `--sparse` doesn't apply to a folder.

Then:

1. Start Claude Code (`claude` in a terminal) and type "connect to RIM" in its chat.
2. Claude Code shows a code. RIM comes to the front and shows a dialog with a code too.
3. Check that the two codes are the same. Then choose **The code matches, connect**.
4. RIM says the program is connected and offers **Choose what it reads**.
5. Restart Claude Code, or type `/mcp` in its chat.

If the codes differ, or you didn't ask for this, choose **Don't connect**. Closing the dialog or
pressing Escape also refuses. A request nobody answers ends after two minutes.

Until you choose, the agent sees no workspaces: its `rim_list_workspaces` comes back empty and
says how you grant one. The same holds for an agent connected from RIM, below.

The name in the dialog is what the program calls itself. RIM can't check it, so the code is what
tells you it's the program you started.

Claude Code keeps its token in `~/.claude.json`, which any program running as you can read. The
[plugin's README](../integrations/claude-code/README.md) has the details.

**Other agents.** Any other program that speaks the Model Context Protocol connects from RIM
instead: see the next section.

## Connect another agent

Codex, opencode, Gemini CLI, GitHub Copilot, Cursor, VS Code and other MCP tools connect from
inside RIM. Claude Code can too, if you'd rather not use the plugin.

1. Open **Settings > Agents** and choose **Add an agent**. The command palette's **Connect an
   Agent…** opens the same window. It goes step by step, with **Back**, **Cancel** and
   **Continue**.
2. **Tool:** pick Claude Code, Codex, Gemini CLI, Copilot CLI, opencode, Cursor, VS Code or Other
   (MCP).
3. **How it runs**, only for a tool RIM can start: **RIM starts it** (recommended) installs it if
   it's missing and offers signing in once, with no token and no terminal; **I run it myself**
   gives it a token. For the other tools this step is skipped.
4. **Connect.** When RIM starts it, install it or add the copy on this computer here, with the
   installer's progress in the step; if that fails, **Run it myself instead** switches to a token.
   When you run it yourself, RIM adds the agent, with nothing granted, and shows its setup
   **once**:
   - the address, `http://127.0.0.1:47821/mcp`;
   - the token, hidden until you choose **Show**, with **Copy**;
   - a tab for each tool, the one you picked open, with the setup to paste, the token already in
     it, and where it goes.

   For Claude Code, the desktop app can write that setup for you:
   [Let RIM add itself to Claude Code](#let-rim-add-itself-to-claude-code).
5. **Access:** tick the channels it may read. **Continue** stays off until something is ticked;
   **Skip for now** goes on with nothing granted.
6. **Done** sums up what you set up and says "Waiting for … to connect…" until the agent first
   reaches RIM, then "Connected just now". When RIM starts it, **Start a session** opens one.

There is no code to compare: you started it inside RIM. While **Let agents on this computer
connect** is off, the Connect step says so and offers **Turn on**, and shows no token until it's
on.

Closing the window before the Connect step adds nothing. An agent whose token you never showed,
copied or let RIM write for you is removed again when you go back from Connect, choose **Let RIM
start it**, or close the window before the last step. Closing it after the token was shown
keeps that one agent, listed as **Setup not finished** with **Finish setup**, which opens the
window again at Connect with a new token. Adding the same tool again offers **Use the unfinished
one** instead of a second entry.

### Let RIM add itself to Claude Code

On the desktop app, when you pick Claude Code and **I run it myself**, the Connect step looks for
Claude Code first and says what it found, such as "Found Claude Code's command line and its
settings, ~/.claude.json." Then it offers one of these:

- **Add it to Claude Code for me**, when Claude Code has no server called `rim` yet.
- **Update it**, when it has one: it shows that server's address, and updating gives it the new
  token under the same name. When that server is RIM's and a Claude Code agent you run is
  already connected, updating gives that agent the new token and keeps what it can read, instead
  of adding a second one. A server called `rim` that isn't RIM's is offered for updating too.
- Nothing to press, when RIM can't read the settings file (it isn't JSON, it's a link to another
  file, or it's very large): RIM says so and leaves the file alone.
- **Let RIM start it**, when RIM finds no Claude Code command line, even if it finds its
  settings file: Claude Code inside the Claude app may not read that file.

**Do it by hand**, below the offer, always has the setup from the table further down.

Before it changes anything, RIM asks in a system dialog that names the file, for example "RIM
will add a server called rim to ~/.claude.json, so Claude Code can reach RIM on this computer. A
copy of the file is kept as ~/.claude.json.rim-backup." Choose **Add** (or **Update**) to go on;
anything else leaves the file as it was and the step says "You said no, so nothing was changed."

What RIM writes:

- the file Claude Code reads for your user: `~/.claude.json`, or `.claude.json` in
  `CLAUDE_CONFIG_DIR` when that is set;
- only `mcpServers.rim`, with `"type": "http"`, the address and an `Authorization: Bearer`
  header. Every other setting and server keeps its value, but RIM writes the whole file again:
  the keys at every level come back sorted by name (capital letters before small ones), indented
  with two spaces, and a number may be spelt differently, such as `1e3` as `1000.0`. The order of
  items in a list is kept;
- first a copy of the old file next to it, `.claude.json.rim-backup`. The next change replaces
  that copy, so keep your own if you want an older one;
- the new file, put in place in one step, so Claude Code never reads half of it.

On Linux and macOS both files are readable only by you (mode 0600, or narrower when the old file
was). On Windows RIM sets no permissions of its own: both files get the access rules of the
folder they're in, as any new file there does.

Then start or restart Claude Code; a session that's already open won't see the change. The step
shows "Waiting for Claude Code…" with a timer and moves on to **Access** when Claude Code first
reaches RIM. After two minutes it says "Claude Code hasn't connected yet", with **Check again**
and the steps to do it by hand.

To undo it, choose **Disconnect** (or **Remove**) for that agent in Settings > Agents. When
Claude Code's settings still hold that agent's token, the confirmation adds "This also removes
RIM from Claude Code's settings (a backup is kept).", and once the agent is disconnected RIM
takes `rim` out of `mcpServers` (and `mcpServers` itself when nothing else is left in it), with
the same rules as adding it: a copy first, the same permissions, the file put in place in one
step, a link or a file RIM can't read left alone. A `rim` server with another token, such as one
you changed by hand, is left as it is. If the file can't be changed, RIM says why and the agent
stays disconnected; remove `rim` by hand then, or put the `.rim-backup` copy back while Claude
Code is closed.

To stop an agent for a while without losing its setup, choose **Pause** in its **⋯** menu. Its
row then reads "Paused", and RIM refuses every tool it calls with "Claude Code is paused in RIM.
Resume it in Settings › Agents." (with its own name), which the agent can tell you. It can still
connect and list RIM's tools, so it needs no restart: **Resume** in the same menu lets it work
again at once. Its token, what it can read and what it may run stay as they were, and
Claude Code's settings are left alone. While it's paused, RIM won't start a session of its
program: **Start a session** is off, and the start window lists it as "Paused. Resume it in
Settings › Agents."

The setup each tab gives, with your token in place of `TOKEN`:

| Tool | Where it goes | What it adds |
|---|---|---|
| Claude Code | a terminal; it saves to `~/.claude.json` for your user, so it works in every folder | `claude mcp add --transport http --scope user rim http://127.0.0.1:47821/mcp --header "Authorization: Bearer TOKEN"` |
| Codex | `~/.codex/config.toml` | a `[mcp_servers.rim]` table with `url` and `http_headers = { Authorization = "Bearer TOKEN" }` |
| opencode | `~/.config/opencode/opencode.json` | `mcp.rim` with `"type": "remote"`, `url`, `"enabled": true` and `headers` |
| Gemini CLI | `~/.gemini/settings.json` | `mcpServers.rim` with `httpUrl` and `headers` |
| Copilot CLI | `~/.copilot/mcp-config.json` | `mcpServers.rim` with `"type": "http"`, `url`, `headers` and `"tools": ["*"]` |
| Cursor | `~/.cursor/mcp.json` | `mcpServers.rim` with `url` and `headers` |
| VS Code | your user `mcp.json` (**MCP: Open User Configuration**) | `servers.rim` with `"type": "http"`, `url` and `headers` |
| Generic | any MCP client that speaks streamable HTTP | the address, and the header `Authorization: Bearer TOKEN` on every request |

Merge a JSON setup with what the file already holds. Use the file in your home folder, not one
inside a project, so the token isn't shared or committed with the project.

**Keep the token safe.** The token is saved in that tool's settings file. Any program running as
you can read it. RIM won't show it again. If you lose it, disconnect this agent and connect again.

**If it doesn't connect:**

- The tool must use the streamable HTTP transport. RIM doesn't serve the older SSE transport, and
  answers anything but a `POST` with 405.
- VS Code and Gemini CLI fall back to SSE when streamable HTTP fails, so an error about SSE means
  the first attempt failed: check the address, the token and that the switch is on. In Gemini CLI,
  the key is `httpUrl`; `url` there means SSE.
- A wrong or disconnected token gets 401. opencode then starts its sign-in flow, which can't work
  with RIM: connect again and paste the new token.
- RIM must be running and unlocked. A locked account answers 423.
- After a restart the agent gets 401 and Settings > Agents lists nothing: RIM couldn't save the
  connection on this device. See
  [When RIM can't save on this device](install.md#when-rim-cant-save-on-this-device).

## For tool authors: the pairing protocol

A program can also ask to connect itself, the way RIM's Claude Code plugin does. The person
compares a code and approves in RIM, and the program collects its token once.
[`pair.sh`](../integrations/claude-code/scripts/pair.sh) is a working example.

Every request is a `POST` to `http://127.0.0.1:47821` with `Content-Type: application/json`, a
`Host` of `127.0.0.1:47821` or `localhost:47821`, no `Origin` header, and a body of at most 1 MiB.
Answers are JSON.

**1. Ask.** `POST /pair` with `{"name": "<what the program calls itself>"}`. RIM removes control
and invisible characters from the name, collapses spaces and keeps the first 64 characters.

- `200 {"requestId": "...", "pollSecret": "...", "code": "123456", "expiresIn": 120}`: RIM shows
  the person the name and the code. Show the same six-digit code to the person, and keep the poll
  secret to yourself.
- `400 {"error": "bad_name"}`: nothing visible is left of the name.
- `409 {"error": "pairing_in_progress"}`: another request is waiting for the person.
- `429 {"error": "try_later"}`: a request was refused or expired less than 10 seconds ago.

**2. Poll.** `POST /pair/poll` with `{"requestId": "...", "pollSecret": "..."}`, every couple of
seconds:

- `200 {"status": "pending"}`: the person hasn't answered yet.
- `200 {"status": "approved", "token": "rimagent_..."}`: the person approved. This answer comes
  once; the token is never handed over again.
- `200 {"status": "refused"}` or `200 {"status": "expired"}`: it's over. A request expires 120
  seconds after it started, and an approved token not collected within 120 seconds is thrown away.
- `404 {"error": "unknown_request"}`: no such request, or a wrong poll secret. The two are answered
  alike.

**3. Use the token.** Send MCP JSON-RPC messages as `POST /mcp` with `Authorization: Bearer
<token>`. A token RIM doesn't know, or one whose agent was disconnected, gets
`401 {"error": "not_paired"}`.

**Answers from any path:**

| Status | `error` | Why |
|---|---|---|
| 400 | `bad_body` | the body isn't a JSON object (`/pair` and `/pair/poll`) |
| 403 | `bad_host`, `has_origin` | the `Host` isn't local, or an `Origin` header was sent |
| 404 | `not_found` | another path |
| 405 | `method_not_allowed` | not a `POST` |
| 408 | `slow_body` | the body didn't arrive within 10 seconds |
| 413 | `too_large` | the body is over 1 MiB |
| 415 | `bad_content_type` | not `application/json` |
| 423 | `locked` | the person's account is locked |
| 429 | `busy` | too many requests at once |
| 503 | `not_ready` | the app didn't take the request in time |
| 504 | `timed_out` | the app took it but didn't answer within 120 seconds |
| 500 | `internal` | answering failed |

Store the token where only the person can read it, and never print it or put it in a model's
context.

## Agents RIM starts

The desktop app can also keep agent programs it may start itself. Each is one row in **Settings >
Agents**, tagged **Started by RIM**, and **More > Supported agents** installs and adds them. The
web app can't: it says "Starting agents needs the desktop app". Each one is a program that speaks
the Agent Client Protocol, and RIM starts it as you, with access to your files.

**The supported agents.** **More > Supported agents** lists Claude Code, opencode, Goose, Codex, Gemini CLI and
GitHub Copilot, one row each, with what RIM finds for it on this computer:

- **Install**, with the version and licence RIM would install, how big it is and where it comes
  from, when it isn't installed and isn't on your `PATH`. The size is the download for Claude
  Code, opencode and Goose, and what npm puts on disk for Codex, Gemini CLI, GitHub Copilot and,
  on Windows, Claude Code.
- **Installed by RIM** and its version, with what its files use, **Update to** a newer version
  when there is one, and **Remove files**.
- **Found on this computer**, when it's on your `PATH` because you installed it yourself.
- **Not available on this computer**, with the reason, when RIM can't install it here.

Under the list, one line says what the agents RIM installed use on this computer in all,
including RIM's Node.js and the agents that run on it.

**RIM installs it for you.** **Install** shows one system dialog, not a page of RIM, that names
the agent, its version, its licence, where it's downloaded from and, when RIM could tell, how big
it is and what Node.js adds. Only **Install** goes on:

- RIM takes the version from the Agent Client Protocol registry, and downloads only from the
  source fixed for each agent: the agent's own release on GitHub for Claude Code, opencode and
  Goose, the npm package for Codex, Gemini CLI and GitHub Copilot. Claude Code comes from its npm
  package where the registry has no release for the computer, as on Windows. A registry entry that
  points elsewhere is refused.
- It checks each download against its checksum before it unpacks it, and npm checks its packages
  itself.
- Codex, Gemini CLI, GitHub Copilot and a Claude Code from npm run on Node.js. RIM downloads its own
  Node.js once, from nodejs.org, and uses it even when your computer has its own. Their packages
  install without running their install scripts.
- Everything goes into RIM's own folder; nothing is installed for the whole computer. RIM keeps
  no download cache: each download and npm's cache are deleted once the install ends.
- RIM may then start the program it installed, so no second dialog asks. RIM adds it to
  the list of agents and connects an agent for it, with nothing granted.

The row says how far it got: downloading Node.js, downloading with how much of it arrived,
checking, unpacking and installing. **Update to** installs the new version the same way, moves
the agent to it and only then deletes the old one. **Remove files** asks first, deletes the
agent's files, removes its row from the list and disconnects its agent; RIM refuses
while one of its sessions runs.

**Or use one you installed.** An agent on your `PATH` keeps working as before.

1. Under **More > Supported agents**, choose **Add a program**, then a preset or **Custom…**.
   - The presets are Claude Code (`claude-agent-acp`), Codex (`codex-acp`), Gemini CLI
     (`gemini --acp`), GitHub Copilot (`copilot --acp`), opencode (`opencode acp`) and Goose
     (`goose acp`).
   - **Custom…** asks for a name, the program (a full path, or a name found on your `PATH`) and
     its arguments, one per line.
   - Each can have a default folder, the full path of the folder its sessions start in. Write it,
     or choose **Browse…** to pick it in your system's folder dialog. Without one, sessions start
     in your home folder.
2. Choose **Add**. A system dialog asks whether RIM may start that program with exactly those
   arguments. Only **Allow** saves it. Changing the program or its arguments later asks again;
   changing the name or the folder doesn't.
3. RIM connects an agent for it, with nothing granted, as **Add an agent** does. It's one row in
   the list with the others, and you choose what it may read the same way.

When RIM can't find a program on your `PATH` any more, its row says so: install it under **More >
Supported agents**, or choose **Edit program…** in the row's **⋯** menu to point at the one you
installed.

**Sign in.** Each agent needs you to sign in to its own service once on this computer. RIM can't
tell whether you already have, so right after installing an agent its row says: "If you haven't
used it on this computer before, sign in once." If you already use the agent here, skip it: a
session tells you when the agent needs you to sign in. Choose **Sign in** in an agent's **⋯** menu
in the list, or right after installing it. RIM starts the agent for a moment, asks
how it signs in, and shows each way it offers, with its name and description. The dialog says
you can close it when you're already signed in.

- **Open terminal** opens your computer's terminal running the agent's own sign-in, after a
  system dialog that shows the exact command. Finish signing in there, then come back. When RIM
  finds no terminal, it shows the command to copy and run in one. RIM doesn't open a terminal
  that would change variables such as `PATH`, `LD_PRELOAD`, `NODE_OPTIONS` or a proxy.
- **Sign in** asks the agent to sign in itself: it usually opens your browser, and RIM waits up
  to ten minutes while you finish there.
- A way that reads environment variables names them. Set them before starting RIM: RIM doesn't
  set them for you.
- Goose and opencode set up with `goose configure` and `opencode auth login`; when they name no
  way of their own, **Open terminal** runs those.

What you sign in with stays with the agent: RIM never sees your passwords, keys or tokens. When a
session finds the agent isn't signed in, it shows **Sign in to** the agent; once you have,
**Try again** starts the agent again in the same folder and sends the prompt it refused.

The agent keeps its own settings, its own tools and its own permission rules. **Remove** stops
RIM starting the program and disconnects its agent; the files of one RIM installed stay until
you choose **Remove files**. Disconnecting that agent in the list above removes the program from
this list too.

### Agent teams

In a project, a session can lead an agent team: it starts sessions of the programs you added as its
workers, gives them tasks and reads what they did, within what the team's settings allow. A team can
have several leads at once. Each lead and each worker works in a git worktree of the project's
folder, or of the repositories it holds. Turning teams on, their settings, starting a lead and
stopping a team are in Projects, under "Agent teams".

## Sessions

A session is one agent program, started by RIM in a folder you choose, that you direct from RIM.
Sessions run in the desktop app only; the web app says "Starting agents needs the desktop app".

**Start one.** Open **Agent sessions**: the **Open agent sessions** button in **Settings > Agents**,
or **Open agent sessions** in the command palette. Choose **Start a session**, or run **Start
agent session…**. Pick one of your agent programs (one RIM can't find is shown but can't be
picked) and the full path of the folder it works in, which starts as the program's default folder,
or as your home folder when it has none.
Write the path, or choose **Browse…** to pick the folder in your system's folder dialog.
RIM doesn't sandbox the agent: it runs as you in that folder, with its own tools and permission
settings. The session says so under its header.

**Tell it what to do.** Write in the box at the bottom and press Enter; Shift+Enter adds a line.
Only what you write there is sent to the agent: nothing it reads in RIM, no message from someone
else, no macro, plugin or command, and nothing the agent itself sends becomes a prompt. The one
exception is a fixed note RIM sends Codex when a command it ran in the background has ended, which
names that command and nothing else (see **Commands in the background** below). The box waits while
the agent starts, and says so.

**Messages while it works.** While Claude Code or Codex works or waits for your answer, **Enter**
sends your message right away, and the agent reads it at its next step. The transcript shows it as
"You, while it worked". **Ctrl+Enter** (**Cmd+Enter** on macOS) or **Send when it finishes** queues
it for the end of the turn instead. Other agents queue as below, unless they say they can take a
message mid-turn. One of the agent's own commands, such as `/compact`, and a project's unchanged
Wrap up request are always queued, since they need a turn of their own. If you cancel the turn
before the agent has read your message, the message may be lost, and Codex can also miss one sent
just as a turn ends.

**Commands in the background.** Claude Code and Codex can leave a long command, such as a build or a
test run, running in the background and end their turn, so you can send the next message meanwhile.
RIM asks them to do so for a command that takes more than a few seconds, but the agent decides;
other agents don't do this in RIM. A list above the box, **Running in the background**, shows each
command and how long it has run. Choose a command to go to its card in the transcript, where it says
"In the background". **Stop** ends that command only. **Hide** folds the list away, and the count
beside the session's status, such as "2 commands", shows it again; the lists of sessions show the
count too. The commands **Show or hide background commands** (`agents.toggle_background`) and **Stop
background command…** (`agents.stop_background_command`), which goes to the first **Stop** in the
list, can be bound to keys.

When a command ends, the transcript says whether it finished or failed, and the agent goes on by
itself with the result: Claude Code does so on its own, and RIM sends Codex a short note that the
command has ended, once the agent is idle and nothing is queued. This turn nobody prompted uses your
plan like any other, can ask for your approval, and can be cancelled. Nothing goes on by itself after
a command you stopped. **Cancel turn** leaves commands in the background running. Stopping the
session, or quitting RIM, ends them, and the Stop dialog names them.

**Queued messages.** While the agent works or waits for your answer, you can keep writing and
keep a message for the end of the turn: with Enter for an agent that takes no message mid-turn,
with Ctrl+Enter or **Send when it finishes** otherwise. It goes to a **Queued** list above the box,
with the "About:" chip you attached. When the turn ends, RIM sends everything queued as one prompt,
the messages in order with a blank line between them. With Claude Code and Codex, **Send now** on a
queued message sends that one into the running turn instead. After **Cancel turn** (or Escape), or
a turn that ended with an error or a request to sign in, the queue is held instead, and **Send**
sends it; pressing Enter then sends the queue with your new message at its end. **Edit** puts a
queued message, and its chip, back in the box, once the box is empty; **Remove** drops it. The
queue lives only while the session runs: stopping the session drops it, and the Stop dialog says
so.

**Follow it.** The agent's answer appears as it writes it. Its thinking is folded under
**Thinking**. Each tool call is a card with its kind, title and status (pending, running, done,
failed, cancelled, in the background or stopped). Two or more actions in a row fold into one line
with their count and kinds, such as "14 actions · 8 commands, 4 reads, 2 edits", or with what is
running now; open it to show each action, and a failed action or a wait for your answer shows on
the line. Open a card to see the files it changed, as removed and added lines, the text it returned,
the files it touched and what it was called with. A plan shows as a checklist. All of it
is shown as plain text: nothing the agent sends runs in RIM.

**Approve or refuse.** When the agent asks before a step, a card shows what it wants to do and a
button for each answer it offers, such as **Allow once**, **Always allow** or **Reject**. Only
those buttons answer it: no command, keybind, macro, plugin or agent can. What "always" means is up
to the agent and its own settings. When the request names a RIM workspace or channel by its id, the
card, and later the tool call's card, also says which one it is, such as "In RIM: #backend in Demo
Team", above what the agent sent.

**Cancel or stop.** **Cancel turn** stops what the agent is doing now and refuses its waiting
requests; the session stays open for your next prompt. <kbd>Escape</kbd> on the session's page does
the same while the agent works or waits for you, and leaves the page only when nothing runs. A held
key, or a second press within a second, does nothing more. A menu, a panel or a field that answers
Escape itself takes it first, and in Vim mode the first Escape leaves the prompt field. The command
is **Cancel the agent's turn** (`agents.cancel_turn`), which you can bind to other keys. **Stop**
ends the agent program, after asking while a turn or a command in the background is running; **Stop
agent session** does the same for the session that's open. Quitting RIM stops every session. Closing
the window to the tray keeps them running, and signing out stops them.

**Name it.** A session is listed by the title its agent gives it, or by your first prompt until
it does. To give it a name of your own, write it in **Name (optional)** when you start the
session, or later choose the pencil beside the title in the session's header, **Rename** on its row in **Agent sessions**, or run **Rename agent session…** while its
page is open. Write the name and press Enter, or click away, to keep it; Escape drops the change.
The name is one line of at most 120 characters, and it is shown everywhere the title was: the
lists, the page, notifications and the chooser of **Ask agent**. Saving an empty name brings back
the agent's title. It is kept on this device with the session's entry in the recent list, and the
agent never sees it.

**Find one.** <kbd>Ctrl+K</kbd> and the search field in the top bar find running sessions by
title, agent or project, and <kbd>Enter</kbd> opens one. With an empty <kbd>Ctrl+K</kbd> field, up
to three head the list, the ones waiting for you first. Sessions that don't run aren't listed there
([Search UI](search-ui.md#the-search-box)).

**Projects in the lists.** In the short lists, Home's **Agent sessions** box and the top bar's
menu, a session of a project shows the project's name beside the agent's. A project's own page
leaves it out, since every session there belongs to it.

**Wrap up.** In a session that belongs to a project, **Wrap up**, before **Stop**, asks the agent
for a handoff note for the project and opens the draft beside the transcript; it waits while a
turn runs. See [Projects](projects.md#handoff-notes).

**Leave it.** Leaving a session's page keeps the session running. The arrow beside the agent's
name goes to **Agent sessions**. **Back** in the top bar goes to where you were before: the list
for a session opened from it, the channel for one opened with **Ask agent about**. Home, **Direct
messages** or a workspace on the rail opens that place, a workspace with its conversations
([Navigation](navigation.md#the-top-bar)). <kbd>Ctrl+J</kbd> switches between the session and
where you were. What you typed and haven't sent, the cursor and the scroll position are kept
while the app runs, and never stored.

**A session in its own window.** **Open in new window**, the button in the session's bar, moves the
session's page into a small window beside RIM's main one. So does the same item in the right-click
menu of a session in **Agent sessions** and in the top bar's menu of sessions. The small window has
the whole page: the transcript, the agent's requests, the settings and the prompt with what you had
typed. Its title says so when the agent waits for you. <kbd>Escape</kbd> there cancels the turn and
never closes the window. A keybind that minimizes, maximizes or closes a window acts on the small
one there, and one for anything else but that session brings the main window forward first. A link to the session's project, or to the lead of a worker, opens in the main window too.

A session is in one place at a time. Meanwhile its page in the main window says "This session is in
its own window", with **Show window**, and **Bring it back here**, which closes the small window. In
the lists such a session has a small icon, and opening it brings its window forward. Closing the
small window never stops the session. Leaving the workspace open in the main window keeps the small
windows open; signing out, locking the account and quitting RIM close every one. A chat can have a
window of its own too ([Navigation](navigation.md#a-chat-in-its-own-window)).

**The agent's settings.** Under the header, the session shows the settings the agent offers, such
as its model, reasoning effort or mode, each as a list with the agent's name for it, the model
first. Changing one asks the agent, which answers with all its settings as they now are; when it
refuses, the session says why. They can't change while a turn is running. An agent that offers no
such settings but has a list of models gets a **Model** list, and one with only modes a **Mode**
list. When the agent's default entry says which model it uses, the list shows that model, such
as **Opus 5.5 · Default**, and a line under the list says what the selected entry does: that it
follows the agent's default model, or the model's own description. RIM remembers the model you
chose last for each agent program, and a new session of it
switches to that model before your first prompt when the agent still offers it; otherwise the
agent's own default stays. Only you change these, from the session: nothing an agent or a message
sends does.

**Context use.** Next to its status, the session bar shows how much of the agent's context is in
use, when the agent reports it: a small bar and a percentage, with the tokens on hover. The bar
turns warm from 80% and red from 95%. An agent that reports nothing by the end of its first turn
gets the note "Context not reported". Two switches in **Settings > Agents > Agent sessions**
change what is shown: the percentage in the **Agent sessions** list for running sessions (on), and
the cost the agent reports, on hover (off). On a subscription plan that cost can be a price at API
rates rather than what you pay. RIM doesn't save the figures: a reopened session shows them after
the agent's next report. The switches stay on this device.

**Plan limits.** After the context use, the session bar shows how much of your plan's 5-hour and
weekly limits is used ("5h 12%", "Week 3%"), with the reset times on hover. They turn warm from 80%
and red from 95%, and say so when a limit is reached. Only Claude Code reports them today; for an
agent that doesn't, nothing is shown. The limits belong to your plan and are shared by all your
sessions. **Show plan limits** in **Settings > Agents > Agent sessions** turns them off.

**RIM's tools.** When **Let agents on this computer connect** is on and the agent can reach an
MCP server over HTTP, the session gets RIM's tools under the agent RIM connected for the program,
with what you granted it and nothing more. Otherwise the session says that RIM's tools are off, or
that the agent can't use them, and the agent works with its own tools only. The server they come
from is called `rim-session`, so a server named `rim` in the agent's own settings, which has its own
grants, is never used in its place. In Claude Code it is called `rim` and takes that server's place.

**Notifications.** When an agent starts waiting for your answer, or finishes a turn, while the RIM
window isn't in front, the desktop shows "<agent> is waiting for you" or "<agent> finished", with
the session's title and nothing else from the session. While RIM is in front but you're not on
that session, the same words show as a notice in the app with **Open** instead, never both. On
the session itself nothing shows. They follow your notification settings, and the open
workspace's pause and quiet hours. Choosing one opens the session, or brings forward the small
window it is in. RIM is in front when its main window or a small one is, and the notice shows in the
one you used last.

The same sessions show on the workspace rail as round buttons under **Direct messages**: up to four
that wait for your answer or finished or ended since you last had them open, without the one whose
page is shown ([Navigation](navigation.md)). Choosing one opens the session.

**Running and recent.** **Agent sessions** lists the sessions running now, as Working, Needs
you, Ready or Failed, and the recent ones (up to 20 for each project and 20 outside projects, so
a busy project doesn't push out the rest), with the agent, the title, the folder and when
it last did something. The title is the one the agent gives the session, or the start of your
first prompt. A dot marks a session that finished or started waiting since you last had it open.
The **Agent sessions** box on Home shows the same, up to six, with **New session** and **All
sessions** ([Home](home.md)). So does the **Agent sessions** button in the top bar, once you've
added an agent program: it shows how many sessions wait for you, or a dot while one is working,
and opens a menu under the bar. The menu lists every running session, then recent ones up to six
rows in all. <kbd>Ctrl+Shift+J</kbd> opens it too. It opens on the session you had open last, or,
on a session's page, the one before. <kbd>ArrowUp</kbd> and <kbd>ArrowDown</kbd> move among the
sessions, <kbd>Enter</kbd> opens one, and <kbd>Escape</kbd> or the same keystroke closes the
menu.

**Transcripts aren't kept.** RIM keeps a session's transcript in memory while the app runs, and
never stores it. The recent list keeps only the agent, the folder, the agent's id for the session,
the title, the times and the project it belongs to, sealed with your account on this device. The agent may keep its own
history, in its own way.

**Reopen one.** A session you stopped keeps its transcript in memory until you close it or the
app quits. Choosing it in the recent list shows that transcript as it ended, with **Reopen**.
Once it is no longer in memory, as after the app restarts, its row in **Agent sessions** says
**Reopen** and choosing it reopens it at once; from Home or the top bar, its page offers
**Reopen**. Reopening starts the agent's program again and asks the agent to open that session,
when the agent can: it shows the history it kept, with your earlier prompts as the agent kept
them and the "About:" chip where you attached a channel or a message. When the agent kept only
the channel's ids, RIM names the channel in the chip if you can see it, and otherwise says
"About: a RIM channel" or "About: a message in a RIM channel". An agent that can't says
"<agent> can't reopen past sessions. Start a new one." An agent keeps a session only once
something was sent in it, so a session you never wrote in is not offered to reopen. When the agent
has no record of a session, reopening says so and the session is no longer offered to reopen.
**Remove** only takes a session off the list.

## Ask agent about a message or channel

In the desktop app, a channel's header has an **Ask an agent** button and its menu has **Ask agent
about #channel**, which do the same; a message's menu has **Ask agent…**. The commands **Ask Agent
About Conversation…** and **Ask Agent About Message…** do the same for the open channel and the
selected message; the web app says "Starting agents needs the desktop app". Direct messages, groups
and encrypted conversations can't be given to agents yet, so their menus don't offer it, and the
commands say "Agents can't be given direct messages or groups yet." or "Agents can't read encrypted
conversations yet."

1. **Choose a session.** RIM lists the sessions that are ready or working, with the agent, the
   title and the folder, and **New session…**, which opens **Start an agent session** and goes on
   once the new session is ready. A session without RIM's tools says "<agent> can't read RIM in
   this session", with the reason; you can still pick it, since the agent may have other ways.
2. **Let it read the channel.** When nothing you let that agent read covers the channel, RIM asks
   "<agent> can't read #channel yet. Let it read #channel?". **Let it read #channel** adds that
   one channel to what the agent can read, as ticking it in **Choose what it reads** does, and
   nothing else. **Not now** adds nothing, and the agent will be refused the channel.
3. **Write your question.** The session opens with "About: #channel" or "About: a message in
   #channel" above the box; × takes it off. Nothing is sent until you press Enter.

The prompt holds your words and a link to the channel or the message, never its messages: the
agent reads them through RIM's tools, under what you let it read, and the record shows what it
was given.

**When the agent is refused a channel.** If an agent in a session asks RIM's tools for a channel
you haven't let it read, the session shows "<agent> asked to read #channel, which it can't read."
with **Let it read #channel**, which asks as above, and **Dismiss**. Each channel is offered once
per session. Only that button grants: no command, and nothing the agent sends, can.

### The reference an agent is given

For tool authors: the prompt carries an ACP `resource_link` block whose `uri` is

```
rim://workspace/<workspaceId>/conversation/<conversationId>
rim://workspace/<workspaceId>/conversation/<conversationId>/message/<messageId>
```

with each id percent-encoded, and whose `name` is "#channel in <workspace>" or "Message in
#channel". A text block after it repeats the ids: "About this RIM conversation: workspace <id>,
conversation <id>, message <id>. Use RIM's tools to read it." The ids are the ones RIM's tools
take: `workspaceId` and `channelId` for `rim_read_messages`, and the message's `id` in what it
returns. RIM doesn't resolve `rim://` links itself; an agent reads them with its RIM tools.

## Cloud agents

A cloud agent works on your repositories in its provider's cloud, with your account there, and
can open a pull request: GitHub Copilot's cloud agent, or a Claude Code routine you made at
claude.ai. It never reaches RIM. You hand it one task, with the messages you choose, and the work
happens on GitHub or claude.ai. The desktop app only; the web app says "Cloud agents need the
desktop app."

**Set it up once,** in Settings > Agents > **Cloud agents**. The tokens stay in this computer's
vault, the webview never holds them, and they never reach a RIM server.

- **GitHub Copilot.** **Connect…** asks for a fine-grained personal access token with the
  repository permission **Agent tasks: Read and write**, for the repositories you want to use.
  RIM checks it with GitHub and shows "Connected as <login>". You need a Copilot plan that
  includes the cloud agent. **Check** asks GitHub again; **Remove** forgets the token, and tasks
  already started keep running.
- **Claude Code.** Make the routine at claude.ai/code/routines first, with its prompt and
  repositories, then add an API trigger to it. **Add a routine…** takes a name, a note of its
  repositories (only for you), the trigger URL and its token. RIM can start a routine but can't
  see its progress. Starting one uses your Claude plan, up to 30 starts an hour per routine.

**Send a task.** A message's menu has **Send to a cloud agent…**, a channel's menu **Send #channel
to a cloud agent…**, and the commands **Send Message to a Cloud Agent…**, **Send Channel to a
Cloud Agent…** and **New cloud agent task…** do the same. Direct messages, groups and encrypted
conversations can't be sent, as with **Ask agent**.

1. **Choose the agent and where.** For Copilot, the repository (`owner/repo`) and a branch, or
   the default branch, and whether it opens a pull request. For Claude Code, the routine. RIM
   remembers the choice for the channel on this computer.
2. **Say what it should do,** and check the messages that go with it: from a message, that one
   and the four before it; from a channel, the last ten. Remove any with ×, or add earlier ones,
   up to 50.
3. **Review.** RIM shows the whole text exactly as it is sent, with hidden characters made
   visible, and says that it goes to GitHub or Anthropic, naming the others whose messages are in
   it. Send stays disabled for a second. Nothing leaves RIM before you send it.

**Post a link in #channel when it starts** (off by default) sends an ordinary message from you,
"Sent to <agent>: <first line>" with the link. The pull request comes back through the channel's
GitHub webhook, if it has one.

**Follow it** on **Agent sessions > Cloud**: the tasks you sent, from this computer only, newest
first, each with **Open on GitHub** or **Open on claude.ai** and **Remove**. While the app runs,
RIM asks GitHub about each active Copilot task every 30 seconds and tells you when it waits for
you, opens a pull request, finishes or fails. A Claude Code routine shows **Started**: its
progress is on claude.ai. RIM keeps no copy of the text you sent.

## Choose what it can read

A new agent can read nothing. In **Settings > Agents**, pick the agent, then **Choose what it
reads**:

- tick channels of a workspace one by one, or
- tick **All channels you can see** in a workspace. That includes private channels you're in, and
  channels you join later.

The agent reads these without asking you each time. You can change the choice whenever you like,
and the change applies to its next request.

**What stays closed, always:**

- Direct messages and groups.
- Encrypted conversations.
- Channels and workspaces you haven't chosen.

There is no setting that opens direct messages, groups or encrypted conversations to an agent.

**Workspaces on other servers** can't be chosen yet. Only workspaces on your own server are
offered.

**Where it reads from.** The messages stored on this computer. A channel that isn't stored yet is
refused with a note to try again shortly, and RIM starts storing it. An agent can never read more than
you can: a channel you leave or lose access to closes for it too, within about 30 seconds.

**Text people wrote is marked as untrusted** when RIM hands it to the agent. That makes it harder
for a message to steer the agent. It can't make it impossible.

## When it wants to post

An agent can ask to post a message in a channel you let it read, and nowhere else. Unless you let it
[post there without asking](#posting-without-asking), RIM then comes to the front with an approval
card:

- the agent's name, "wants to: send a message", and an **Agent outside RIM** label;
- a warning that the request came from a program outside RIM, which may have read text meant to
  steer it;
- the workspace and the channel;
- the whole message, with how many lines and characters it has. Invisible characters and
  characters that change text direction are shown by name, so nothing is hidden.

Read the text before you send it. The agent may have read something meant to steer it.

- **Send** posts it. The button waits one second before it works, so a key press meant for
  something else can't send it.
- **Cancel**, the close button or Escape throw it away. It never leaves your computer.
- If you don't answer within 60 seconds, the card closes and nothing is sent.

After you throw a message away, or let it expire, the same agent can't ask again for 10 seconds.

The message goes out under your name. On a server that supports it, the message shows a small ✦ mark
next to its time, and hovering or focusing the mark says whose agent sent it, such as "Sent by Ada's
agent." The mark is the same whether or not you were asked, and stays when the message is edited. It
is what the app shows, so a modified app could leave it out. The workspace's audit log records that
an agent started it, and the workspace's Owner and Moderators can read that log.

On a server whose operator switched off AI commands, posting is refused before you're asked.

### Posting without asking

You can let an agent post without confirming each message. It is off until you turn it on, and only
you can: no command, macro, plugin or agent changes it.

- For an agent of its own, right-click it in **Settings > Agents**, or open its **⋯** menu, and
  choose **Choose where it posts…**. The same button is in its detail, under **Posts without
  asking**. When it can't read anything yet, RIM asks you to choose that first.
- For the agents of a project, use **Posting without asking** in the project's settings
  ([Projects](projects.md#posting-without-asking)).

There are three ways:

- **Ask me before every message**, as it starts.
- **Post without asking in the channels I choose.** Only channels the agent can read are listed.
  Letting it read another channel later doesn't let it post there.
- **Post without asking in every channel it can read.** That includes private channels, and channels
  added later.

**You won't see these messages before your team does.** They carry your name. Anything the agent
reads, including private channels and text meant to trick it, can end up in a channel you allow. RIM
says so and asks once more before it saves a choice that lets the agent post in more places. A
choice that lets it post in fewer is saved at once.

RIM still asks you:

- when the message contains `@channel` or `@here`;
- for each message once the agent has posted 10 without asking in the last 10 minutes;
- for every message of an agent team's worker.

Everything else stays as it is. The agent posts only where it can read, never in direct messages,
groups or encrypted conversations, and its RIM commands still wait for you.

**You're told of each one.** In the session that sent it, a line says "Posted in #dev without
asking", with **Open message** and **Ask me again in #dev**, which turns it off for that channel at
once. When the agent posts for every channel, the button is **Ask me again** and turns it off
everywhere. When no session in RIM sent it, or RIM can't tell which one did, a notice says the same
with the same two buttons. A running session's page also says where its agent posts without asking.

A change applies to the agent's next message. A channel the agent can no longer read leaves the
choice, and doesn't come back to it when you let the agent read it again. The choice stays on this
device, sealed with your account.

## RIM commands

An agent can ask to run RIM's own commands, such as pinning a message or setting a channel's
topic, but only the ones you tick. Pick the agent, then **Choose its commands**: the **RIM
commands** section lists, by category, the commands RIM offers agents in the workspaces it can
read. Nothing is ticked at first, and what you approved for the assistant doesn't count here.

RIM offers a command only when the server lets agents call it, the server runs it, and it changes
something. Commands that only move around the app or read are left out: the agent reads through its
read tools. Sending a message has its own request, above. Commands that connect, answer or manage
agents are never offered. Your own macros with **The assistant and agents can run this** ticked are offered
too, under Macro, in the workspaces of your home server, each run as one command
([Macros](commands-and-automation.md#macros)).

- **Every call asks you first**, with an approval card like the one for posting: the agent's
  name, the command, the workspace, the channel when it names one, and every argument in full.
  Nothing is hidden, since the agent chose the values: one that looks like a secret, such as a
  token, shows in full with the note "Looks like a secret". For a macro the card also lists its
  steps, each with the arguments fixed for it. A command the server marks as restricted also asks
  you to type its word.
- **A command marked "Only proposed"** is dangerous. It never runs from an agent: the agent can only
  suggest it, and you run it yourself.
- **It acts only where you let the agent read.** The agent names the workspace and every
  conversation and message itself; RIM never uses what you have open. A workspace it can't read, a
  channel outside its grant, a direct message, a group or an encrypted conversation is refused
  before you're asked. RIM checks the approval and the grant again after you confirm.

Discards, expiries and the 10 seconds after them work as they do for posting. On a server whose
operator switched off AI commands, RIM commands are refused before you're asked.

## Plugin commands

An agent can also run commands of your plugins, but only the ones you tick. Pick the agent, then
**Choose its commands**. Nothing is ticked at first, and what you approved for the assistant
doesn't count here.

- **A command its plugin marks as read-only** runs without asking. That mark is the plugin's own
  claim, and RIM can't check it.
- **Any other command** you ticked shows an approval card first, like the one for posting, with
  every argument in full, including any that looks like a secret, which carries a note saying so.
- **A dangerous command** never runs from an agent. The agent can only suggest it, and you run it
  yourself.

A plugin can read whatever its own permissions allow. A plugin allowed to read conversations can
read every one you can and hand it to the agent, whatever channels you chose above. Encrypted
conversations take a separate permission. The screen warns you when a plugin has either. When a
plugin changes, its ticks stop working until you choose again.

## See what it was given

Each agent's detail, which opens under its row in **Settings > Agents** when you choose its name,
lists the channels it read, how many messages, and when. Two buttons, also in the row's **⋯** menu,
show more:

- **What it was given**: every request, with the time, the tool, the channel, the message ids,
  what it asked to post or run, RIM's or a plugin's command, and how that ended, and what RIM
  refused. A message you weren't asked about says **Posted without asking**. It never holds message
  text, search text, or a command's arguments or results.
- **Its runs**: the same record, grouped. A run is that agent's requests with no more than 15
  minutes between them. It's a grouping by time: RIM can't see where the agent's task starts or
  ends, or what it does between requests.

The commands **What agents were given** and **Open agent runs** show the same for every agent,
including ones you disconnected. Home can show the newest runs too, in the **Your agents' runs**
box ([Home](home.md)).

A project's **Brief me** reads the project's new messages as the project's identity, through the
same checked reads, so each page it read is in the record as that identity's `rim_read_messages`
before the brief's prompt is sent, with every message id on the page, also those older than the
messages it handed over ([Projects](projects.md)).

The record stays on this computer for 30 days. **Clear the whole record** empties it for every
agent and leaves one line saying you did.

A channel's header says "your agent can read this" when one of your agents may read that channel.

## Disconnect it

In **Settings > Agents**, open the agent's **⋯** menu and choose **Disconnect**, or **Remove** for
an agent RIM starts, which also removes its program. RIM asks first. From then on it can't reach
RIM.

**Agents in projects.** An agent program has a separate identity in each project it ran in
(`docs/projects.md`, "What agents can read in a project"). These are not rows of their own: the
program's row says **Also reads for projects:**, with each project's name, which opens its settings,
and **Disconnect**. Disconnecting one ends only that identity, at once and with a toast that says
so, and the program's next session in the project makes a new one. Leads and workers of agent teams
have identities of their own, which end with their sessions and aren't listed here. An identity
whose project is gone is disconnected when RIM loads your account's data.

Disconnecting can't take anything back. What the agent already read stays with it.

Removing RIM from Claude Code, or the setup from any other tool, doesn't end its access, and neither does connecting it again: the
older entry keeps working. **Disconnect** in RIM is what ends it.

## On a computer other people sign in to

The port, 47821, is the same for everyone, and every account on the computer can reach it.
Nothing proves to an agent that RIM is the program answering there: an agent sends its token to
whatever holds the port. If another account's program takes the port first, RIM's tab says the
port is in use, and an agent you set up with a token (the setups above, or Claude Code's plugin)
would send its token to that program and take its answers as RIM's. That program could later use
the token against RIM. On such a computer:

- When the tab says the port is in use, don't start agents set up for RIM. Find out what holds
  the port before you do.
- If an agent may have run while the port was in use, disconnect it in RIM and connect it again,
  so its old token stops working.
- Agents RIM starts itself ([Agents RIM starts](#agents-rim-starts)) get their token only while
  RIM is listening, so they never send it elsewhere.

On a computer only you use, this doesn't apply: a program running as you can already do what you
can.

## What RIM can't promise

- **Where the content goes after RIM hands it over.** What an agent reads goes to its model. A
  model on your computer keeps it there, and a cloud provider receives it. RIM can't see or limit
  that step.
- **Protection from harmful programs.** Connecting stops an ordinary program reaching RIM by
  accident. It isn't a wall against malware: another program running as you can do what you can.
  Connect only programs you trust.
- **That a modified app follows these rules.** The desktop app enforces them. Your server doesn't
  know about agents, their channels or their record.

The rules RIM follows are written down in rim-server's
[agent data flow contract](../../rim-server/docs/specs/agent-data-flow-v1.md). The
[agents section of The assistant](ai-agent.md#agents-that-connect-to-rim) has every detail of the
screens.

## Next

- [The assistant](ai-agent.md): the assistant built into the desktop app.
- [Plugins](plugins.md): installing and trusting plugins.
- [Post alerts from other services](webhooks.md): webhooks, for services that post on their own.
