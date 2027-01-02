# Getting started

This page takes you from a fresh install to your first conversation: creating an account, finding
a workspace, talking, finding your way around the app and keeping the account safe. It is for the
person using the app; [Install](install.md) covers getting the app itself.

## Before you start

You need the RIM desktop app ([Install](install.md)) or a current browser open at a RIM server's
web address, and a server to join. Every release of the desktop app signs in to the public relay
`relay.rim-platform.org`; **Use another server** on the sign-in page moves it to your own or your
team's server ([Use another server](install.md#use-another-server)). The web app always uses the
server that serves it. A server is open to anyone, invite-only, or, like the public relay, takes
new accounts that prove they come from a real device. On an invite-only server you need an invite
from someone there: open its link in a browser, whose page creates your account, or give the link
or its code to **Create account** in the app.

## Create your account

Choose **Create account** on the sign-in page, or open your invite link. A workspace invite says
"You're joining \<workspace\>" and who invited you. On an invite-only server the sign-in page says
that creating an account takes an invite code or link. Where the app can hold keys (the desktop
app, and any browser with WebCrypto Ed25519 and IndexedDB) the form creates an account with a key
and a password, and no email. The device keeps a key that signs you in together with the
password, and a recovery kit gets the account back if you lose it.

- **Invite code**, only when you did not open an invite link: the code you were given, or the
  whole invite link, which the app reads the code from. An invite-only server needs it; elsewhere
  it says "(optional)". Under it the form says what the code does: "Invite to \<workspace\> from
  \<name\>. The new account joins it." for a workspace invite, "Invite to this server." for a
  server invite, or the server's reason when it refuses the code, such as an expired one. An
  invite to a workspace on another server (`rim-invite:1:…`) is joined after the account exists,
  with **Join with an invite code**.
- **Username**: 3 to 32 characters, lowercase letters, digits, `_` and `-`, free on this server.
  Capitals are folded to lowercase, so `Kuba` signs up as `kuba`. It cannot start with `r_` or
  `deleted-`. The form checks these rules before it sends anything and shows the username it will
  save, such as "Saved as kuba." With the server's domain it makes your handle (below).
- **Display name (optional)**, under **More options**: at most 64 characters. Left blank, your
  username is shown.
- **Name of this device**, also under **More options**: up to 64 characters, filled in with the computer's name or, in a
  browser, a name such as "Firefox on Linux". It names this device in your device list.
- **Password**: a **PIN** of at least 6 digits or a **Passphrase** of at least 12 characters,
  typed twice. You enter it every time you sign in, and if you forget it, your recovery phrase
  resets it. **Keep me signed in on this device** decides whether this device stays signed in.
- **I accept the terms of use**, with a link to the server's terms, only when the server has
  terms. The account is not created without it.
- **I am at least N**, only when the server asks for a minimum age: you confirm you are at least
  that old. Nothing else is checked, and no ID is asked for. The account is not created without
  it; if the server raised its age meanwhile, the box unticks and says so.

A server that holds as many accounts as it takes says "This server is full" instead of the form,
with a link to how to run your own server; sign up on another one, or run one. When the server
names where to report abuse, the sign-in and signup pages show it at the bottom.

Then choose **Create account**. In a browser the app first asks the browser to keep this site's
data; if the browser refuses, the app says "This browser may clear what it keeps for RIM" and goes
on only after **Continue**. On the public relay, without an invite code, the app then proves it is a
real device: "Proving this is a real device…" counts the seconds, with **Cancel**. It takes seconds
in the desktop app and can take tens of seconds in a browser.

**The recovery kit.** Once the account exists, the form says "Your account is ready." and shows
**Save your recovery kit**: your account id (`rimp1_…`) and a recovery phrase of 12 numbered
words. **Copy kit** copies both as text. Write the words down in order with the account id, or
keep the kit in a password manager, somewhere that is not this device. If you lose every device,
the kit is the only way back into the account, and anyone who has it can take the account over.

- **I saved it** confirms. The device then deletes its copy, and RIM cannot show the kit again.
  **Done** opens the app.
- **Later** closes it. Until you confirm, the device keeps the kit and a bar across the top of the
  app says "Save your recovery kit. Losing this device's data can permanently remove your ability
  to manage this account.", with **Show recovery kit**.

**Where the keys live.** The device that created the account holds two keys: the identity key,
which adds and removes devices, and its device key, which signs in. The desktop app keeps them in
its secret vault, an encrypted file whose key is in the operating system's credential store
([Where the app keeps its data](install.md#where-the-app-keeps-its-data)). A browser keeps them
in this site's IndexedDB storage, as keys that cannot be exported: clearing the site's data
deletes them, and a private window may not keep them. The encrypted messages a browser reads stay
in that browser too, as **Set up encryption for this account** and Settings > Security say there;
the desktop app's history archive keeps a copy that lasts.

## Where you land

After signup the app opens one of these:

- **The invite's workspace**, when you signed up with a workspace invite. A server open to anyone
  takes no invite at signup, so there the app joins the workspace right after creating the
  account. If that fails, the form says "Your account is ready" and why it could not join, and
  **Continue** opens the app, where **Join with an invite code** takes the code again.
- **The server's default workspace**, when its operator named one. Every new account joins it as
  a Member and is in its public channels from the start.
- **Welcome to RIM** otherwise: "You don't belong to any workspaces yet.", with
  **+ Create workspace**, **Join with an invite code**, and "No invite yet? Ask a workspace's
  Owner for an invite link."

Once a workspace is open with no conversation chosen, a new account opens that workspace's first
channel, the first one under **Channels**, once. Signing in later, or switching workspace, opens
nothing for you.

A server can hold a new account back for a while. A bar then says "New account: you can create
workspaces and message strangers after \<time\>."

**The direct space.** On a server that relays between servers, as the public relay does,
**Direct messages**, under **Home** at the top of the workspace rail, opens your direct space. It
holds the DMs and groups that belong to no workspace, with people on this server or, through it,
on other servers.
Its badge counts unread messages before you open it. The rail shows once a workspace is open.

## What do you want to do?

Eight things people come to RIM for, each as a few steps. Every step uses the name the app shows;
the page at the end of each task says more. The **Getting started** box on **Home** ticks off the first three steps (a workspace, an
invite, a first message) and lists more to try.

**Bring GitHub or Grafana alerts into a channel.** You need to be the workspace's Owner or a
Moderator.

1. Open **Settings > Bots & webhooks** and choose **New bot**. Every webhook posts as a bot.
2. In the same tab, under **Incoming webhooks**, choose **New webhook**. Pick the **Channel**, the
   bot and a **Format**: Plain, GitHub, Grafana or Custom.
3. Choose **Create webhook**, copy the **Webhook URL** and paste it into the service. RIM shows it
   once.

More: [Webhooks](webhooks.md).

**Ask the assistant about a conversation.** The Assistant is the desktop app's built-in AI panel
and uses your own provider key.

1. Open **Settings > Assistant**, choose a **Provider**, paste your **API Key** and accept the data
   sharing notice.
2. Open the conversation and press <kbd>Ctrl+Shift+A</kbd>.
3. Ask in "Ask the agent...". It reads the conversation only through commands you can run too.

More: [The Assistant](ai-agent.md). The web app has no Assistant.

**Let Claude Code on your computer read a channel.** This is for the desktop app only.

1. Open **Settings > Agents** and turn on **Let agents on this computer connect**.
2. In a terminal, install RIM's plugin for Claude Code, then type "connect to RIM" in Claude Code
   and check that the two codes match.
3. Find the agent in the list and choose **Choose what it reads**, then pick the channels.

To give a conversation to an agent session started from RIM instead, choose **Ask an agent** in
a channel's header.

More: [Agents](agents.md).

**Save an action you repeat, as a macro.**

1. Open **Settings > Macros** and choose **New macro**.
2. Give it a **Title** and add **Steps**, each a command with its arguments.
3. Run it from the command palette (**Run macro…**), with `/macro` in the composer, or from a
   keybind or a Quick actions box on Home.

More: [Macros](commands-and-automation.md#macros).

**Do something when someone joins, with a pipeline.**

1. Make a bot in **Settings > Bots & webhooks** if the workspace has none.
2. Open **Settings > Pipelines** and choose **New Pipeline**.
3. Set the **Trigger** to Member joined and add an action that posts as the bot in a channel, with
   text such as "Welcome, {name}!". Only commands that need no confirmation run.

More: [Pipelines](commands-and-automation.md#pipelines).

**See everything waiting for you.**

1. Open **Home**, the house at the top of the workspace rail: **Waiting for you**, **Mentions and
   replies** and **Unread**.
2. Open **Unreads** in the sidebar or from the palette for every message you haven't read.
3. Open the bell for **Notifications**.

More: [Home](home.md).

**Use your first plugin.** Open a channel and choose **Plugins** to see tools for your
workspace. For example, when your team discusses a change on GitHub, you can look up the pull
request while you read the conversation.

1. If your workspace recommends **GitHub Pull Requests**, choose **Set up** for that plugin.
2. Review the publisher and version, choose **Install**, then review the permissions. This
   plugin needs a panel to display the list and access to GitHub to fetch it. Choose
   **Approve and turn on** to continue.
3. The **Pull requests** panel starts with RIM's public repositories. To follow one of yours,
   enter its GitHub `owner/name` in the panel. Next time, open **Plugins** and choose the
   panel again.

You can also use a plugin through an ordinary message. If someone starts a poll in the
channel, reply `/vote 1` to choose the first option. Only the person starting the poll
needs to install Poll for that vote to count.

More: [Plugins](plugins.md).

**Catch up after a day away.**

1. Open **Unreads** and read down the list. Looking at the page marks nothing read; **Mark all
   shown as read** clears it when you are done. Replies in threads are not on it.
2. Open **Home** and read **Mentions and replies**, which includes thread replies, then **Unread**.

More: [Home](home.md).

## Join or create a workspace

- **Join with an invite link.** Opened in a browser while you are signed in, the link says "You
  have been invited to join \<workspace\>"; **Join workspace** joins it, and when you are already
  a member it says "You're already a member of \<workspace\>." with **Open \<workspace\>**. Signed
  out, it offers **Sign in as \<name\>** for each account this browser or computer holds keys
  for, or else a **Sign in** link that comes back to the invite, above the signup. A revoked,
  expired or unknown link says "This invite link is no longer valid. Ask the person who sent it
  for a new one." with **Go to RIM**. In the app,
  **Join with an invite code** on the welcome screen, or **Add workspace** (the **+** at the bottom
  of the workspace rail) and then **Join Existing**, takes the invite code: the whole invite link,
  the part of it that starts with `rim_inv_`, or a whole `rim-invite:1:…` link for a workspace on
  another server. **Join** opens it.
- **Join with a public link.** A workspace can have one permanent link, `…/join/rim_pjl_…`, that
  its Owner posts on a website or a profile. Opened in a browser, it shows the workspace's name.
  Signed in, **Join \<workspace\>** joins it and opens it; on a workspace that asks first,
  **Ask to join** takes an optional **Message** to the moderators (at most 500 characters) and the
  page says "Waiting for the moderators", with **Withdraw request**. When a moderator decides, the
  app tells you "Your request to join \<workspace\> was accepted." (the workspace appears in the
  rail) or "… was declined." (you can ask again after 24 hours), as your notification settings
  allow. Signed out, the page offers **Sign in** and **Create an account**: the link never
  creates an account, so that is the server's own signup, and once you are signed in the app
  opens the link again. A member is told "You're already a member" with **Open workspace**, and
  someone banned there "You are banned from this workspace.", with **Open RIM**. A wrong, old or switched-off link
  says "This link isn't valid.", the same in every case; after many of those from one network
  the page says how many minutes to wait. Pasted into **Add workspace**, the link opens the same
  page, and **Add workspace** lists your open requests under **Waiting for approval**, each with
  **Withdraw**.
- **Join with a public link of another server.** Your account joins workspaces on other servers
  too: paste their link into **Add workspace**, **Join Existing**, of your own app (the link's
  page says so under "I have an account on another server"). **Continue** looks the link up
  through your server and shows the workspace's name; **Join \<workspace\>** joins and opens it,
  and **Ask to join** sends the request with an optional **Message**, after which the dialog says
  "Waiting for the moderators of \<workspace\>. You'll be told when they decide." The request is
  listed under **Waiting for approval** with its server, without **Withdraw**: it cannot be
  withdrawn from your server and ends after 30 days. Once accepted, the app finishes the join
  and tells you, as for a request on your own server. A workspace whose Owner switched off
  accounts from other servers says so.
- **Create one.** **+ Create workspace** on the welcome screen, or **Add workspace**, then **Create
  New**, asks for a name. **Create** opens the new workspace with you as its Owner.

**Leave workspace…** in a workspace's menu on the rail (right-click it) or in the command palette
takes you out of it, after a confirmation: you leave its channels and conversations, and what you
wrote stays. The Owner hands the workspace over or deletes it instead (Settings → Workspace), and
no account of a server leaves its default workspace. The Owner renames a workspace with **Rename
workspace…** in the same menu, the palette or Settings → Workspace → **Name**; everyone sees the
new name. Both need a server that supports them; on an older one they are not offered.

Every workspace member has one role:

- **Owner**: one per workspace, the person who created it. Can do everything, including inviting
  people and changing roles.
- **Moderator**: removes, bans and times out members, deletes any message, sets slow mode, handles
  reports and archives channels.
- **Member**: the role everyone who joins gets. Reads and writes in public channels, joins and
  creates channels, starts groups and adds people to conversations.
- **Guest**: sees and writes only in the conversations someone adds them to.

The Owner invites people with **Invite member** in a conversation's header: choose **Member** or
**Guest** under **Joins as**, how long the link lasts under **Expires after** (1 day, 7 days, the
default, or 30 days; no invite lasts longer), then **Generate invite link**, and send the link.
Up to 10 people can join with one link, fewer when the server's operator set a lower cap.
Settings → Workspace → **Invites** lists every invite of the workspace to its Owner, newest
first: its role, how many of its uses are taken, when it expires and who created it, marked
Active, Expired, Used up or Revoked. **Revoke** on an active invite, after its confirmation,
stops the link admitting anyone; people who already joined with it stay. **Create invite** there
opens the same dialog.

Settings → Workspace → **Public link**, for the Owner only, sets up the workspace's permanent
link. It lets people who already have an account join or ask to join, and never creates an
account. In the server's default workspace, which every account of the server is in already, the
link is for people from other servers. **Accounts from other servers can join**, on
by default, lets people whose account is on another server use the link from their own app;
off, the link is for accounts of this server only. The first time the switch turns it
on, the app asks again: "Anyone with this link can join. Post it only where you want it public."
The switch only pauses the link: "Turning the link off pauses it. Turning it on again brings back
the same link." Off, the link says "This link isn't valid."; on again, it works wherever it was
posted. **Mode** is **Join directly** or **Ask to join**, and **Role** is **Member** or **Guest**.
While the link is on it shows with a copy button, and a line reads "N joined in the last 24
hours · M in the last 7 days · K requests waiting". **Issue a new link**, after the confirmation
"The current link stops working everywhere you posted it.", ends the current link at once;
people who joined with it stay, and open requests stay open.

**Creating a channel.** **New channel** (the **+** beside Channels in the conversation list, or
<kbd>Ctrl+Shift+C</kbd>) asks for a **Channel name**. The **Private** switch says "Only invited
members can see this channel. This cannot be changed later." **Add members (optional)** picks
people to add, and **Create** opens the channel. **Browse channels**, the compass beside
**New channel**, lists the public channels you can join. In the server's default workspace only
its Owner and Moderators create channels, and only they see **New channel**.

A channel's topic under its name is changed by the Owner and Moderators, and in a private
channel by its creator; everyone else reads it.

## Talk

**Channels.** A public channel is readable by every member of the workspace. The conversation
list shows the channels you joined; one you have not joined shows **Join channel** above its
timeline.

**Replies.** **Reply** in a message's menu, the reply arrow on hover, or <kbd>r</kbd> on a
selected message quotes it above the composer; what you send next shows that quote, and choosing
the quote jumps to the original. **Cancel reply** (the ×) or <kbd>Esc</kbd> drops it.

**Threads.** Replies live in threads. Hover a message and choose **Open thread**, choose **Reply
in thread** in its context menu (right-click), or select it and press <kbd>t</kbd>. The thread
opens in a pane on the right; the message stays in the timeline and its replies stay in
the thread. A message with a thread shows how many replies it has under it (**3 replies**), or
**View thread** on a server that does not report the count; choose it, or **Open thread** on
hover, to open the pane. The thread's reply box works like the composer: `@` mentions, `:` emoji,
**Insert emoji** and **Attach file**. Commands with `/` run from the conversation's composer only.

**DMs and groups.** **New message** (the **+** at the top of the conversation list, or
<kbd>Ctrl+Shift+G</kbd>) lists the workspace's members. Pick one person for a DM or several for a
group, then choose **Start conversation** or **Start group** (or press <kbd>Ctrl+Enter</kbd>). A
DM opens as a draft and is created when you send its first message. A group is named
after the people in it, as you see them: "Alice and Bob", or "Alice, Bob, Carol and 2 others"
past three. **Add people…** in a group's menu, or **Add people** in its members panel, adds
someone; in Direct messages it lists your contacts and the people in your workspaces, and an
encrypted group takes only people with a device set up for encryption. In Direct messages
the picker lists your contacts instead. Settings > Contacts shows your contact link and adds
someone from theirs; a workspace's member list has **Add as contact**. A DM or group started
from a workspace opens in Direct messages; its header then offers **Back to \<workspace\>**
(<kbd>Alt+←</kbd>), which returns to the workspace and the conversation you were in.

**DM requests.** A first DM from someone can arrive as a request, which you see before the
conversation joins your list. Settings > Direct messages decides who reaches you how:

- **Outside your workspaces**: **Requests** (the default) or **Nobody**. The server's operator or
  a workspace can turn requests from outside off for you.
- **Members of your workspaces**: **Direct** (the default) or **Requests**, per workspace.
- Your contacts, and the Owner and Moderators of a workspace you share, always reach you directly.

Requests sit at the top of Notifications, and the bell counts them. "Requests (n)" also heads the
conversation list of the workspace they came from, or the Direct messages list for those from
outside. Each request shows the sender's verified name and fingerprint, with **Accept**, **Read
first**, **Ignore**, **Block** and **Report**. **Block** asks first; the person is not told. You can also block someone from their menu (right-click their name or avatar), their card, or a DM's **…** menu, also after you accepted their DM or group; blocking removes them from your contacts.
Settings > Direct messages lists the people you blocked under **Blocked people**, each with
**Unblock**. Unblocking lets them reach you again: a conversation you blocked them from comes back
as a new request when they next write in it. While someone is blocked, the conversations they started, DMs and groups on any server, are hidden and raise no notification; after you unblock them, what they started on your server comes back as a request when they next write in it, and what is hosted on another server comes back with everything written in it. **Send message** to someone you blocked asks you to unblock them first. **Read first** opens the conversation without deciding:
in place of the composer it says who wants to message you, with **Accept**, **Ignore**, **Block**
and **Report**. You reply once you accept; until then the sender sees nothing from you, not even
that you read it. The sender sees "Sent as a request; \<name\> has not accepted yet." above their
composer. rim-server's
[Messaging](../../rim-server/docs/messaging.md#who-may-start-a-dm) has the full rules.

**Reactions.** Hover a message and choose **Add reaction** to pick an emoji. Clicking a reaction
under a message adds or removes yours.

**Mentions.** Type `@` and the start of a name, then pick the person from the list. They get a
notification when they can read the conversation. Typing someone's whole handle, such as
`@ada:example.org`, mentions them too once the app knows it.

**Handles.** Everyone has a handle, `@username:domain`: their username at their server and that
server's domain, such as `@kuba:rim-platform.org`. People of your own server are shown as
`@username`, people from other servers with their domain. **Copy @username** copies the whole
handle, which names the person on any server. The app learns the handle of someone from another
server from their messages; until then their card shows no handle, only their name.

**The composer.** "Write a message..." takes Markdown. An image from another site shows as a link
marked "image": the app loads images only from its own server. A single line break shows as one.
Besides bold, italics, code, lists, quotes and links, a message can hold ~~strikethrough~~, tables,
horizontal rules (`---`) and task lists (`- [ ]`, `- [x]`), whose boxes are read-only. HTML
shows as the text you typed, so `<number>` stays `<number>`.
<kbd>Enter</kbd> sends and <kbd>Shift+Enter</kbd> starts a new line. `/` at the start lists
commands, and `:` followed by the start of a name suggests emoji. A workspace's custom emoji
written as `:name:` show as their images. **Insert emoji** and **Attach file** sit beside the
field; a server can turn attachments off. <kbd>Escape</kbd> moves from the composer to the message
list, where the arrow keys move between messages and <kbd>e</kbd> edits your own.

An edited message shows **(edited)** after its text; hover or focus it to see when. A server older
than edit times shows it only in encrypted conversations. A message an agent posted for someone,
after they approved it, shows a small ✦ mark next to its time; hover or focus it to see whose
approval it went out with. A server older than this mark shows such a message like any other.

**Conversations and notifications.** The conversation list beside the rail shows the open
workspace's conversations and what is unread in them; <kbd>Ctrl+B</kbd> hides and shows it. The
bell, **Notifications**, at the right of the top bar, opens under it a list of your mentions, DMs,
thread replies, reactions and keyword matches in the open workspace, under any message requests;
**Mark all read** clears them, and choosing one opens it. Settings > Notifications sets what
notifies you in the workspace and how this device shows it: sound, the **Message preview**
(sender and text, sender only, or nothing, which hides who and where too), the **Title**
(the conversation, the sender, or both), and **Hide text of encrypted messages**. An example
under the settings shows the result. You get notifications from all your workspaces and Direct
messages, not only the open workspace. One from another workspace ends its title with that
workspace's name, and its badge on the rail updates.

## Find your way around

From left to right:

- **Top bar**, across the top: **Back** and **Forward** on the left, the search box in the middle,
  which says what it searches, and on the right **Agent sessions** (the desktop app, once an agent
  program is set up), **Plugins** and **Notifications**. In the desktop app it is also the
  window's title bar. In a narrow window a menu button at its left opens the rail and the
  conversation list.
- **Workspace rail**, down the left edge: **Home**, **Projects** under it,
  **Direct messages** after that, one button per workspace with its unread count, and **Add
  workspace**. At its foot: **Audit log** while a workspace is open, **Settings**, and your
  avatar, whose menu has **Set status...**, **Settings** and **Sign out**.
- **Conversation list**: the open workspace's channels, archived channels and your DMs and groups,
  with **Workspace members** and **New message** at the top, and **Unreads** above the channels
  while something is unread. A **Bots** section under the channels lists the workspace's bots.
  Member lists take its place while open.
- **Main area**: the conversation's header, timeline and composer. Home, Settings, message
  requests and some plugin panels take its place, and a thread opens in a pane to its right. A
  plugin panel opens over whichever page is shown.

**Home** shows what matters to you across your workspaces: **Getting started**, what waits for
you, mentions and replies, and what's unread, until you change it. **Edit Home** adds boxes such
as a channel you watch, your direct messages or buttons for your most-used commands, and every
device shows the same Home ([Home](home.md)). **See all unread** on Home, or **Unreads** in the
conversation list, opens every unread message on one page. Looking at it marks nothing read:
**Mark as read** on a conversation does, and a conversation's menu also has **Mark as unread**.

A person has one menu wherever they appear: right-click their name or avatar on a message, an
@mention of them, or their row in a conversation's members or in **Workspace members** (the row's
**⋮** button opens the same menu). It offers **View profile**, **Send message** and
**Copy @username**, adds them to or removes them from your contacts, and in a conversation's
members, to an Owner or Moderator, **Remove from** the conversation. An Owner or Moderator who
may act on them also gets a **Moderation** section: **Change role**, **Time out** (10 minutes,
1 hour, 1 day, 1 week or a custom end) or **Clear timeout**, **Delete messages…**, **Kick…** and
**Ban…**, each behind its confirmation. On yourself the menu has **View profile**, **Set
status…**, **Copy @username** and **Settings**.

**Projects.** **Projects** on the workspace rail keeps the workspaces, channels and links of one
piece of work together, so that what is new in it is on one page. Your devices share your projects
through your home server, the web app included. In the desktop app a project also has a folder,
agent sessions, notes and agent teams, which stay on that device. [Projects](projects.md) covers
making one, its sessions and what agents can read in it.

**Agent sessions.** In the desktop app, an agent program such as Claude Code can be started from
RIM in a folder you choose, and you direct it there. **Agent sessions** in the top bar lists the
running ones, and the Agent sessions box on Home shows them with **New session**. See [Connect an agent](agents.md#sessions) for starting one and [Home](home.md) for the box.

Right-click a workspace, a conversation or a section heading of the sidebar for its actions;
the conversation's are also under **…** in its header. In the desktop app **Open in new window**
there gives a conversation a small window of its own
([Navigation](navigation.md#a-chat-in-its-own-window)).

The keys that matter on the first day, as a new device has them:

| Keys | What they do |
|---|---|
| <kbd>Ctrl+K</kbd> | Open the command palette |
| <kbd>Ctrl+Shift+F</kbd> | Search the workspace |
| <kbd>Ctrl+F</kbd> | Search in this conversation; in Settings, go to the settings search |
| <kbd>Ctrl+Shift+G</kbd> | New message |
| <kbd>Ctrl+Shift+C</kbd> | Create a channel |
| <kbd>Alt+ArrowUp</kbd>, <kbd>Alt+ArrowDown</kbd> | Previous or next conversation |
| <kbd>Ctrl+E</kbd> | Focus the composer |
| <kbd>Escape</kbd> | Close the open panel |
| <kbd>?</kbd> or <kbd>Ctrl+/</kbd> | Show the keyboard shortcuts |

On a Mac, <kbd>Cmd</kbd> works wherever <kbd>Ctrl</kbd> is written. The command palette ("Type a
command...") lists every command you can run here, built in, from a plugin or your own, with its
keybind. Search takes filters such as `from:@user` (or a whole handle, `from:@user:domain`),
`in:#channel`, `has:link` and
`before:2026-01-01`. The shortcuts panel lists the bindings as they stand; Settings > Keyboard &
shortcuts changes them, and [Keyboard](keyboard.md) explains profiles and the Vim layer.

In the desktop app, closing the window asks whether RIM keeps running in the system tray or quits.
In the tray you keep getting messages and notifications, and the tray icon's menu brings the window
back. Settings > Desktop changes the answer later. <kbd>Ctrl+Q</kbd> quits, after a confirmation.
The icon shows a dot, never a number, while you have unread notifications, and its menu offers
"Restart to update" when an update is ready. Clicking a message notification brings the window back
and opens that conversation.

Settings > Desktop can also start RIM when you sign in to the computer. It is off by default, and
the window always opens, so an account that needs its password asks for it right away.

**Plugins** in the top bar lists running panels, **Discover plugins…** and **Manage plugins…**.
[Plugins](plugins.md) covers installing and trusting one, and
[UI shell](ui-shell.md) describes the shell's design.

## Keep your account safe

- **Save the recovery phrase.** If you chose **Later**, **Show recovery kit** in the bar at the
  top of the app shows it again until you confirm.
- **Link a second device.** A device that holds the identity key shows **Link a device** in
  Settings > Account & devices, with a QR code and a text code. On the new device's sign-in page,
  choose **Link this device**, paste the text code, name the device and choose **Link this
  device** again. Check that the first device shows the same fingerprint, then choose
  **Confirm** there. The new device gets a key of its own and signs in with it; managing devices
  stays with the device that holds the identity key. [Device linking](device-linking-desktop.md)
  and [The web app as a linked device](web-linked-device.md) have the details.
- **Back up the identity key** (desktop app). With the history archive set up in Settings > History,
  the computer that holds the identity key keeps a sealed copy of it there, which Settings > Relay &
  identity reports under **Identity key backup**. Another of your computers can then choose **Take
  over the identity key...** and type the recovery phrase ([Identity key
  backup](identity-key-backup.md)). An identity key held by a browser is never backed up.

When a device is lost:

1. **You still have the device with the identity key.** In Settings > Account & devices, under
   Devices, choose **Remove** beside the lost one, then **Remove device**. It is signed out at
   once and its key never signs in again.
2. **You lost the device with the identity key, but another computer of yours has the backup.**
   Take the identity key over there, then remove the lost device.
3. **You lost every device.** On the sign-in page, choose "Lost your devices? Recover an account
   with its recovery kit". Paste the kit or type the phrase, check the account id, name the device
   and choose **Recover account**. The device becomes your account's new device with a new
   identity key, and every other device and session is signed out. Recovery gives back the
   account, not the encrypted messages sent before it: those come back only from the history
   archive, or when someone who still has them sends them again.

## Next

- [Home](home.md): making Home your own.
- [Connect an agent](agents.md): letting a program such as Claude Code read the channels you
  choose and post with your approval.
- [Post alerts from other services](webhooks.md): GitHub, Grafana or any service posting into a
  channel.
- [Plugins](plugins.md): the official plugins, and installing, using, trusting and removing one.
- [End-to-end encrypted DMs and groups on the desktop](e2ee-desktop.md), and
  [in the web app](e2ee-web.md): channels are never end-to-end encrypted, DMs and groups can be.
- [Self-hosting](../../rim-server/docs/self-hosting.md): running your own server, including a
  default workspace for new accounts.
