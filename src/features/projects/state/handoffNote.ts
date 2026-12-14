import type { HandoffNote } from "./useProjectsStore";

/** The three parts of a handoff note. */
export type HandoffNoteFields = Pick<HandoffNote, "done" | "open" | "next">;

/** Which part of a note a field is. */
export type NoteField = keyof HandoffNoteFields;

/** The longest text a field of a note keeps. */
export const NOTE_FIELD_LENGTH = 2000;

/** A note with nothing in it. */
export const EMPTY_NOTE_FIELDS: HandoffNoteFields = { done: "", open: "", next: "" };

/** The fields of a note in the order they are shown, with their labels. */
export const NOTE_FIELDS: readonly { key: NoteField; label: string }[] = [
  { key: "done", label: "Done" },
  { key: "open", label: "Open" },
  { key: "next", label: "Next" },
];

/** What Wrap up asks the agent of a project session. */
export const WRAP_UP_PROMPT =
  'Wrap up: write a short handoff note about this session. Answer with three lines that start with "Done:", "Open:" and "Next:": what is done, what is still open, and what comes next. Leave the text after a label empty when there is nothing to say.';

/** What the draft panel says when the agent gave no answer to Wrap up. */
export function noAnswerSentence(agentName: string): string {
  return `${agentName} didn't answer. Write the note yourself, or try Wrap up again.`;
}

/** Whether `text`, as the person would send it, is the Wrap up request unchanged. */
export function isWrapUpPrompt(text: string): boolean {
  return text.trim() === WRAP_UP_PROMPT;
}

/** Whether every field of a note is empty or only whitespace. */
export function isEmptyNote(fields: HandoffNoteFields): boolean {
  return NOTE_FIELDS.every(({ key }) => fields[key].trim() === "");
}

/** A note's fields trimmed, each cut to {@link NOTE_FIELD_LENGTH} characters. */
export function cleanNoteFields(fields: HandoffNoteFields): HandoffNoteFields {
  const cut = (text: string) => text.trim().slice(0, NOTE_FIELD_LENGTH);
  return { done: cut(fields.done), open: cut(fields.open), next: cut(fields.next) };
}

/** The fields of `note` that have text, in the order Done, Open, Next. */
export function noteFieldsShown(
  note: HandoffNoteFields,
): { key: NoteField; label: string; text: string }[] {
  return NOTE_FIELDS.filter(({ key }) => note[key].trim() !== "").map(({ key, label }) => ({
    key,
    label,
    text: note[key],
  }));
}

/**
 * The one field that stands for a note in a list: Next, else Open, else Done.
 *
 * @returns Its label and text, or `null` when the note is empty.
 */
export function noteHeadline(note: HandoffNoteFields): { label: string; text: string } | null {
  for (const key of ["next", "open", "done"] as const) {
    if (note[key].trim() !== "") {
      return { label: NOTE_FIELDS.find((field) => field.key === key)!.label, text: note[key] };
    }
  }
  return null;
}

/**
 * A line that starts a field: the label, case-insensitive, after an optional heading mark and
 * list bullet, inside optional bold marks, then an optional colon and the start of the text.
 */
const LABEL_LINE =
  /^\s*(#{1,6}\s+)?(?:[-*+]\s+)?(\*\*|__)?(done|open|next)(\*\*|__)?\s*(:)?\s*(\*\*|__)?(.*)$/iu;

/** The field a line starts and the text on the line after its label, or `null`. */
function labelOf(line: string): { key: NoteField; rest: string } | null {
  const match = LABEL_LINE.exec(line);
  if (!match) return null;
  const [, heading, openBold, label, closeBold, colon, boldAfterColon, after] = match;
  let rest = after.trim();
  // A bold mark opened before the label and closed only after the text, as in "**Done: text**".
  if (openBold && !closeBold && !boldAfterColon && rest.endsWith(openBold)) {
    rest = rest.slice(0, -openBold.length).trim();
  }
  const alone = rest === "" && (heading !== undefined || (openBold !== undefined && !!closeBold));
  if (colon === undefined && !alone) return null;
  return { key: label.toLowerCase() as NoteField, rest };
}

/**
 * Reads an agent's answer to Wrap up as the fields of a note. A field starts at a line that begins
 * with its label, `Done`, `Open` or `Next`, followed by a colon or alone as a heading, and runs to
 * the next such line; a label given twice adds to its field. An answer without any label goes
 * whole into Done.
 *
 * @param text - The agent's answer.
 * @returns The fields, each trimmed and cut to {@link NOTE_FIELD_LENGTH} characters.
 */
export function parseHandoffDraft(text: string): HandoffNoteFields {
  const parts: Record<NoteField, string[]> = { done: [], open: [], next: [] };
  let current: NoteField | null = null;
  for (const line of text.split(/\r?\n/u)) {
    const label = labelOf(line);
    if (label) {
      current = label.key;
      if (parts[current].length > 0) parts[current].push("");
      parts[current].push(label.rest);
    } else if (current !== null) {
      parts[current].push(line);
    }
  }
  if (current === null) return cleanNoteFields({ ...EMPTY_NOTE_FIELDS, done: text });
  return cleanNoteFields({
    done: parts.done.join("\n"),
    open: parts.open.join("\n"),
    next: parts.next.join("\n"),
  });
}
