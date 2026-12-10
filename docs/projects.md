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
   agent programs from Settings > Agents. The project only keeps them: it starts no agent and gives
   none access to its channels.
5. Choose **Create project**. Its page opens.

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

A session in a project reads with the agent's own permissions, the same as any other session.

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
they are.

## Where projects are kept

On this device, sealed with your account's data key, like the rest of what the app keeps for your
account, handoff notes included. No server gets them, they are not on your other devices, and
nobody else sees them. The built-in assistant is told that a project is open, never its name.
