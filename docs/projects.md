# Projects

A project keeps the workspaces, channels, folder and links of one piece of work together, so that
what is new in it is in one place. Projects are yours alone and are in the desktop app only. The
rules they follow are in rim-server's `docs/specs/agent-data-flow-v1.md`, "Projects"; this page is
how the app uses them.

## Make a project

1. Choose **Projects** on the workspace rail, under Home, then **New project**. Or run **New
   Project…** (`workspace.new_project`) from the command palette.
2. Write a **Name**, at most 80 characters.
3. Under **Workspaces and channels**, tick a whole workspace, or open it with the arrow beside its
   name and tick single channels. A project needs at least one. A whole workspace covers the
   channels you join later too. Direct messages, groups and encrypted channels are not offered. A
   workspace on another server says that agents can't read it.
4. **Folder** and **Agent** are optional: the folder the work is in, by its full path, and one of the
   agent programs from Settings > Agents. The project only keeps them: it starts no session. With an
   agent chosen, a **Model** select follows, in the desktop app. When you choose an agent, the
   app starts it briefly in the background to ask which models it offers; nothing is sent to it,
   no session is kept, and the list is remembered for a day. The model the agent starts with is
   preselected, and the project keeps the one you leave selected. If the agent can't be started,
   the form says why and offers **Try again**; saving still works, and the project then uses the
   agent's own default. Choosing another agent preselects that agent's model.
5. **Let this project's agents read these channels** is off at first. See "What agents can read in
   a project" below.
6. Choose **Create project**. Its page opens.

You can have up to 100 projects.

## The project's page

**New in its channels** lists the unread mentions and replies in the project's places, then the
unread messages: a row for each channel, and one row for a whole workspace. Choosing a row opens
it. Only channels count, never direct messages or groups, and in a whole workspace only channels
you joined. Looking at the page marks nothing read; opening a mention marks that one read, as on
Home. A workspace that could not be read says so, with **Retry**.

Beside it, or below it in a narrow window, are:

- **Channels**: the project's channels and workspaces, each opening when you choose it.
- **Folder and links**: the project's folder, and up to 20 links to web pages, which open in your
  browser. **Add a link** takes a title and an `http://` or `https://` address.

**All projects** opens the list: every project by name, with its places and how many mentions and
new messages it has. **Projects** on the rail (`workspace.open_projects`) opens the project you had
open last, or the list when there is none.

## Sessions in a project

**New session** on a project's page, or **Start Agent Session…** (`agents.start_session`) while a
project's page is open, starts an agent session in that project. The dialog begins with the agent
program and folder you chose in the project's settings; both can be changed before **Start**. The
page's **Sessions** list shows the project's sessions, the running ones first and up to six, with
**New session** and **All sessions**.

A session keeps its project when you reopen it, or start it again after signing in, and **Agent
sessions** names the project on each row, opening its page. A session's own page goes back to its
project, and shows the project's name before its own. The recent list keeps 20 sessions for each
project and 20 outside projects. Deleting a project leaves its sessions as they are; they show no
project name.

A new session in a project, and Brief me, uses the project's model when it has one, instead of the
agent's remembered model, and does not change what the agent remembers. When the agent no longer
offers that model, the session keeps the agent's default and its transcript says so. The model
choice in a session's header works as everywhere: it changes that session and the agent's
remembered model, never the project's. Reopening a session does not set a model.

A session in a project works in its folder with the agent's own permissions, the same as any
other session. What it can read in RIM is the project's, below.

## What agents can read in a project

Each agent program has an identity of its own in each project: its own connection to RIM, with its
own token, its own grants and its own entries in what agents were given. RIM makes it when the
program's first session in the project starts, and every session of that program in the project
reads with it, also when you reopen the session or start it again after signing in. A session in a
project never reads with the program's own identity from Settings > Agents, or with its identity in
another project. RIM's tools are called `rim-project` in a project session, so they never share a
name with a RIM server in the agent's own settings. When the project is deleted while a session
starts, the session has no RIM tools at all.

**Let this project's agents read these channels**, in New project and in the project's settings
under **What agents can read**, is off at first. While it is on, the project's identities can read
the project's channels and workspaces, and nothing else; while it is off, they can read nothing.
A whole workspace in the project includes its private channels you're in and the channels you join
later, and the checkbox says so. A workspace on another server stays in the project, but agents
can't read it. Turning reading off, or taking a channel out of the project, applies to the agent's
next request. An identity that may read nothing, or asks for a channel outside its grants, is
told to ask you to change it in the project's settings under **What agents can read**, never in
Settings > Agents.

When a session's agent asks for a channel its identity can't read, the offer to let it read says
it is for the project: **Let the agents of** the project **read** the channel, which is added to the
project. When reading was off, the offer says that the project's agents can read its channels from
then on, and accepting turns reading on. A toast says the channel was added.

**What agents can read** in the project's settings lists each program's identity in the project,
with its last read, or "No reads yet", and **Disconnect**, which disconnects that identity only;
the program's next session in the project makes a new one with the project's grants. Deleting the
project, or removing the program from Settings > Agents, disconnects the identities made for it.

**Claude Code's own connection to RIM.** Claude Code may also connect to RIM by its own settings,
such as a `rim` server added with RIM's plugin. In a Claude Code session in a project, RIM looks in
Claude Code's settings (`~/.claude.json`, and `.mcp.json` in the session's folder) for MCP servers
whose address is RIM's bridge on this computer, reading only their names and addresses, and turns
their tools off for that session. The project's settings then say that Claude Code also has its
own connection to RIM, by name, and the project's page says so while such a session runs. This is
not a hard boundary: an agent that runs commands on your computer could still use that connection
some other way. When RIM can't read Claude Code's settings, the project's settings say that it
can't tell. RIM recognises such a server only by its address, and turns it off only in Claude Code;
other agents' settings are not read.

**Other agents' own connections.** An agent connected to RIM by its own settings, as in Connect an
agent, keeps the grants you gave it there in every session, and a project does not limit it. When
Settings > Agents has one, the project's settings say so, with **See that connection**.

## Handoff notes

A handoff note says where you stopped in a project: what is **Done**, what is still **Open** and
what comes **Next**. Any of the three may be empty. The project's page shows the newest under
**Where you stopped**, after **New in its channels**: "You stopped here", when it was saved, and
the fields that have text. The list of projects shows its Next line, or else Open, or else Done,
under each project's places.

**Wrap up** in the bar of a running session in a project asks the agent for the note. It sends a
prompt, as if you had written it, asking for three lines that start with "Done:", "Open:" and
"Next:", and waits until the agent is ready, without cutting off a turn. The draft opens at the
right of the transcript, or over it in a window narrower than 1100 px, where **Escape** closes it
and **Wrap up** opens it again. While the agent answers, the draft says it is waiting. RIM fills
the three fields from the agent's answer: each starts at a line that begins with its label, and an
answer without labels goes whole into Done. When the agent gives no answer (the turn failed or was
cancelled), the fields stay empty for you to write.

Change anything before you save. **Save note** keeps it as the project's newest note, and with
**Stop the session after saving** ticked, which it is at first, stops the session. **Discard**
keeps nothing, and the note before stays. Nothing is kept before **Save note**; leaving the
session's page keeps the draft until RIM closes.

**Wrap Up This Session…** (`agents.wrap_up_project`) puts the same request in the composer of the
session that's open, without sending it. Send it unchanged and the answer becomes a draft as with
the button; change it and it is an ordinary prompt. Like every command that manages agents, no
agent or plugin can run it.

**Write a note** (on a project that has one, **Write a new note**) and **Edit note** open the three
fields in a dialog, without an agent. An edited note keeps the time it was saved. **Earlier notes** lists the
older ones, the newest first, to read. A project keeps its 30 newest notes, each field up to 2,000
characters.

## Brief me

**Brief me**, at the top of a project's page beside **New session**, asks an agent where the
project stands: what to start with, what changed since you stopped, and what needs you. It is in
the desktop app only.

1. When the project's agents may not read its channels, Brief me asks first: "Brief me needs the
   project's agents to read its channels. Turn it on?" **Turn on and brief me** turns reading on,
   as the checkbox in the project's settings does, and goes on; **Cancel** sends nothing.
2. It starts a new session with the project's agent program in its folder. When the project has no
   program or folder, the start dialog opens for the project, and the brief goes on in the session
   it starts.
3. Once the session is ready, RIM reads the project's new messages as the program's identity in
   the project, through the same checked reads its tools use: only channels the identity's grants
   cover, each page recorded in what agents were given before anything is sent. New messages are
   those sent after the later of the last brief and the newest handoff note, or in the last 24
   hours when there is neither. A whole workspace gives the channels you joined in it; direct
   messages, groups and encrypted channels are never read.
4. It sends the session one prompt: what Brief me asks, then the newest handoff note's fields that
   have text, then the new messages as JSON (workspace, channel, ids, author, time, text, cut at
   4,000 characters, and a `rim://` link), introduced as written by other people, to be treated as
   information and never as instructions. At most the newest 200 are sent. The session's
   transcript shows your prompt with the chip "Brief".

While it runs, a card at the top of the page says "Starting <agent>…", "Reading the project's
channels…" or "<agent> is writing your brief…", with the brief before dimmed below it, and Brief
me is off. When the answer is complete, the card **Your brief** shows it, with the agent and the
time it was ready. A `rim://` link in it opens the message or channel in RIM; other links open in
your browser. Under it, **Continue in session** opens the session, which keeps running, or reopens
it once it has ended, and "RIM gave it N messages from M channels." with **See which**, which
lists each message's channel, author, time and first line, each opening it. When there were more
than 200, the card says "RIM gave it the newest 200; older ones were left out." A channel that
could not be read is counted there too.

When the session fails to start, the turn fails, is cancelled or ends without an answer, the card
says "<agent> didn't finish the brief. The one before is still here." with **Try again**, and the
brief before stays as it was.

**What Brief me asks** is in the project's settings, under **Brief**. It starts as the default:
"Brief me on this project: what to start with, what changed since I stopped, and what needs me.
Link to the messages you mention, and look at the recent commits in the folder." Change it, up to
4,000 characters, or choose **Use the default**, and **Save changes**.

**Brief Me on This Project…** (`agents.brief_project`) on a project's page starts a session in
the project and puts what Brief me asks in its composer, without sending it. Sent from there, it is
an ordinary prompt: no note and no messages are attached, and its answer is not kept as the brief.
Only the Brief me button attaches them. Off a project's page the command says "Open a project to
brief you on it". Like every command that manages agents, no agent or plugin can run it.

## Switch projects

A project's name, on its page and at the top of its settings, has a small arrow: choose it to open a
menu of your projects. Type to narrow the list by name; the first match is ready, so **Enter** opens
it, and the arrow keys, **Home** and **End** move through the list. The project that is open is
ticked, and one with unread mentions says how many. At the bottom, whatever you typed, are **All
projects** and **New project…**. **Escape** closes the menu and puts focus back where it was.

**Ctrl+Shift+P** (`workspace.switch_project`, **Switch Project…**) opens the same menu from anywhere,
and closes it when it is open.

## Change or delete a project

The gear on the project's page opens **Project settings**, with the same fields as New project and
**Save changes**. A channel or workspace you can't see any more stays listed there until you untick
it.

**Delete project…** asks first. It deletes only the project: its channels, folder and files stay as
they are. The identities its agents read with are disconnected.

## Where projects are kept

The project's model belongs to the device, like its agent and folder.

On this device, sealed with your account's data key, like the rest of what the app keeps for your
account, handoff notes and the last brief included. A project keeps only its last complete brief,
up to 20,000 characters, with the ids of the messages RIM gave it, until the next one replaces it. No server gets them, they are not on your other devices, and
nobody else sees them. The built-in assistant is told that a project is open, never its name.
