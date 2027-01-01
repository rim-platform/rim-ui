# Projects

A project keeps the workspaces, channels, folder and links of one piece of work together, so that
what is new in it is in one place. Projects are yours alone, and your devices share them through
your home server. The web app has them too, without their agent parts (see "On the web"). The
rules they follow are in rim-server's `docs/specs/agent-data-flow-v1.md`, "Projects", and what the
home server keeps is in rim-server's `docs/projects.md`; this page is how the app uses them.

## Make a project

1. Choose **Projects** on the workspace rail, under Home, then **New project**. Or run **New
   Project…** (`workspace.new_project`) from the command palette.
2. Write a **Name**, at most 80 characters.
3. Under **Workspaces and channels**, tick a whole workspace, or open it with the arrow beside its
   name and tick single channels. A project needs at least one. A whole workspace covers the
   channels you join later too. Direct messages, groups and encrypted channels are not offered. A
   workspace on another server says that agents can't read it. A project holds at most 50
   workspaces and at most 200 channels of one workspace.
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

You can have up to 100 projects. On the web the form has only the name and the places (see "On
the web").

## The project's page

**New in its channels** lists the unread mentions and replies in the project's places, then the
unread messages: a row for each channel, and one row for a whole workspace. Choosing a row opens
it. Only channels count, never direct messages or groups, and in a whole workspace only channels
you joined. Looking at the page marks nothing read; opening a mention marks that one read, as on
Home. A workspace that could not be read says so, with **Retry**.

Beside it, or below it in a narrow window, are:

- **Channels**: the project's channels and workspaces, each opening when you choose it.
- **Folder and links**: the project's folder, and up to 20 links to web pages, which open in your
  browser. **Add a link** takes a title and an `http://` or `https://` address of at most 2,048
  characters.

**All projects** opens the list: every project by name, with its places and how many mentions and
new messages it has. **Projects** on the rail (`workspace.open_projects`) opens the project you had
open last, or the list when there is none.

## Sessions in a project

**New session** on a project's page, or **Start agent session…** (`agents.start_session`) while a
project's page is open, starts an agent session in that project. The dialog begins with the agent
program and folder you chose in the project's settings; both can be changed before **Start**.
Opened anywhere else, the dialog's **Project** select starts at **No project**: choosing a project
there takes its agent program and folder and starts the session in it, and choosing **No project**
starts it outside any project. The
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
reads with it, but for an agent team's leads and workers, which have their own, also when you reopen
the session or start it again after signing in. A session in a project never reads with the
program's own identity from Settings > Agents, or with its identity in another project. RIM's tools
are called `rim-project` in a project session, so they never share a name with a RIM server in the
agent's own settings. When the project is deleted while a session starts, the session has no RIM
tools at all.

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

## Posting without asking

RIM asks you before every message an agent sends. **Posting without asking** in the project's
settings lets the project's agents post without that, in the channels you choose or in every channel
they can read. It is off at first, belongs to this project only, and needs **What agents can read**
to be on: agents can only post where they can read. Turning reading off turns this off too, and a
channel you take out of the project leaves the choice; neither comes back on its own.

Before you save a choice that lets them post in more places, RIM shows where and asks once more. You
won't see these messages before your team does, they carry your name, and anything the agents read
can end up in them. The choice covers the sessions you start in the project and its teams' leads,
with the leads' reports. Workers always ask, and so does any message with `@channel` or `@here`, and
each one after 10 messages in 10 minutes. What else to know is in [Connect an
agent](agents.md#posting-without-asking).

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

**Wrap up this session…** (`agents.wrap_up_project`) puts the same request in the composer of the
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

**Brief me on this project…** (`agents.brief_project`) on a project's page starts a session in
the project and puts what Brief me asks in its composer, without sending it. Sent from there, it is
an ordinary prompt: no note and no messages are attached, and its answer is not kept as the brief.
Only the Brief me button attaches them. Off a project's page the command says "Open a project to
brief you on it". Like every command that manages agents, no agent or plugin can run it.

## Agent teams

An agent team is a named group in a project, such as "Backend" or "Security", with **leads** you
start and **workers** each lead starts. A lead is an agent session that can start sessions of the
agent programs you added as its workers, give them tasks, read what they did and stop them: for
example, one program changes the code and another reviews the change. A team can have several leads
at once, for example one for each feature; a lead reaches only the workers it started, never another
lead's. Agent teams are in the desktop app only.

**Turn them on** in the project's settings under **Agent teams**, with **Let leads start and direct
workers in this project**. They are off in every project at first, and need the project's folder:
each lead and each worker works in a git worktree of it, on a branch of its own, in a folder RIM
makes next to the project's folder. A project's folder that isn't a repository but holds
repositories one level down, such as a folder with a server and a client repository, works too: a
lead gets a folder laid out like it, with a worktree of each repository, and a worker one with a
worktree of each repository its lead names (all of them when it names none), both with a copy of the
plain files at the folder's top, such as instructions for agents. A lead or worker gets at most 20
repositories; when the folder holds more, you choose the lead's when you start it. A lead starts
from each repository's last commit, and its workers from the last commit on the lead's branch, so
what isn't committed isn't in their folders. Leads and workers run as you, with their own tools and
permission settings; RIM doesn't sandbox them, and deletes a worker's or a lead's folder and branch
only when you clean it up.

A project has up to 10 teams, each with a name of 1 to 40 characters that no other team of the
project has, in any case. Add one with **New team's name** and **Add team**. Each team's card folds
to a line with what it allows, how many workers each lead runs at once and where its reports go;
open it to change:

- **Name**, kept when you leave the field or press **Enter**.
- **What its leads may start without asking**: for each agent program you added, whether a lead may
  start it, with **Any model it offers** or **Only the models I choose** among the models the
  program listed in its latest session, and **When the lead names none**, the model a worker starts
  with when the lead names none, or the program's own default.
- **Workers per lead**, from 1 to 5: how many workers each lead of the team runs at once. A start
  outside this allowance (another program or model, or one worker too many) waits for you to confirm
  it, for that start only. A start still waiting for you or for git counts as a running worker.
  There is no limit on leads, since only you can start one.
- **Reports**: keep them in RIM, on the project's page, or let the lead ask to post them to one of
  the project's channels. A report is posted only after you confirm it, unless you let the project's
  agents [post there without asking](#posting-without-asking), and only while the project's agents may
  read its channels. The team's settings say which of the two it is.
- **Instructions for its leads**, which RIM adds after the first message you send each lead. A line
  above the lead's prompt box says so, and **Read or change** there lets you read them or change them
  for that lead only. They are never sent on their own, and the conversation shows them folded, as
  added by RIM. A command of the agent goes alone; the instructions then go with your next message.
- **Instructions for its workers**, which RIM adds to every task and message the lead sends a
  worker, with a request to end with a short report, so the lead reads a short result and spends
  fewer tokens.
- Each of the two instructions is up to 4,000 characters, kept when you leave the field.
- **Remove team…**, after a confirmation.

To start a lead, press **Start a lead…** on the project's page, or tick **Lead a team** in the start
dialog of any session in the project. Choose the team, say **What it leads** if you want to name it,
choose the agent and press **Start lead**. Any team can be chosen, however many leads it has. The
dialog reads the project's folder first, then says which branch the lead gets and what it starts
from: the branch is named after the team and what it leads. It also says when files in the project's
folder have uncommitted changes, which the lead won't have, and how many agents already run in the
project. When git can't read the folder, it says why and offers **Check again**; a lead can't start
until it can. When the folder holds more than 20 repositories, tick the 1 to 20 the lead gets.

RIM then makes the lead's worktree and opens its session, where the lead waits for your first
message: write the task and press **Enter**. **Cancel**, or closing the dialog, while the worktree
is being made cancels the start; a folder already made stays, listed under **Ended leads**, where
you can clean it up.
Each lead has an identity of its own in RIM, disconnected when its session ends; a lead you reopen
goes on in its folder with a new one. A lead you started before leads had worktrees goes on in the
project's folder when you reopen it.

**Start a team lead…** (`agents.start_lead_session`) works anywhere. On a project's page, or in one
of its sessions, it opens the same dialog with the project's first team; on a project without teams
it opens the project's settings. Anywhere else the dialog opens with **Lead a team** ticked and you
pick the project, already picked when only one project has teams. No command, macro, plugin or agent
starts a lead itself.

**`/lead` in a channel's message box**, or in a thread's reply box, starts a lead without leaving the
channel. Pick one of your teams from the list, or write its name, and the message box becomes a box
for a new lead of that team. What you write there goes only to the lead: nothing is posted, nobody is
notified, and it is not kept as a message's draft. The box says which team and project it is for,
which agent starts and from which branch, whether the lead gets a link to the channel, and what the
start dialog would warn about; the team's instructions are folded, to read or change for that lead.
A lead started in a thread gets a link to the thread's first message, and can't read the replies yet.
**Enter** starts the lead and sends it the task, with the team's instructions after it; a task that
is a command of the agent goes alone. A message then offers to open the lead's session. When the
start fails, the box keeps your text and says why. **Escape** cancels a start that is running;
otherwise it, or the box's **X**, puts the text back in the message box, unsent. When the project's
folder holds more than 20 repositories, the start dialog opens to choose them, and the text waits in
the lead's prompt box for you to send, the instructions going with it. Leads can't start from direct
messages, groups or encrypted conversations, and `/lead` there, or in a browser, sends nothing and
says so. With the list open, **Escape** closes it and makes the line ordinary text, as for any `/`
command.

**`@` at the start of a message** also offers your agent teams and the leads that run now, up to three
of them under the people. Picking a team opens the same box as `/lead`; picking a running lead opens
one that writes to that lead. They are offered where `/lead` works, only as the first thing in the
message, and a team or lead called `here` or `channel` is not offered, as that name notifies everyone.

**A message that starts with the name of a team or a running lead**, and that you did not pick from
the list as a person, is not sent at once. RIM asks whether to post it, start a lead with it or write
to the lead; when somebody in the workspace has that name too, it asks who is meant. Until you answer,
nothing is sent and your text stays. The answer is for that message only. Direct messages, groups,
encrypted conversations and the browser never ask.

**The box of a running lead** says which lead gets the text, what it does now and whether it waits for
your answer. **Enter** sends the message as the lead's own page does: as its next prompt when it is
ready, into its running turn when the agent can take it, and queued for when it finishes otherwise. A
link to the channel goes along when the project's agents may read it. Nothing is posted there either,
and **Escape** or **X** puts the text back in the message box. When the lead has ended, the box keeps
your text and offers to start a new lead of the team with it.

**Leads started from a channel** are listed above its message box while they run, those started in its
threads too; a thread lists its own. Each shows what it does, with **Answer** when it waits for you
and **Open** otherwise; more than two fold into one line. A lead that failed stays until you dismiss
it. The list is kept only while the app runs, and never shows what a lead asks for.

**Workers are throwaway**, like a coding agent's subagents: they are not kept with your recent
sessions and can't be reopened. Each has an identity of its own in RIM, which reads what the
project's agents may read, asks you before every message, and is disconnected when the worker ends.
When a lead's session ends, its own workers stop, and those of the team's other leads go on; folders
and branches stay, so their work is not lost. Only you answer what a worker asks for permission; the
lead only sees that the worker is waiting for you. You can send a worker a prompt of your own, or
stop it, at any time.

**Past workers** under each team on the project's page lists the team's workers that ended, newest
first, folded until you open it. This device keeps them sealed with your recent sessions, the last
50 per project: each worker's name, program and model, when it ran and how it ended, the lead that
gave it its task, the task, its last result as the worker wrote it, its branch and its folder; never
its transcript. **Show changes** reads git when you open it: the commits on the worker's branch
since it started, the files changed with lines added and removed, whether the branch is merged into
the branch the worker started from (or into the repository's current branch when that one is gone),
whether the folder has uncommitted changes, and how many files and folders in it git ignores; not
the diff's lines, which stay in your editor or git tool. **Open folder** opens the worker's folder
in your file manager. **Clean up…** removes the worker's folder and its branch after you confirm.
When the folder has uncommitted changes or files git ignores, such as build output or local data, or
the branch has commits that aren't merged, it says so, naming the first ignored files, and waits
until you tick that you agree to lose them; **Keep the branch, remove only the folder** keeps the
branch and its commits. For a worker of several repositories, Clean up keeps the folder when the
worker wrote or changed files at its top, and says so; when git can't read a folder's status, Clean
up says so and asks before removing whatever is in it. **Forget** removes the entry from the list,
not its folder or branch.

**Ended leads** under each team lists the team's leads that ended in the same way, apart from its
workers, with the last 50 of each project kept. **Reopen** starts a lead again in its folder, while
it is one of your recent sessions, you sent it a prompt and its agent can reopen sessions. **Show changes** and **Clean
up…** do what they do for a worker, and the arrow opens the rest: its folder, **Open** for its
session, **Copy branch name**, **Open folder** and **Forget**. A lead that runs can't be cleaned up,
and one cleaned up can't be reopened, also when you kept its branch. A lead from before leads had
worktrees shows **Open** and **Reopen** only.

The past workers and ended leads of a team you removed stay listed together under **Past leads and
workers of removed teams**, and while teams are off the project's page lists all of them under
**Past leads and workers**, each with its team's name, as their folders and branches stay.

**On the project's page**, **Agent teams** lists each team with its running leads: each lead's
program and model, how many of its workers run against its limit, what it is doing, the branch it
works on and what that started from, and its own workers under it, each with its program, model and
branch, and **Answer** when it waits for you. A team's line shows how many leads and workers run,
how many leads are starting, how many workers each lead may run, its report channel and the context
its sessions use. Each team folds to one line that says what each lead is doing, how many workers it
runs and how many wait for you, and this device keeps it folded or open.

**On its own page**, a lead says which team it leads, how many workers it runs, where it works and
which identity it reads RIM as. A worker's page names its team, its lead, its branch, the lead's
branch it started from and the identity it reads RIM as, and shows which prompts came from the lead,
with what RIM added to them in a block of its own. A start outside the team's allowance asks you in
the same dialog as an agent's message, showing the team, the lead and how many workers it runs, the
program, model, branch, the branch it starts from and the whole task; it expires after 60 seconds.

**Stop…** on a lead, on the project's page or on its own page, stops it and its workers after you
confirm; the question says how many workers stop with it and which leads go on. **Stop team…** stops
a team's leads and workers at once. Starts still waiting for you or for git are cancelled too, of
leads as of workers; a folder already made stays, listed under **Ended leads** or **Past
workers**. **Stop an
agent team…** (`agents.stop_team`) on a lead's or worker's session stops its whole team, and on a
project's page stops the one team that is running there, after a confirmation. Turning agent teams
off stops every team; removing a team stops its leads and workers. Like every command that manages
agents, no agent or plugin can run these two.

## Switch projects

A project's name, on its page and at the top of its settings, has a small arrow: choose it to open a
menu of your projects. Type to narrow the list by name; the first match is ready, so **Enter** opens
it, and the arrow keys, **Home** and **End** move through the list. The project that is open is
ticked, and one with unread mentions says how many. At the bottom, whatever you typed, are **All
projects** and **New project…**. **Escape** closes the menu and puts focus back where it was.

**Ctrl+Shift+P** (`workspace.switch_project`, **Switch project…**) opens the same menu from anywhere,
and closes it when it is open.

## Change or delete a project

The gear on the project's page opens **Project settings**, with the same fields as New project and
**Save changes**. A channel or workspace you can't see any more stays listed there until you untick
it.

**Delete project…** asks first. It deletes only the project: its channels, folder and files stay as
they are. The identities its agents read with are disconnected.

## Your other devices

A project's name, its workspaces and channels, and its links are kept on your home server, so each
of your devices shows the same projects. Make, change or delete a project on one device, and the
others show it the next time they read the list: when you sign in or unlock RIM, when the
connection to the server comes back, when you open Projects or a project's page, and when RIM's
window comes to the front, at most once a minute.

What stays on each device: the project's folder, its agent and model, whether its agents may read,
where they post without asking, its handoff notes, its last brief, what Brief me asks, its agent
teams, and the identities its agents read with. A project made on another device starts on this one
with none of them; set them in its settings. Deleting a project on any device deletes it on all of
them, and each device disconnects the identities it made for it and takes its boxes off Home.

**Newest edit wins.** Each change carries the time you made it. A change made while the server
could not be reached waits on the device, and is sent with that time once it can be. When two
devices changed the same project, the later change is kept and the other device shows it; a
project changed after it was deleted elsewhere comes back with that change.

**Older servers.** A server that doesn't keep projects is never asked: projects stay on the device
they were made on, as before, and changes wait until the server is updated. Signed in at a server
other than your home server, projects stay on that device.

**When the server refuses a project.** The server keeps at most 100 projects, and checks each one
as rim-server's `docs/projects.md` says; the app checks the same before saving where it can. When
the server still refuses a project, its page says "Not synced to your other devices:" with the
server's reason. The project stays on this device and is sent again after its next change.

## On the web

The web app shows your projects, their pages and settings, and makes, changes and deletes them. It
has no sessions, handoff notes, Brief me, Wrap up or agent teams, and no folder, agent, model or
read setting:
a project's page says "Sessions, notes, Brief me and Wrap up are in the desktop app." Saving a
project on the web keeps those desktop settings as they are.

## Where projects are kept

On each device, sealed with your account's data key, like the rest of what the app keeps for your
account, with the changes not yet sent. The project's model belongs to the device, like its agent
and folder.

Handoff notes and the last brief stay on the device. A project keeps only its last complete brief,
up to 20,000 characters, with the ids of the messages RIM gave it, until the next one replaces it.
No server gets them, they are not on your other devices, and nobody else sees them. The built-in
assistant is told that a project is open, never its name.
