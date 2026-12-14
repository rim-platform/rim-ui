/**
 * The start of a brief as plain text for one line: its first non-empty line without markdown
 * marks, links kept as their text.
 *
 * @returns The line, or `""` when the brief has no text.
 */
export function briefStart(markdown: string): string {
  const line = markdown.split(/\r?\n/u).find((candidate) => candidate.trim() !== "") ?? "";
  return line
    .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|>\s*)/u, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/`+/gu, "")
    .replace(/\*+/gu, "")
    .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}
