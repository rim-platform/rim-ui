/**
 * The agents RIM knows how to start. RIM can install each one itself, from the source its
 * installer fixes; one the person installed themselves is started by its bare program name,
 * looked up on the computer's `PATH`.
 */

/** An agent RIM knows how to start. */
export interface AcpPreset {
  id: "claude-code" | "codex" | "gemini-cli" | "github-copilot" | "opencode" | "goose";
  name: string;
  /** The bare program name of one the person installed, looked up on the computer's `PATH`. */
  program: string;
  args: string[];
  /**
   * The arguments that run the program's own sign-in or setup in a terminal, used when the
   * agent names no way to sign in, or `null`.
   */
  setupArgs: string[] | null;
  /** How to sign in to it, for when RIM can't do it from the agent's own answer. */
  signIn: string;
  /** Whether RIM installs it as an npm package that runs on RIM's own Node.js. */
  runsOnNode: boolean;
  /** How it works with commands in the background, or `null` when RIM doesn't ask it to. */
  background: AgentBackground | null;
}

/** How an agent works with commands in the background. */
export interface AgentBackground {
  /** What its sessions are told about using the background, besides the person's prompts. */
  instructions: string;
  /** Whether it goes on by itself when a command ends; RIM tells it of the end otherwise. */
  continues: boolean;
}

/** The presets, in the order Settings shows them. */
export const ACP_PRESETS: readonly AcpPreset[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    program: "claude-agent-acp",
    args: [],
    setupArgs: null,
    signIn: "Sign in once: run claude in a terminal and log in.",
    runsOnNode: false,
    background: {
      instructions:
        "Run any command that you expect to take more than a few seconds in the background, then end your reply, so that the person can send you the next message while it runs. When the command ends, continue with its result.",
      continues: true,
    },
  },
  {
    id: "codex",
    name: "Codex",
    program: "codex-acp",
    args: [],
    setupArgs: null,
    signIn: "Sign in once: run codex login in a terminal, or set CODEX_API_KEY.",
    runsOnNode: true,
    background: {
      instructions:
        "When a command may take more than a few seconds, start it as a normal command with a short yield time and end your reply while it keeps running in its terminal session, so that the person can send you the next message. Never detach it yourself with &, nohup, setsid, disown or a similar way: the app shows the person only the commands that run in your own terminal sessions, and can stop only those.",
      continues: false,
    },
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    program: "gemini",
    args: ["--acp"],
    setupArgs: null,
    signIn: "Sign in once: run gemini in a terminal and log in.",
    runsOnNode: true,
    background: null,
  },
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    program: "copilot",
    args: ["--acp"],
    setupArgs: null,
    signIn: "Sign in once: run copilot in a terminal and use /login. Needs a GitHub Copilot plan.",
    runsOnNode: true,
    background: null,
  },
  {
    id: "opencode",
    name: "opencode",
    program: "opencode",
    args: ["acp"],
    setupArgs: ["auth", "login"],
    signIn: "Sign in once: run opencode auth login in a terminal.",
    runsOnNode: false,
    background: null,
  },
  {
    id: "goose",
    name: "Goose",
    program: "goose",
    args: ["acp"],
    setupArgs: ["configure"],
    signIn: "Set it up once: run goose configure in a terminal.",
    runsOnNode: false,
    background: null,
  },
];

/** @returns The preset with this id, or `undefined`. */
export function findPreset(id: string | null): AcpPreset | undefined {
  return id === null ? undefined : ACP_PRESETS.find((preset) => preset.id === id);
}

/**
 * The command line as the person reads it: the program and each argument, an argument with
 * spaces or quotes in double quotes.
 */
export function commandLine(program: string, args: readonly string[]): string {
  return [program, ...args]
    .map((part) => (part === "" || /[\s"'\\]/u.test(part) ? JSON.stringify(part) : part))
    .join(" ");
}
