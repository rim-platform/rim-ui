# Home

Home is made of boxes, each half or full width, in an order you choose. Your layout is saved to
your account on your own server, so every device shows the same Home. The rules the server
follows are in rim-server's `docs/home-layout.md`; this page is how the app uses them.

## Make Home your own

1. Open **Home**, the house at the top of the workspace rail.
2. Choose **Edit Home**.
3. **Add a box**, such as a channel you watch, your direct messages, or buttons for the commands
   you run most. A Channel, Project or Quick actions box asks for its settings first.
4. Drag a box by its header to put it in order, or use its **⋯** menu: **Move up** and **Move
   down**. **Make full** and **Make half** set how wide each one is.
5. Choose **Done**. Your other devices show the same Home.

**Remove** takes a box off, and **Reset to default** goes back to the start. Looking at Home marks
nothing read.

## The boxes

| Box | Shows | Runs |
|---|---|---|
| Getting started | Up to three first steps that tick themselves off, an agent panel, **More to try** and **I'm done with this** | everywhere |
| Waiting for you | Message requests and join requests to decide on | everywhere |
| Mentions and replies | Unread mentions and replies across your workspaces | everywhere |
| Unread | Unread messages per workspace, and See all unread | everywhere |
| Your agents' runs | The newest runs of the agents connected on this device | the desktop app |
| Agent sessions | The agents RIM started on this device, running ones first, with New session and All sessions | the desktop app |
| Direct messages | Your latest direct messages and groups, 3, 5 or 10, with their unread counts | everywhere |
| Channel | The latest 3, 5 or 10 messages of one channel you pick | everywhere |
| Project | One project: its brief or note, and what is new | everywhere; New session in the desktop app |
| Quick actions | 1 to 6 buttons, each running a command you chose | where the command runs |

### Getting started

Getting started is the first box of a new Home, full width. It shows "1 of 3 done" and these steps,
each ticked off by the app when it sees the thing happen:

| Step | Ticks when | Button |
|---|---|---|
| Your workspace | You are in a workspace: one you created or joined (a direct space does not count) | **Create a workspace**, hidden where the workspace limit is reached, which the hint says instead |
| Invite your team | Only for a workspace you own. An invite was sent, the join link is on, or a second member is in. | **Invite people**, which opens that workspace's invite dialog |
| Say hello | You posted a message from this device, a message of yours is loaded, or you have saved a Home layout | **Open #channel**, the first channel of the workspace in view that is not archived; no button where there is none |

The first step reads "You created <name>" or "You're in <name>" once done. A person who owns no
workspace sees two steps, so "of 3" is "of 2".

In the desktop app an **Optional** panel sits under the steps and is not counted. It offers **Add an
agent**, which starts connecting an agent, until a connected agent has been seen; then it says "Your
agent is connected". While an agent you added hasn't connected yet, it offers **Finish setup** for
it instead of **Add an agent**. Once the steps are done the panel is titled **Next**: it still
offers **Add an agent**, or **Start a session** when one RIM can start is connected; with only an
agent you run yourself, it says to ask that agent where you use it. The web app shows the panel only
then, with **Get the desktop app**, because agents connect in the desktop app.

**More to try** is folded away. Its rows, each running a command:

| Row | Runs |
|---|---|
| Search and run anything | Opens the search box, which finds messages and channels and runs commands; the hint shows its keystroke, except at phone width |
| Catch up on Unreads | Opens Unreads |
| Keep a piece of work together | Opens Projects; only where the app offers Projects |
| Add a tool beside the conversation | Opens plugin discovery, with the workspace's recommendations and panels you can use |
| Bring alerts into a channel | Opens Settings > Bots & webhooks; shown to an Owner or Moderator |
| Ask the assistant | Opens Settings > Assistant; the desktop app |
| Make Home yours | Runs Edit Home |

On the device where you created your account, and in a desktop app you linked to it, the box stays
after the last step, until **I'm done with this** takes it off and saves the layout, as **Remove**
does; Edit Home brings it back. On your other devices, and on a server that keeps no Home layouts,
it leaves Home once every counted step is done. A layout you saved before this box existed is left
as it is. A newly linked desktop app opens on Home the first time.

The **Invite your team** card at the top of an empty channel, shown to the workspace's owners, hides
itself by the same signal: once someone is invited it is gone. **Hide** on the card keeps it away
for that workspace on this device.

**Add a box** doesn't list a box the device can't run: the web app leaves out Your agents' runs
and Agent sessions. A saved layout that already holds one still shows it, with its reason.

Channel, Project and Quick actions can be on Home more than once, each with its own settings; the other
boxes once.

### Channel

A channel box is named after its channel and workspace, such as "#deploys in Platform". It reads
the channel through the same query and cache as the channel's timeline and shows its messages the
way the timeline does, condensed: a flagged message stays covered, and an encrypted message shows
where the timeline would show it. Where this browser holds no text of encrypted messages, the box
says how to link it, as the timeline does. Its messages arrive as they are sent while the
channel's workspace is the open one, and are read again every minute for any other workspace. A
workspace on another server is read from that server, as everywhere else in the app.

Showing a channel box marks nothing read. A click on a message opens it in its channel.

A channel you can no longer see, or one deleted or archived, says so in its box, with Remove,
which takes the box off Home on every device.

### Direct messages

The latest conversations of the direct messages list, from what that list already loads, each
with its unread count. A row opens its conversation; nothing is marked read.

### Project

A project box is named after its project and shows, in one line, the brief the project's agent
gave today, as plain text, or else the headline of the newest handoff note (Next, else Open, else
Done), or "No brief or note yet." Under it come what is new in the project's channels, such as "2
mentions, 22 new messages", or "Nothing new", and the buttons: **Read brief** when the project
keeps a brief, otherwise **Open project**, which open the project's page, and **New session** in
the desktop app, which starts one in the project. A chip in the header says what needs you:
**Needs you** when a session of the project waits for an answer, **Working** while a session
runs a turn or a brief is being made, and **Brief ready** for a brief you have not yet seen on
the project's page. A full-width box shows the brief's start and the note, with the fields that
have text, side by side.

Showing a project box marks nothing read and reads no messages for an agent. A project is kept on
one device, so the layout holds only which project a box shows, never its name, channels or text.
On a device without the project the box is one line, "This project isn't on this device.", with
**Don't show on this device**, which hides it there only, and **Remove**, which takes it off Home
on every device. Deleting a project takes its boxes off Home. A project can be on Home more than
once, and the box asks which project when you add it, or offers **New project…** when this device
has none.

### Quick actions

Each button runs its command as a click in the command palette does: a command that asks for
confirmation still asks, and its outcome shows as it would from the palette. The commands offered
are those a key can be bound to, with optional arguments as for a personal keybind: a server
command's in the same fields as Settings > Keyboard & shortcuts, with a required one left empty
asked for when the button is pressed, and a plugin command's, or saved arguments the fields cannot
show, as a JSON object of at most 4096 bytes. Saved arguments are used as given, as a keybind's are.
Edit Home is never one of them. A command not offered on this device, such as one of a plugin that
isn't installed here or one that needs the desktop app, is a disabled button with the reason beneath
it.

Until you change it, Home shows the default layout, in this order: Getting started (full width),
then Waiting for you, Mentions and replies and Unread, then Your agents' runs where agents are
connected and Agent sessions in the desktop app (each half width). The default comes from the app
and is not saved: opening Home saves nothing, and your first Done is what saves a layout to your
account.

The workspace filter above the boxes still limits every box to one workspace while Home is open.

## Editing Home

Edit Home, on Home or in the command palette, turns each box into one you can change:

- **Drag it** by its header, with a mouse or a finger, to another place; the other boxes shift to
  show where it will land. From the keyboard, its handle, **Reorder** and the box's name, picks
  it up with Space or Enter; the arrow keys move it, Space drops it and Escape cancels the drag,
  not the edit. Each step is announced, such as "Picked up Mentions and replies, position 2 of 5",
  "Moved to position 3 of 5" and "Dropped at position 3 of 5", and focus stays on the handle.
- **⋯** opens the box's menu, the way to reorder without dragging: **Move up**, **Move down**,
  **Settings** on a box that has them, and **Remove**. Focus comes back to ⋯, and the new place
  is announced.
- **Make full** and **Make half** say what pressing them does: a half box offers Make full, a
  full one Make half.
- **Settings** open in a dialog: Save keeps them, Cancel or Escape leaves them. The number of
  messages or conversations is 3, 5 or 10.
- **Remove**, also its own ✕ on each box, takes it off Home. A box this device can't run asks
  first, since it is removed from every device.
- **Add a box** lists the boxes that can be added: a panel beside the boxes, or a sheet in a
  narrow window. Adding a Channel, Project or Quick actions box opens its settings first, and Cancel
  there adds nothing.
- **Done** saves, **Cancel** drops the changes, and **Escape** is Cancel, asking first when
  something changed. **Reset to default** asks first, then deletes your saved layout, so every
  device goes back to the default.

Edit Home is a command of this app only. It is not offered to keybinds, and nothing that runs
commands, such as a macro, a pipeline or an agent, can change your Home.

Home grows with the window up to 1536 pixels wide, then stays centred. Under 760 pixels of room
the boxes stand in one column; from there in two, with a full box across both.

## What each device keeps

Each device keeps, for each account, sealed with the account's other values:

- a copy of the layout the server last answered;
- an edit not sent yet, with the time you pressed Done;
- the boxes you chose not to show on that device.

Nothing a box shows is kept: what Home last loaded stays in memory as before, and the web app
gets no offline mode from Home. A browser whose storage was cleared shows the default layout
until the server answers.

## Two devices

The edit made last wins. Each save carries the time you pressed Done, and the server keeps the
later one. When your save loses, or Home fetches a layout newer than this device's copy, Home
shows that layout with "Your layout changed on another device, so Home now shows that one." until
you press OK.

An edit made while your server can't be reached waits on the device and is sent when the server
answers again. An edit the server refuses is dropped, and the app says it wasn't saved.

## When something can't run here

- **A box this device can't run**, today only Your agents' runs in the web app, is one line in
  its place saying why. "Don't show on this device" hides it here alone; it stays in your layout
  for every other device. Edit Home lists the boxes hidden here under "Not shown on this device",
  with Show here.
- **Settings this app can't read**, such as a count of 7, make the box one line, "This box's
  settings need fixing", with Fix settings, which opens them.
- **A box from a newer version of RIM** is one line in its place, "This box needs a newer version
  of RIM", and is saved back unchanged, its settings included.
- **Your server can't be reached:** Home shows this device's copy of the layout and what it last
  loaded, says so above the boxes, and marks the boxes whose content comes from the servers "not
  up to date". This follows the app's own connection state; Home checks nothing of its own.
- **A server without Home layouts** (one that does not list `home_layout` in its capabilities):
  Home shows the default layout, asks nothing about layouts, and offers no Edit Home.

## Encrypted conversations and other servers

The layout holds box kinds, ids and settings: a channel box's workspace and channel ids and a
quick action's command and arguments, never messages. A workspace on another server keeps updating
its boxes while your own server is away, since its content comes from its own host; the layout
itself lives on your own server only.
