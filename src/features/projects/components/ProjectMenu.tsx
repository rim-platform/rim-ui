import { Check } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "../../../shared/ui/cn";
import { placePanel } from "../../../shared/ui/placePanel";
import { Z } from "../../../shared/ui/zIndex";
import { useShellStore } from "../../../shell/state/useShellStore";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useKeybindLabel } from "../../commands/hooks/useKeybindLabel";
import { NEW_PROJECT, SWITCH_PROJECT } from "../../commands/runtime/appCommands/projectCommandIds";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { useProjectsNews } from "../hooks/useProjectNews";
import { counted } from "../state/projectPlaces";
import { useProjectMenuStore } from "../state/useProjectMenuStore";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { keystrokeLabel } from "../../commands/runtime/keystrokeLabel";
import { detectOs } from "../../../core/runtime/runtime";

/** Gap between the viewport edge and the menu. */
const EDGE = 16;
/** Where the menu sits under the top bar when it has no control to hang under. */
const TOP_BAR_OFFSET = 56;
/** The menu's width, 22rem. */
const WIDTH_PX = 352;

/** One row of the menu: a project, or one of the two actions after the projects. */
type Row = { kind: "project"; project: Project } | { kind: "all" } | { kind: "new" };

/** The project menu, while it is open. */
export function ProjectMenuHost() {
  const open = useProjectMenuStore((s) => s.open);
  if (!open) return null;
  return <ProjectMenu />;
}

/**
 * A menu that finds a project by typing its name and opens it, with All projects and New project
 * after the matches. The open project is checked; a project with unread mentions says how many.
 */
function ProjectMenu() {
  const menu = useProjectMenuStore();
  const anchor = menu.open ? menu.anchor : null;
  const projects = useProjectsStore((s) => s.projects);
  const openId = useShellStore((s) => (s.mainSurface.kind === "project" ? s.mainSurface.id : null));
  const { newsOf } = useProjectsNews(projects);
  const keystroke = useKeybindLabel(SWITCH_PROJECT);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase();
    const shown = projects
      .map((project) => ({ project, name: showInvisibleCharacters(project.about.name) }))
      .filter(({ name }) => name.toLowerCase().includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ project }): Row => ({ kind: "project", project }));
    return [...shown, { kind: "all" }, { kind: "new" }];
  }, [projects, query]);
  const projectRows = rows.length - 2;
  const current = Math.min(active, rows.length - 1);

  useEffect(() => inputRef.current?.focus(), []);

  // A page opened by other means leaves the menu nothing to hang under.
  const surface = useShellStore((s) => s.mainSurface);
  const openedOn = useRef(surface);
  useEffect(() => {
    if (surface !== openedOn.current) useProjectMenuStore.getState().close();
  }, [surface]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const width = Math.min(WIDTH_PX, window.innerWidth - EDGE);
    panel.style.width = `${width}px`;
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      placePanel(panel, rect.left, rect.bottom + 4);
    } else {
      placePanel(panel, (window.innerWidth - width) / 2, TOP_BAR_OFFSET);
    }
  }, [anchor]);

  useEffect(() => {
    document.getElementById(optionId(current))?.scrollIntoView?.({ block: "nearest" });
    // optionId is derived from listId, which does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchor?.contains(target)) return;
      useProjectMenuStore.getState().close();
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [anchor]);

  /** Closes the menu and, when asked, puts focus back where it came from. */
  function close(restoreFocus: boolean) {
    const state = useProjectMenuStore.getState();
    const target = state.open ? state.returnFocus : null;
    state.close();
    if (restoreFocus && target?.isConnected) target.focus();
  }

  function choose(row: Row) {
    close(false);
    if (row.kind === "project") {
      useShellStore.getState().setMainSurface({ kind: "project", id: row.project.id });
    } else if (row.kind === "all") {
      useShellStore.getState().setMainSurface({ kind: "projects" });
    } else {
      void runCommandFromClick(NEW_PROJECT);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((current + 1) % rows.length);
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((current - 1 + rows.length) % rows.length);
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(rows.length - 1);
        break;
      case "Enter":
        e.preventDefault();
        choose(rows[current]);
        break;
      case "Escape":
      case "Tab":
        e.preventDefault();
        close(true);
        break;
    }
  }

  const rowProps = (index: number) => ({
    id: optionId(index),
    role: "option" as const,
    onMouseEnter: () => setActive(index),
    onClick: () => choose(rows[index]),
  });
  const rowClass = (index: number) =>
    cn(
      "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-rim-text",
      current === index && "bg-rim-accent/10",
    );

  return createPortal(
    <div
      ref={panelRef}
      role="presentation"
      data-owns-escape=""
      onKeyDown={onKeyDown}
      className="fixed rounded-lg border border-rim-line bg-rim-panel p-2 shadow-xl"
      style={{ zIndex: Z.DROPDOWN, top: TOP_BAR_OFFSET, left: 0, width: WIDTH_PX }}
    >
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Find a project"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={optionId(current)}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder="Find a project"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          className="min-w-0 flex-1 rounded-md border border-rim-line-strong bg-rim-void px-2 py-1.5 text-sm text-rim-text placeholder:text-rim-text-faint focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        />
        {keystroke && (
          <span aria-hidden className="shrink-0 text-xs text-rim-text-muted">
            {detectOs() === "macos" ? keystrokeLabel(keystroke) : keystroke.split("+").join(" ")}
          </span>
        )}
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label="Projects"
        className="mt-2 max-h-[60vh] overflow-y-auto"
      >
        {projectRows === 0 && (
          <p className="px-2 py-1.5 text-sm text-rim-text-muted">No project matches.</p>
        )}
        {rows.slice(0, projectRows).map((row, index) => {
          if (row.kind !== "project") return null;
          const { project } = row;
          const current = project.id === openId;
          const mentions = newsOf(project).mentionCount;
          return (
            <div
              key={project.id}
              {...rowProps(index)}
              aria-selected={current}
              className={rowClass(index)}
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                {current && <Check aria-hidden className="h-4 w-4 text-rim-accent" />}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {showInvisibleCharacters(project.about.name)}
              </span>
              {mentions > 0 && (
                <span className="shrink-0 text-xs text-rim-warm">
                  {counted(mentions, "mention")}
                </span>
              )}
            </div>
          );
        })}
        <div aria-hidden className="mx-1 my-1 h-px bg-rim-line" />
        <div {...rowProps(projectRows)} aria-selected={false} className={rowClass(projectRows)}>
          <span className="w-4 shrink-0" />
          All projects
        </div>
        <div
          {...rowProps(projectRows + 1)}
          aria-selected={false}
          className={rowClass(projectRows + 1)}
        >
          <span className="w-4 shrink-0" />
          New project…
        </div>
      </div>
    </div>,
    document.body,
  );
}
