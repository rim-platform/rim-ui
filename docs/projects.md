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
account. No server gets them, they are not on your other devices, and nobody else sees them. The
built-in assistant is told that a project is open, never its name.
