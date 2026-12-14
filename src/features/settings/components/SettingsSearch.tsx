import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Search } from "lucide-react";
import { detectPlatform } from "../../../core/runtime/runtime";
import { useShellStore } from "../../../shell/state/useShellStore";
import { cn } from "../../../shared/ui/cn";
import { searchSettings, type SettingsSearchResult } from "../settingsSearch";
import { revealSettingsAnchor } from "../settingsReveal";
import { useSettingsSearchStore } from "../state/useSettingsSearchStore";
import type { SettingsTabEntry } from "../settingsTabs";

/** How long the note about a section that is not shown stays, in milliseconds. */
const MISSING_NOTE_MS = 8000;

/** "1 result" or "3 results". */
function countText(count: number): string {
  return count === 1 ? "1 result" : `${count} results`;
}

/** `label` with the given `[start, end)` ranges set in `<mark>`. */
function highlighted(label: string, ranges: readonly [number, number][]) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) parts.push(label.slice(at, start));
    parts.push(
      <mark key={start} className="bg-transparent font-semibold text-rim-text">
        {label.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  if (at < label.length) parts.push(label.slice(at));
  return parts;
}

/**
 * The search field at the top of Settings: lists the tabs and sections that match what is typed
 * and opens the one chosen.
 *
 * @param visibleTabs - The tabs the person is offered.
 */
export function SettingsSearch({ visibleTabs }: { visibleTabs: readonly SettingsTabEntry[] }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [missing, setMissing] = useState<string | null>(null);
  const missingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  const stopReveal = useRef<(() => void) | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const setMainSurface = useShellStore((s) => s.setMainSurface);
  const focusRequest = useSettingsSearchStore((s) => s.focusRequest);
  const seenRequest = useRef(focusRequest);
  const results = searchSettings(query, visibleTabs, detectPlatform() === "desktop");
  const hasQuery = query.trim().length > 0;
  const activeIndex = Math.min(active, Math.max(results.length - 1, 0));

  useEffect(() => {
    if (focusRequest === seenRequest.current) return;
    seenRequest.current = focusRequest;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  useEffect(
    () => () => {
      stopReveal.current?.();
      clearTimeout(missingTimer.current);
    },
    [],
  );

  useEffect(() => {
    listRef.current
      ?.querySelector(`#${CSS.escape(`${listId}-option-${activeIndex}`)}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, listId, query]);

  const open = (result: SettingsSearchResult) => {
    stopReveal.current?.();
    stopReveal.current = null;
    setMainSurface({ kind: "settings", tab: result.tab });
    clearTimeout(missingTimer.current);
    setMissing(null);
    if (result.anchorId) {
      stopReveal.current = revealSettingsAnchor(result.anchorId, () => {
        setMissing(result.label);
        missingTimer.current = setTimeout(() => setMissing(null), MISSING_NOTE_MS);
      });
    }
    setQuery("");
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && results.length > 0) {
      event.preventDefault();
      setActive((activeIndex + 1) % results.length);
    } else if (event.key === "ArrowUp" && results.length > 0) {
      event.preventDefault();
      setActive((activeIndex - 1 + results.length) % results.length);
    } else if (event.key === "Enter" && results[activeIndex]) {
      event.preventDefault();
      open(results[activeIndex]);
    } else if (event.key === "Escape" && hasQuery) {
      event.preventDefault();
      event.stopPropagation();
      setQuery("");
      setActive(0);
    }
  };

  const optionId = (index: number) => `${listId}-option-${index}`;

  return (
    <div className="px-1 pt-3 pb-1">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-rim-text-muted"
        />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={hasQuery}
          aria-autocomplete="list"
          aria-label="Search settings"
          data-owns-escape={hasQuery ? "" : undefined}
          aria-controls={listId}
          aria-activedescendant={results.length > 0 ? optionId(activeIndex) : undefined}
          placeholder="Search settings"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="w-full rounded-md border border-rim-line bg-rim-panel py-1.5 pr-2 pl-7 text-sm text-rim-text placeholder:text-rim-text-muted"
        />
      </div>
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label="Settings search results"
        hidden={!hasQuery}
      >
        {results.map((result, index) => (
          <li
            key={result.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === activeIndex}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => open(result)}
            className={cn(
              "cursor-pointer rounded-md px-3 py-1.5 text-sm text-rim-text",
              index === activeIndex ? "bg-rim-panel-soft" : "hover:bg-white/5",
            )}
          >
            <span className="block">{highlighted(result.label, result.labelMatches)}</span>
            <span className="block text-[13px] text-rim-text-muted">
              {result.context}
              {result.matchedKeyword && ` · matches “${result.matchedKeyword}”`}
            </span>
          </li>
        ))}
      </ul>
      {hasQuery && results.length === 0 && (
        <p role="status" className="px-3 py-2 text-[13px] text-rim-text-muted">
          No settings match
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {hasQuery && results.length > 0 ? countText(results.length) : ""}
      </p>
      {missing && (
        <p role="status" className="px-3 py-2 text-[13px] text-rim-text-muted">
          “{missing}” isn't shown here. It appears only where it applies, such as on the device that
          holds your identity key.
        </p>
      )}
    </div>
  );
}
