# Navigation and window width

Every place in the app can be reached from a visible control or a command, at every window
width. Commands run from the palette and from a keybind. The commands this app adds itself, such as the
ones for the audit log and the panels, are not on the server's list, so macros and the assistant do
not get them.

## Window widths

The shell measures its own width and sorts it into one of three classes. The person's saved
choices, such as the hidden conversation list and zen mode, are never changed by the class.

| Class | Width | What changes |
|---|---|---|
| wide | 1100 px and up | Nothing: the workspace rail and the tool panel sit beside the conversation, under the top bar, and a thread, the pinned messages and a plugin panel take their own columns. |
| medium | 760 to 1099 px | The side panel stays. A thread, the pinned messages and a plugin panel in the tool panel slot open over the right of the main area, up to 420 px wide, full height. Escape closes the one in front, and focus returns to where it was. |
| narrow | under 760 px | The workspace rail and tool panel are hidden. The top bar stays, 48 px high: the menu button at its left opens them as a drawer over the main area, then the search field, Plugins and Notifications. Below 400 px the search field says only "Search" and its accessible name stays "Search or run a command". Back and Forward are hidden. A press outside the drawer, Escape, or choosing a conversation, a page or a plugin panel closes it. A thread, the pinned messages and a plugin panel fill the main area. Settings lists its sections in one menu above the content. |

The drawer holds the same workspace rail (Home, Projects, direct messages, the workspaces, audit
log, settings, account menu) and conversation list as the wide layout. When a member list or a
new-message or new-channel dialog is asked for in a narrow window, the drawer opens to show it.
The notification inbox opens under the top bar at every width.

## The top bar

The top bar sits above the conversation list and the main area on every page, and zen mode hides
it with the rails. It is a landmark named "Top bar"; Tab reaches it, and so does moving between
panes (`workspace.navigate_panel_left` and `workspace.navigate_panel_right`), between the
workspace rail and the conversation list. On the left are **Back** and **Forward**. In the middle
is a button that looks like a search field and runs `workspace.open_search`, which opens the
search box under it ([Search UI](search-ui.md#the-search-box)). It names what it searches: the
open workspace, the direct messages in the direct space, or everything on Home, Unreads and the
project pages, and it shows the keystroke bound to `workspace.open_search`. On the right,
**Plugins** opens the menu of running panels, plugin discovery and settings, and **Notifications**
opens the notification inbox under it. Escape closes either one and gives focus back to its button.

**Back** and **Forward** (`workspace.go_back`, `workspace.go_forward`) move through the places
opened in this window: a workspace, a page, and the conversation open on it. The history keeps the
newest 50, and opening a new place after Back drops the ones that were forward. It is the app's own:
the browser's history is never changed, so the web app's own back button still leaves the page as
before. Neither command has a default keystroke, since <kbd>Alt+ArrowLeft</kbd> is Back to
Workspace; bind them in Settings > Keyboard & shortcuts. The mouse's back and forward buttons are
not used.

Choosing a workspace or **Direct messages** on the workspace rail from Home, Unreads, a
project page, Agent sessions or an agent session shows its conversations. From any other page, such
as Settings or the audit log, choosing another workspace keeps the page, now for that workspace,
and choosing the one already open shows its conversations, with the conversation that was open
there. The arrow
beside an agent's name in a session goes to Agent sessions; when the list came just before the
session, it steps back to it, so **Back** then goes on to the place before the list and not to the
session just left.

New things show on the rail as round buttons under **Direct messages**, or under Projects on a relay
without them, only while there is something new. First come up to four direct messages and groups
with unread messages, in the order of the conversation list, each with the person's picture or the
group's initial and the number of unread messages. Muted conversations, ones you are only invited to
and the one you have open show none. In the desktop app up to four agent sessions follow: those that
need you, marked **!**, then those that finished or ended since you last had them open, marked with
a dot. Choosing a button opens the conversation or the session, and reading it takes the button
away. The arrow keys that move along the rail reach them too.

In the desktop app, <kbd>Ctrl+J</kbd> (`workspace.toggle_agent_session`) switches between chat
and your agent session. From any other page, the Agent sessions list included, it opens the
session you had open last; after a restart, or once you closed or removed that one, the session
listed first; with no session, the dialog that starts one. From a session's page it goes back to
the place you were last outside the sessions, or Home. A session that is waiting for you never
changes where it goes. <kbd>Ctrl+Shift+J</kbd> (`workspace.open_agent_sessions_menu`) opens the
menu of the **Agent sessions** button in the top bar; in zen mode, or before an agent program is
added, it opens the Agent sessions page instead.

In the desktop app the top bar is the title bar: its empty areas drag the window. On Windows and
Linux the app draws its own window frame, with the window controls at the top bar's far right. On
macOS the window keeps the system's close, minimize and zoom buttons, which sit over the window's
top-left corner: the top bar and the workspace rail leave that corner empty. Zen mode, the
sign-in screens and the workspace picker keep the plain title bar, as high as the top bar on
macOS.

These are narrow windows. The web app has no phone layout: there are no
gestures and no bottom bar.

## A chat in its own window

In the desktop app a channel, a direct message or a group can have a small window of its own
beside the main one, so you can read and write in it while the main window shows something else,
also another workspace. **Open in new window** moves it there: the button in its header, or the
item in the right-click menu of its row in the conversation list, of its round button on the rail,
and under **…** in its header. The command `workspace.open_in_window` does the same with the chat
or the agent session on the page; it has no default keystroke. An invitation has to be accepted
first, and a new message needs its first message sent.

The window has the whole chat: the messages, the message box, and a thread, the members, the
pinned messages, the bots or the search over the messages, one at a time. <kbd>Escape</kbd> closes
those and never the window. Its title names the chat and how many messages came while the window
was behind. A keystroke for something in the chat works there, and one that minimizes, maximizes or
closes a window acts on this one; any other brings the main window forward first. Commands and macros run with the window's own workspace, whichever one the main
window has open.

A chat is in one place at a time. Meanwhile the main window says "This chat is in its own window"
where it would show it, with **Show window**, and **Bring it back here**, which closes the small
window. In the lists such a chat has a small icon, and choosing it there, in the search, in the
command palette or from a notification brings its window forward. When RIM opens a conversation by
itself, it picks one that has no window.

Messages count as read only in the window that is in front, and the main window's note marks
nothing read. The workspaces of such windows stay up to date, and a notification about a chat
whose workspace only a small window shows names the workspace.

The window closes when you leave the chat or its workspace, are removed from it, block the person,
or the chat is deleted, and the main window says why when you didn't do it yourself. An archived
channel stays open to read. When another group continues a direct message or a group, the same
window shows it. Leaving the workspace open in the main window keeps the window; signing out,
locking the account and quitting RIM close every one. For a session's window, see [Connect an
agent](agents.md#sessions).

After a restart or an unlock the chats that had a window then get it back at the size it had, up to
ten of them, without taking focus from the main window. One you closed stays closed, and signing
out forgets them all. A chat on a server RIM cannot reach yet follows once it can.

## Read ticks in direct messages

Each message you send in a one-to-one direct message has ticks at its right. One grey tick means
the server has it, and two blue ones mean the other person has read it. Groups, channels and
threads have none, and RIM never shows when a message was read.

They see the same for what you read, so RIM asks you first: a notice above the message box, once,
with **Got it** and **Turn off**. Nothing is sent before you answer. **Show when messages are read**
in **Settings > Direct messages** changes it later. With it off nobody sees what you have read, and
you see one tick on everything you send.

You have read a message when the end of the conversation was on screen for a second, in the window
that has focus and with no lens on, or when you press **Mark as read** on the **New messages** line.
Marking conversations as read from a menu or with a command, and an agent doing so, tells nobody.
Neither does a message request you have not accepted, or a message RIM could not decrypt or verify.

One tick can also mean that the other person turned this off, or that their app or a server is older.
RIM does not say which. Both your server and the one the conversation is on have to support it.

## Ways in

| Place | Control | Command |
|---|---|---|
| A conversation | Conversation list | `workspace.navigate_to_channel`, `workspace.next_channel`, `workspace.previous_channel`, `workspace.next_unread_channel`, `workspace.previous_unread_channel` |
| The chat or agent session on the page, in a window of its own | **Open in new window** in its header and its menus; desktop app | `workspace.open_in_window` |
| Something new: a direct message, or an agent session in the desktop app | Its round button on the workspace rail, under Direct messages | none |
| Settings and its tabs | Settings at the foot of the workspace rail; the account menu; in a narrow window the sections menu | `workspace.open_settings`; Browse Plugins opens Settings > Plugins: `workspace.open_marketplace` |
| Plugin panels | Plugins in the top bar | `workspace.open_plugin_panel.<plugin>/<panel>` for each panel |
| Home | Home at the top of the workspace rail | `workspace.open_home` |
| Editing Home | Edit Home on Home, where the server keeps Home layouts | `workspace.edit_home`, from the command palette only |
| Unreads | See all unread on Home; Unreads above the channels in the conversation list, while something is unread | `workspace.open_unreads` |
| Projects | Projects on the workspace rail, under Home, opens the project opened last, or the list; All projects on a project's page opens the list | `workspace.open_projects` |
| New project | New project on the list of projects | `workspace.new_project` |
| Switching projects | A project's name on its page or in its settings; Ctrl+Shift+P from anywhere | `workspace.switch_project` |
| A project's settings | The gear on the project's page | none |
| Audit log | Audit log at the foot of the workspace rail, while a workspace other than the direct space is open | `workspace.open_audit_log` |
| Message requests | Requests row in the conversation list | `workspace.open_message_requests` |
| Search | The search field in the top bar; Search all messages in the search box; the search button in a conversation header | `workspace.open_search`, `workspace.search_in_channel` |
| A thread | Reply in thread on a message | `workspace.reopen_last_thread` |
| Pinned messages | Pin button in a channel header | `workspace.toggle_pinned_messages` |
| Bots in this channel | "\<n\> bots" after a channel's topic | `workspace.toggle_channel_bots` |
| A bot's card | A bot in the Bots section of the conversation list | none |
| Notifications | Bell in the top bar | `workspace.toggle_notifications` |
| A conversation's members | Member count in a channel header | `workspace.toggle_conversation_members` |
| The workspace's members | Members button above the conversation list | `workspace.toggle_member_directory` |
| The last agent session, and back | The **Agent sessions** button in the top bar, whose tooltip says where the keystroke goes; desktop app | `workspace.toggle_agent_session` |
| The menu of agent sessions | The **Agent sessions** button in the top bar; desktop app | `workspace.open_agent_sessions_menu` |
| A running agent session | The command palette or the search field, by title, agent or project; desktop app | none |
| Command palette | The search field in the top bar, then <kbd>&gt;</kbd> | `workspace.open_command_palette` |
| The place before or after this one | Back and Forward in the top bar | `workspace.go_back`, `workspace.go_forward` |
| The assistant's plugin commands | Plugin commands it may run, in Settings > Assistant | `settings.open.plugin_ai` |
| Agents | Settings > Agents | `workspace.open_agents` |
| Bots and webhooks | Settings > Bots & webhooks | `workspace.open_bots` |
| A channel's incoming webhook | New webhook… in the channel's menu | none |
| A webhook's format, and what a service sends to it | Edit format on the webhook's row in Settings > Bots & webhooks, or Custom in New webhook | none |
| The conversation list, or the drawer in a narrow window | Menu button in the top bar of a narrow window | `workspace.toggle_sidebar` |

Settings tabs, by group: You (Profile, Account & devices, Language & time, Security, Desktop,
Contacts); Messaging (Messages, Direct messages, Notifications, History, Emoji); Shortcuts &
automation (Keyboard & shortcuts, Commands, Macros, Pipelines); Tools & AI (Plugins, Assistant,
Agents); Workspace (Workspace, Moderation, Bots & webhooks); Instance (Instance moderation);
Advanced (State, Relay & identity, Plugin development), folded until opened; About. Some are
shown only to a role, a server feature or the desktop app, as the Settings page decides;
`src/shell/reachable.test.tsx` checks that every tab is listed for someone who may see it.

### Settings search

The field at the top of the Settings navigation (`settings.find`, **Find a setting**) finds a tab or
a section of a tab, such as Password under Security. It matches word by word: every typed word must
match the start of a word in the result's name, its tab's name or its keywords, so "notif sound"
works; a word of four letters or more also matches inside a word, and one of five or more forgives a
single typo. A result whose name is not what you typed says which keyword it matched, in the line
under it. Results are ranked best first, an exact name above a partial one and a tab above a
section, and at most 12 are listed. Arrow keys move through them, Enter opens the one marked, and
the page scrolls to a section and highlights it.

Choosing a section the page does not show, such as the identity-key backup on a device without
the key, opens its tab and says that the section is not shown here and appears only where it applies.

<kbd>Esc</kbd> in the field clears what you typed; with the field empty, <kbd>Esc</kbd> closes
Settings as everywhere else. <kbd>Ctrl+F</kbd> in Settings does not open message search but moves
to this field and selects its text (`workspace.search_in_channel` does this while Settings is the
page shown).
