/** Work that runs in the background of an agent session, and what RIM says of it. */

import type { TranscriptItem } from "./agentSession";

/** A command, or other work, that runs in the background of a session now. */
export interface BackgroundTask {
  /** The agent's id of it. */
  id: string;
  /** What the agent calls it; {@link backgroundTaskText} gives the words to show. */
  name: string;
  /** Whether it is a command, rather than other work of the agent. */
  isCommand: boolean;
  /** The tool call that started it, or `null`. */
  toolCallId: string | null;
  /** When RIM heard of it, in milliseconds since the epoch. */
  startedAt: number;
  /** Whether the agent can stop it. */
  canStop: boolean;
  /** Whether it was asked to stop and the agent has not answered yet. */
  stopping: boolean;
}

/** A command in the background that ended by itself. */
export interface EndedCommand {
  /** The command as {@link backgroundTaskText} gives it. */
  command: string;
  failed: boolean;
}

/** The most characters of a command shown. */
const COMMAND_LENGTH = 200;

/** What work the agent gave no name is called. */
const UNNAMED = "Background work";

/** `text` with its lines joined into one, cut to {@link COMMAND_LENGTH} characters. */
function oneLine(text: string): string {
  const line = text
    .split(/[\r\n\u{2028}\u{2029}]/u)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" ");
  // Twice the limit holds every character that can show, each of one or two units.
  const characters = Array.from(line.slice(0, 2 * COMMAND_LENGTH + 2));
  return characters.length > COMMAND_LENGTH
    ? `${characters.slice(0, COMMAND_LENGTH - 1).join("")}…`
    : line;
}

/**
 * What a background task is called: a command by the title of its tool call when the transcript
 * has it, else by the task's name; other work by its name. It is the agent's text, on one line.
 */
export function backgroundTaskText(
  task: Pick<BackgroundTask, "name" | "isCommand" | "toolCallId">,
  transcript: readonly TranscriptItem[],
): string {
  const name = oneLine(task.name);
  const item =
    task.toolCallId === null
      ? undefined
      : transcript.find(
          (entry) => entry.kind === "tool_call" && entry.call.toolCallId === task.toolCallId,
        );
  const title = item?.kind === "tool_call" ? oneLine(item.call.title) : "";
  return (task.isCommand ? title || name : name || title) || UNNAMED;
}

/** What the transcript says when background work ended by itself. */
export function endedNotice(text: string, isCommand: boolean, failed: boolean): string {
  return `${isCommand ? `\`${text}\`` : text} ${failed ? "failed" : "finished"}.`;
}

/** How every prompt RIM sends of its own about ended commands begins. */
const FROM_RIM = "A message from RIM, the app you run in, not from the person: ";

/** The prompt that tells an agent which of its background commands ended. */
export function endedCommandsPrompt(ended: readonly EndedCommand[]): string {
  const said = ended.map(
    ({ command, failed }) =>
      `\`${command.replace(/`/gu, "")}\`${ended.length === 1 ? " you started in the background" : ""} has ${failed ? "failed" : "finished"}`,
  );
  if (said.length === 1) {
    return `${FROM_RIM}the command ${said[0]}. Go on with its result if you were waiting for it; otherwise answer in one short sentence.`;
  }
  return `${FROM_RIM}commands you started in the background have ended: ${said.join(", ")}. Go on with their results if you were waiting for them; otherwise answer in one short sentence.`;
}

/** Whether a replayed prompt is one {@link endedCommandsPrompt} made. */
export function isEndedCommandsPrompt(text: string): boolean {
  return text.startsWith(FROM_RIM);
}

/** What the transcript shows for a replayed prompt of RIM's own. */
export function toldOfEndNotice(agentName: string): string {
  return `RIM told ${agentName} that a background command ended.`;
}

/** The most names {@link backgroundStopText} lists. */
const NAMES_LISTED = 3;

/** How many run in the background: "1 command", "2 commands", or "2 in background" with other work. */
export function backgroundCount(tasks: readonly Pick<BackgroundTask, "isCommand">[]): string {
  if (tasks.some((task) => !task.isCommand)) return `${tasks.length} in background`;
  return `${tasks.length} ${tasks.length === 1 ? "command" : "commands"}`;
}

/**
 * What stopping a session does to what runs in its background, for the question that asks first.
 *
 * @returns The sentence, with names as the agent gave them, or `null` when nothing runs there.
 */
export function backgroundStopText(
  tasks: readonly BackgroundTask[],
  transcript: readonly TranscriptItem[],
): string | null {
  if (tasks.length === 0) return null;
  const names = tasks.slice(0, NAMES_LISTED).map((task) => backgroundTaskText(task, transcript));
  const more = tasks.length - names.length;
  const noun = tasks.every((task) => task.isCommand) ? "command" : "task";
  const one = tasks.length === 1;
  return `${tasks.length} ${noun}${one ? "" : "s"} still ${one ? "runs" : "run"} in the background and ${one ? "stops" : "stop"} with it: ${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`;
}
