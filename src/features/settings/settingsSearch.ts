import { SETTINGS_ANCHORS } from "./settingsAnchors";
import { listedSettingsTab, type SettingsTab, type SettingsTabEntry } from "./settingsTabs";

/** The most results the Settings search lists. */
export const SETTINGS_SEARCH_LIMIT = 12;

/** One result of the Settings search: a tab, or a section of a tab. */
export interface SettingsSearchResult {
  kind: "tab" | "section";
  /** The tab entry's key, or the section's anchor id. */
  id: string;
  label: string;
  tab: SettingsTab;
  /** The tab's label for a section, the tab's group for a tab. */
  context: string;
  /** The anchor to scroll to, for a section. */
  anchorId?: string;
  /** The `[start, end)` ranges of `label` the query matched, in order and not overlapping. */
  labelMatches: [number, number][];
  /** The keyword the result matched through when neither its label nor its tab did. */
  matchedKeyword?: string;
}

type FieldKind = "label" | "tabLabel" | "keyword";

interface Field {
  kind: FieldKind;
  text: string;
}

interface Word {
  start: number;
  folded: string;
}

interface Best {
  score: number;
  field: Field;
  inside: boolean;
  range?: [number, number];
}

interface Scored {
  score: number;
  labelMatches: [number, number][];
  matchedKeyword?: string;
}

const STOP_WORDS = new Set(["a", "an", "the", "to", "of", "and", "my", "in", "on", "for"]);

/** Lowercases `text` and drops accents, so a query matches however it is typed. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** The words of `text` with their positions in it; `&`, `+` and punctuation separate words. */
function words(text: string): Word[] {
  return [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({
    start: m.index,
    folded: fold(m[0]),
  }));
}

/** Whether `a` and `b` differ by at most one insert, delete, substitution or neighbour swap. */
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return true;
  const restA = a.slice(i);
  const restB = b.slice(i);
  if (restA.length === restB.length) {
    if (restA.slice(1) === restB.slice(1)) return true;
    return restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2);
  }
  return restA.length > restB.length ? restA.slice(1) === restB : restA === restB.slice(1);
}

interface WordMatch {
  score: number;
  /** The folded range matched in the field word, when it is not a typo. */
  range?: [number, number];
  /** Whether the query only matched inside the word, not at its start or as a typo of it. */
  inside?: boolean;
}

/** How well the query word `q` matches the field word `w`, or null. */
function matchWord(q: string, w: string, kind: FieldKind, labelStart: boolean): WordMatch | null {
  const strong = kind === "label" ? 3 : 2;
  if (w.startsWith(q)) return { score: strong + (labelStart ? 1 : 0), range: [0, q.length] };
  if (q.length >= 4) {
    const at = w.indexOf(q);
    if (at >= 0) return { score: 1, range: [at, at + q.length], inside: true };
  }
  if (
    q.length >= 5 &&
    [q.length - 1, q.length, q.length + 1].some(
      (length) => withinOneEdit(q, w) || withinOneEdit(q, w.slice(0, length)),
    )
  ) {
    return { score: kind === "label" ? 0.75 : 0.5 };
  }
  return null;
}

/** Scores one candidate against the query words, or null when a word matches nothing. */
function score(
  queryWords: readonly string[],
  fullQuery: string,
  fields: readonly Field[],
): Scored | null {
  const parsed = fields.map((field) => ({ field, words: words(field.text) }));
  let total = 0;
  const ranges: [number, number][] = [];
  let labelOrTabMatched = false;
  let keyword: string | undefined;
  for (const q of queryWords) {
    let best: Best | null = null;
    for (const { field, words: fieldWords } of parsed) {
      fieldWords.forEach((word, index) => {
        const labelStart = field.kind === "label" && index === 0;
        const m = matchWord(q, word.folded, field.kind, labelStart);
        if (!m) return;
        const better = !best || m.score > best.score;
        if (!better) return;
        best = {
          score: m.score,
          field,
          inside: m.inside === true,
          range: m.range && [word.start + m.range[0], word.start + m.range[1]],
        };
      });
    }
    if (!best) return null;
    const found = best as Best;
    total += found.score;
    if (found.field.kind === "keyword") {
      if (!found.inside) keyword ??= found.field.text;
    } else labelOrTabMatched = true;
    if (found.field.kind === "label" && found.range) ranges.push(found.range);
  }
  const label = fields.find((field) => field.kind === "label");
  if (label && fold(label.text) === fullQuery) total += 5;
  return {
    score: total,
    labelMatches: mergeRanges(ranges),
    matchedKeyword: labelOrTabMatched ? undefined : keyword,
  };
}

function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

/** The words of a typed query, without the stop words unless nothing else is left. */
function queryWords(query: string): string[] {
  const all = words(query).map((word) => word.folded);
  const useful = all.filter((word) => !STOP_WORDS.has(word));
  return useful.length > 0 ? useful : all;
}

/**
 * The tabs and sections whose label or keywords match every word of `query`, best match first,
 * then tabs before sections, then in display order, limited to the tabs a person is offered.
 *
 * @param query - What was typed; an empty or blank query finds nothing.
 * @param visibleTabs - The tabs offered now, as `visibleSettingsTabs` returns them.
 * @param desktop - Whether this is the desktop app; sections only it has are left out otherwise.
 */
export function searchSettings(
  query: string,
  visibleTabs: readonly SettingsTabEntry[],
  desktop = true,
): SettingsSearchResult[] {
  const wordsTyped = queryWords(query);
  if (wordsTyped.length === 0) return [];
  const fullQuery = fold(query.trim());
  const offered = new Map(visibleTabs.map((tab) => [tab.key, tab]));
  const found: { result: SettingsSearchResult; score: number; order: number }[] = [];
  let order = 0;
  for (const tab of visibleTabs) {
    const scored = score(wordsTyped, fullQuery, [
      { kind: "label", text: tab.label },
      ...(tab.keywords ?? []).map((text) => ({ kind: "keyword" as const, text })),
    ]);
    order += 1;
    if (!scored) continue;
    found.push({
      score: scored.score,
      order,
      result: {
        kind: "tab",
        id: tab.key,
        label: tab.label,
        tab: tab.key,
        context: tab.group,
        labelMatches: scored.labelMatches,
        ...(scored.matchedKeyword ? { matchedKeyword: scored.matchedKeyword } : {}),
      },
    });
  }
  for (const anchor of SETTINGS_ANCHORS) {
    order += 1;
    const tab = offered.get(listedSettingsTab(anchor.tab));
    if (!tab || (anchor.desktopOnly && !desktop)) continue;
    const scored = score(wordsTyped, fullQuery, [
      { kind: "label", text: anchor.label },
      { kind: "tabLabel", text: tab.label },
      ...(anchor.keywords ?? []).map((text) => ({ kind: "keyword" as const, text })),
    ]);
    if (!scored) continue;
    found.push({
      score: scored.score,
      order,
      result: {
        kind: "section",
        id: anchor.id,
        label: anchor.label,
        tab: anchor.tab,
        context: tab.label,
        anchorId: anchor.id,
        labelMatches: scored.labelMatches,
        ...(scored.matchedKeyword ? { matchedKeyword: scored.matchedKeyword } : {}),
      },
    });
  }
  found.sort(
    (a, b) =>
      b.score - a.score ||
      Number(a.result.kind === "section") - Number(b.result.kind === "section") ||
      a.order - b.order,
  );
  return found.slice(0, SETTINGS_SEARCH_LIMIT).map((entry) => entry.result);
}
