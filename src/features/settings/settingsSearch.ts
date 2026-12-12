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
}

/** Lowercases `text` and drops accents, so a query matches however it is typed. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function matches(query: string, texts: readonly string[]): boolean {
  return texts.some((text) => fold(text).includes(query));
}

/**
 * The tabs and sections whose label or keywords contain `query`, tabs first, each in display
 * order, limited to the tabs a person is offered.
 *
 * @param query - What was typed; an empty or blank query finds nothing.
 * @param visibleTabs - The tabs offered now, as `visibleSettingsTabs` returns them.
 */
export function searchSettings(
  query: string,
  visibleTabs: readonly SettingsTabEntry[],
): SettingsSearchResult[] {
  const needle = fold(query.trim());
  if (!needle) return [];
  const offered = new Map(visibleTabs.map((tab) => [tab.key, tab]));
  const tabResults: SettingsSearchResult[] = visibleTabs
    .filter((tab) => matches(needle, [tab.label, ...(tab.keywords ?? [])]))
    .map((tab) => ({
      kind: "tab",
      id: tab.key,
      label: tab.label,
      tab: tab.key,
      context: tab.group,
    }));
  const sectionResults: SettingsSearchResult[] = [];
  for (const anchor of SETTINGS_ANCHORS) {
    const tab = offered.get(listedSettingsTab(anchor.tab));
    if (!tab) continue;
    if (!matches(needle, [anchor.label, tab.label, ...(anchor.keywords ?? [])])) continue;
    sectionResults.push({
      kind: "section",
      id: anchor.id,
      label: anchor.label,
      tab: anchor.tab,
      context: tab.label,
      anchorId: anchor.id,
    });
  }
  return [...tabResults, ...sectionResults].slice(0, SETTINGS_SEARCH_LIMIT);
}
