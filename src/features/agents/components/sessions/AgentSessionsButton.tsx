import { useEffect, useId, useRef, type KeyboardEvent, type RefObject } from "react";
import { SquareTerminal } from "lucide-react";

import { cn } from "../../../../shared/ui/cn";
import { HoverTooltip } from "../../../../shared/ui/HoverTooltip";
import { isElement } from "../../../../shared/utils/realm";
import { closeOnEscape } from "../../../../shell/hooks/overlayEscape";
import { useOverlayFocus } from "../../../../shell/hooks/useOverlayFocus";
import { shownSessionKey, useShellStore } from "../../../../shell/state/useShellStore";
import { agentAvailable } from "../../../agent/agentAvailability";
import { useBoundKeystroke } from "../../../commands/hooks/useBoundKeystroke";
import { TOGGLE_AGENT_SESSION } from "../../../commands/runtime/appCommands/agentCommandIds";
import { useSwitchTarget } from "../../runtime/sessionSwitch";
import { useAgentProgramsStore } from "../../state/useAgentProgramsStore";
import { useAgentSessionsMenuStore } from "../../state/useAgentSessionsMenuStore";
import { AgentSessionList } from "./AgentSessionList";
import { AgentSessionsTooltip } from "./AgentSessionsTooltip";
import { useAgentSessionRows, type AgentSessionRows } from "./useAgentSessionRows";

/**
 * The button's accessible name: how many sessions wait for the person, else how many work.
 *
 * @param sessions - The sessions' counts.
 */
function agentSessionsButtonLabel({
  waiting,
  working,
}: Pick<AgentSessionRows, "waiting" | "working">): string {
  if (waiting > 0) return `Agent sessions, ${waiting} ${waiting === 1 ? "needs" : "need"} you`;
  if (working > 0) return `Agent sessions, ${working} working`;
  return "Agent sessions";
}

/**
 * The top bar's Agent sessions button, in the desktop app once an agent program is added: the
 * number of sessions waiting for the person, or a dot while one works, and a menu of the
 * sessions under the bar. It is highlighted while the menu is open and on a session's page. The
 * bar must be positioned.
 */
export function AgentSessionsButton() {
  const hasPrograms = useAgentProgramsStore((s) => s.profiles.length > 0);
  if (!agentAvailable() || !hasPrograms) return null;
  return <SessionsButton />;
}

function SessionsButton() {
  const sessions = useAgentSessionRows({ allRunning: true });
  const open = useAgentSessionsMenuStore((s) => s.open);
  const setOpen = useAgentSessionsMenuStore((s) => s.setOpen);
  const onSessionPage = useShellStore((s) => shownSessionKey(s) !== null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { waiting, working } = sessions;

  // The menu closes when the page changes, when zen mode hides the bar, and with the button.
  useEffect(() => {
    const close = () => useAgentSessionsMenuStore.getState().setOpen(false);
    const stop = useShellStore.subscribe((state, previous) => {
      if (state.mainSurface !== previous.mainSurface || (state.zenMode && !previous.zenMode)) {
        close();
      }
    });
    return () => {
      stop();
      close();
    };
  }, []);

  return (
    <>
      <HoverTooltip content={<AgentSessionsTooltip />} disabled={open}>
        <button
          ref={buttonRef}
          type="button"
          onClick={() => useAgentSessionsMenuStore.getState().toggle()}
          aria-label={agentSessionsButtonLabel(sessions)}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-current={onSessionPage ? "page" : undefined}
          className={cn(
            "relative flex h-8 w-8 items-center justify-center rounded-lg transition",
            open || onSessionPage
              ? "bg-rim-accent/15 text-rim-accent"
              : "text-rim-text-muted hover:bg-white/5 hover:text-rim-text",
          )}
        >
          <SquareTerminal aria-hidden className="h-4 w-4" />
          {waiting > 0 ? (
            <span
              aria-hidden
              data-testid="agent-sessions-count"
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rim-warm px-1 text-[10px] font-bold leading-none text-rim-void"
            >
              {waiting > 99 ? "99+" : waiting}
            </span>
          ) : (
            working > 0 && (
              <span
                aria-hidden
                data-testid="agent-sessions-working"
                className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-rim-accent"
              />
            )
          )}
        </button>
      </HoverTooltip>
      {open && (
        <SessionsPopover
          id={panelId}
          sessions={sessions}
          buttonRef={buttonRef}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** The session rows inside `root`, in order. */
function sessionRows(root: HTMLElement | null): HTMLElement[] {
  return Array.from(root?.querySelectorAll<HTMLElement>("[data-session-row]") ?? []);
}

/**
 * Moves focus to the next or previous session on Down or Up, wrapping around; from anything else
 * in the menu Down goes to the first and Up to the last.
 */
function moveAmongRows(event: KeyboardEvent<HTMLElement>): void {
  const { key } = event;
  if (key !== "ArrowDown" && key !== "ArrowUp") return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const rows = sessionRows(event.currentTarget);
  if (rows.length === 0) return;
  const at = rows.findIndex((row) => row === document.activeElement);
  const down = key === "ArrowDown";
  const next = at === -1 ? (down ? 0 : rows.length - 1) : at + (down ? 1 : -1);
  event.preventDefault();
  rows[(next + rows.length) % rows.length].focus();
}

/**
 * The sessions under the top bar's right edge. Focus moves in when it opens and back when it
 * closes; Escape, a press outside it and its rows' menu, and any of its buttons close it. It opens
 * on the session visited last, or on a session's page the one before; Up and Down move among the
 * sessions.
 */
function SessionsPopover({
  id,
  sessions,
  buttonRef,
  onClose,
}: {
  id: string;
  sessions: AgentSessionRows;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const currentKey = useShellStore(shownSessionKey);
  const target = useSwitchTarget();
  const keystroke = useBoundKeystroke(TOGGLE_AGENT_SESSION);

  // Declared before the overlay's own focus, which then finds focus inside already.
  useEffect(() => {
    const shell = useShellStore.getState();
    const wanted =
      shownSessionKey(shell) !== null ? shell.previousSessionKey : shell.lastSessionKey;
    const rows = sessionRows(ref.current);
    const row = rows.find((item) => item.dataset.sessionRow === wanted) ?? rows[0];
    row?.focus();
  }, []);
  useOverlayFocus(ref);
  // A focused row that leaves the list hands its focus to the first one left.
  const { rows } = sessions;
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body)
      (sessionRows(ref.current)[0] ?? ref.current)?.focus();
  }, [rows]);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      const target = event.target;
      if (!isElement(target)) return;
      if (ref.current?.contains(target) || buttonRef.current?.contains(target)) return;
      // A row's menu opens over the page, outside the list.
      if (target.closest('[role="menu"]')) return;
      onCloseRef.current();
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [buttonRef]);

  return (
    <div
      ref={ref}
      id={id}
      role="region"
      aria-label="Agent sessions"
      tabIndex={-1}
      onKeyDown={(event) => {
        moveAmongRows(event);
        closeOnEscape(event, onClose);
      }}
      className="absolute right-2 top-full z-40 mt-1 max-h-[min(70vh,560px)] w-[min(22rem,calc(100vw-1rem))] overflow-y-auto rounded-xl border border-rim-line bg-rim-panel p-3 shadow-xl outline-none"
    >
      <p className="mb-2 text-[11px] font-medium text-rim-text-faint">Agent sessions</p>
      <AgentSessionList
        rows={sessions.rows}
        onDone={onClose}
        menu={{
          switchKey: target.kind === "session" ? target.key : null,
          keystroke,
          currentKey,
        }}
      />
    </div>
  );
}
