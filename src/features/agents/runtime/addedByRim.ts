/** Where the part RIM adds to a prompt starts. */
const ADDED_BY_RIM = "\n\nFrom RIM, for the ";

/**
 * A prompt with what RIM adds to it for a team: the sender's words, a blank line, a line naming
 * the team, then the added lines.
 *
 * @param text - What the sender wrote.
 * @param teamName - The team's name.
 * @param added - What RIM adds.
 * @returns The whole prompt.
 */
export function addedByRim(text: string, teamName: string, added: string): string {
  return `${text}${ADDED_BY_RIM}${teamName} team:\n${added}`;
}

/**
 * A prompt split into the sender's own words and the part RIM added after them, which starts at
 * the last {@link ADDED_BY_RIM}, so a sender can't pass their own words off as RIM's.
 *
 * @returns The sender's words and the added lines after the first, or `null` added lines when RIM
 *   added nothing.
 */
export function splitAddedByRim(text: string): { own: string; added: string | null } {
  const at = text.lastIndexOf(ADDED_BY_RIM);
  if (at === -1) return { own: text, added: null };
  const rest = text.slice(at + 2);
  const lineEnd = rest.indexOf("\n");
  return { own: text.slice(0, at), added: lineEnd === -1 ? "" : rest.slice(lineEnd + 1) };
}

/**
 * Whether `text` is written as a command of an agent program, a slash and its name, which needs a
 * prompt of its own.
 */
export function isAgentCommand(text: string): boolean {
  return /^\/[\w:.-]+(?:\s|$)/u.test(text.trim());
}

/**
 * The prompt a team's lead gets with a task: the task, then the team's instructions as added by
 * RIM.
 *
 * @param task - What the person wrote.
 * @param teamName - The lead's team.
 * @param instructions - The instructions to add.
 * @returns The task as given when the instructions are blank or the task is a command.
 */
export function leadPrompt(task: string, teamName: string, instructions: string): string {
  const added = instructions.trim();
  return added === "" || isAgentCommand(task) ? task : addedByRim(task, teamName, added);
}
