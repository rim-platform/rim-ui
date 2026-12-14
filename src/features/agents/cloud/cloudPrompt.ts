/**
 * The text a cloud agent is sent: the person's instruction, then the quoted messages as they
 * were written. Also the small text helpers the cloud agent screens share.
 */

/** A message quoted in a cloud task, as it will be written into the text. */
export interface QuotedMessage {
  id: string;
  /** The author's name as RIM shows it. */
  author: string;
  /** When it was sent, ISO 8601. */
  sentAt: string;
  /** The message's text, with mentions written as `@name`. */
  text: string;
}

/** The longest first line kept of a task's text. */
const FIRST_LINE_LENGTH = 120;

/** A number written with two digits. */
function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * A moment as `YYYY-MM-DD HH:mm` in this computer's time zone.
 *
 * @param iso - An ISO 8601 time.
 * @returns The local date and time, or `iso` itself when it is not a time.
 */
export function localStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

/**
 * The text a cloud agent receives: the instruction, trimmed, and when messages are quoted, a
 * blank line, where they come from, and each message, oldest first, after a blank line as
 * `<author>, <YYYY-MM-DD HH:mm>:` and its text on the next line. No text is changed.
 *
 * @param input.workspaceName - The workspace's name, or `null` to leave it out.
 * @param input.channelName - The channel's name without the "#", or `null` with no channel.
 */
export function buildCloudPrompt(input: {
  instruction: string;
  workspaceName: string | null;
  channelName: string | null;
  messages: readonly QuotedMessage[];
}): string {
  const instruction = input.instruction.trim();
  if (input.messages.length === 0) return instruction;
  const channel = input.channelName === null ? "the channel" : `#${input.channelName}`;
  const source =
    input.workspaceName === null
      ? `From ${channel}:`
      : `From ${channel} in ${input.workspaceName}:`;
  const quoted = input.messages.map(
    (message) => `\n\n${message.author}, ${localStamp(message.sentAt)}:\n${message.text}`,
  );
  return `${instruction}\n\n${source}${quoted.join("")}`;
}

/**
 * The first line of `text` with words in it, trimmed, cut to 120 characters with an ellipsis.
 *
 * @returns The line, or `""` when `text` has none.
 */
export function firstLine(text: string): string {
  const line =
    text
      .split(/\r?\n/u)
      .map((item) => item.trim())
      .find((item) => item !== "") ?? "";
  const characters = Array.from(line);
  return characters.length > FIRST_LINE_LENGTH
    ? `${characters.slice(0, FIRST_LINE_LENGTH - 1).join("")}…`
    : line;
}

/** A GitHub account or organization name, as GitHub allows it. */
const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/u;

/** A GitHub repository name, as GitHub allows it. */
const REPO = /^[A-Za-z0-9._-]{1,100}$/u;

/** A repository's address on github.com, with or without `.git`. */
const GITHUB_URL = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/u;

/**
 * Reads a repository as the person wrote it: `owner/repo`, or its `https://github.com/` address
 * with or without `.git`.
 *
 * @returns The owner and the repository, or `null` when either breaks GitHub's naming rules.
 */
export function parseRepository(value: string): { owner: string; repo: string } | null {
  const trimmed = value.trim();
  const fromUrl = GITHUB_URL.exec(trimmed);
  const parts = fromUrl ? [fromUrl[1], fromUrl[2]] : trimmed.split("/");
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!OWNER.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") return null;
  return { owner, repo };
}

/** The company that receives the text for a provider. */
export function providerName(provider: "github" | "claude"): "GitHub" | "Anthropic" {
  return provider === "github" ? "GitHub" : "Anthropic";
}

/** A routine's API trigger URL, as the desktop app accepts it. */
const TRIGGER_URL =
  /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]{1,100}\/fire$/u;

/** Whether `url` is a routine's API trigger URL, as the desktop app accepts it. */
export function isTriggerUrl(url: string): boolean {
  return TRIGGER_URL.test(url.trim());
}

/** What the trigger URL field says when the URL isn't one. */
export const TRIGGER_URL_ERROR = "Paste the trigger URL from the routine's API trigger.";
