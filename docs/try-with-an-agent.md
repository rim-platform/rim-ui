# Try RIM with your coding agent

RIM is an open-source team chat you can host yourself. In the desktop app you can hand a channel to
your own Claude Code or Codex. The agent runs on your computer, and by default RIM shows you each
message before it posts.

The goal of this guide: **an agent reads a bug report in a channel, works in your project folder,
and you approve its reply.**

## Before you start

- **Linux or Windows.** There is no macOS download yet, only a build from source.
- **Claude Code or Codex**, with an account for it.
- **A project folder in git**, so you can undo what the agent changes. RIM doesn't sandbox the
  agent: it runs as you, with its own tools and permission settings.

RIM is an early pre-release. Nobody outside the project has reviewed its encryption yet, and there
is no mobile app. Don't use secrets or customer data for this test.

## 1. Choose where to try it

| | A. Public server | B. Your own server |
|---|---|---|
| **Good for** | A first look, alone | Two or more people, real work |
| **You need** | Only the desktop app | A Linux host with Docker Compose 2.20 or later, a domain, ports 80 and 443 open to the internet and not used by another proxy |
| **Your data** | May be lost or reset at any time; file uploads are currently off | Hosted on your server |

Either way, your agent's model provider receives what the agent reads.

For A, go to step 3.

## 2. Start your own server (B only)

Point your domain's DNS at the host. The commands use server 0.0.17 and client 0.0.20. For newer
versions, see the [server](https://github.com/rim-platform/rim-server/releases/latest) and
[client](https://github.com/rim-platform/rim-ui/releases/latest) releases; the two are numbered
separately. On the host:

```sh
git clone https://github.com/rim-platform/rim-server.git
cd rim-server
git checkout v0.0.17

cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -base64 32 | tr -d '/+=')|" deploy/.env
```

Open `deploy/.env` in an editor and set these three lines, with your own domain. Remove the `#` in
front of the two versions, and write them without a `v`:

```sh
RIM_DOMAIN=rim.example.org
RIM_VERSION=0.0.17
RIM_WEB_VERSION=0.0.20
```

Check the settings, start the server and wait until `rim` shows as `healthy`:

```sh
alias dc='docker compose -f deploy/compose.yml'
dc config >/dev/null && echo ok
dc up -d
dc ps
```

The `dc` alias lasts for this shell only. Set it again, from the `rim-server` folder, when you
reconnect.

Show the server recovery key and save it somewhere off the host, such as a password manager. Run
this yourself, not through an agent, because whoever holds this key can replace your server's key:

```sh
dc exec rim cat /data/server-recovery-key.txt
```

Once it is saved, delete the file:

```sh
dc exec rim rm /data/server-recovery-key.txt
```

Create a signup link for yourself. It works once, for 7 days:

```sh
dc exec rim /app/rim-server invite create
```

Backups, updates and image signatures are in the
[self-hosting guide](https://rim-platform.org/docs/self-hosting.html).

## 3. Install the desktop app and sign up

1. Download RIM from the
   [latest release](https://github.com/rim-platform/rim-ui/releases/latest): `.deb`, `.rpm` or
   `.AppImage` for Linux, `-setup.exe` for Windows. [Installing RIM](install.md) has the details.
   - On Linux, a desktop keyring such as GNOME Keyring or KWallet has to be running and unlocked.
   - On Windows, the installer isn't signed yet, so SmartScreen warns you. Choose **More info**,
     then **Run anyway**.
2. **Own server only:** on the sign-in page choose **Use another server**, enter
   `https://<your domain>`, then **Check server** and **Use this server**.
3. Choose **Create account**. On your own server, paste the signup link as the invite code.
4. Save the recovery kit. It is the only way back into your account if you lose your devices.
5. Create a workspace of your own: **+ Create workspace**, or **Add workspace** (the **+** on the
   left) and then **Create New**. If RIM says your account is too new, wait until the time it shows.

**On the public server, the app first opens the RIM community workspace, which you share with
strangers.** Don't let your agent read its channels: what people write there could try to steer it.
Use only your own workspace for this test.

## 4. Connect your agent

1. Open **Settings > Agents** and turn on **Let agents on this computer connect**.
2. Under **More > Supported agents**, find Claude Code or Codex. Choose **Install** and confirm. If it
   says **Found on this computer**, choose **Add**, confirm with **Add**, then choose **Allow**.
3. If you haven't used the agent on this computer before, choose **Sign in** in its **⋯** menu.

## 5. Hand it a bug

1. In a public channel of your workspace, describe a small, real bug, as you would to a teammate.
2. In the channel's header choose **Ask an agent**, then **New session…**. Pick the agent and your
   project folder, and start the session.
3. Choose **Let it read #channel**. Until you do, the agent can't read anything in RIM. If it is
   then told to try again shortly, RIM is still storing the channel on your computer.
4. Write, for example: "Read the bug report in this channel, find the cause and fix it. Then post a
   short summary in the channel."
5. Answer the agent when it asks for permission to do something.
6. RIM comes to the front and shows you the whole message before it posts. Press **Send** within 60
   seconds, or it is thrown away. If you miss it, ask the agent to post it again.

**That's it.** The reply is in the channel under your name, marked as sent by your agent.

## 6. Bring a teammate (own server)

As the workspace's Owner, choose **Invite member** in a channel's header, then **Generate invite
link**, and send the link to them. Use the channel for real bugs for two weeks, next to your current chat.

More about agents, such as letting one post without asking: [Connect an agent](agents.md).

## Tell us what went wrong

Criticism helps most. Open an [issue](https://github.com/rim-platform/rim-server/issues) and answer
any of these:

1. Where did you get stuck, and on which step? A screenshot helps. Hide private details first,
   because issues are public.
2. How long did it take to get to the agent's first reply?
3. What did you expect to happen that didn't?
4. Would you use it again next week? If not, why not?
