import { focusPageSoon } from "../../../shell/navigation/focusPage";
import { openPlace } from "../../../shell/navigation/history";
import { useShellStore, type MainSurface, type Place } from "../../../shell/state/useShellStore";
import { openAgentSession } from "../components/sessions/sessionText";
import {
  agentSessionOf,
  isLiveStatus,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { firstListedSession } from "./listedSessions";

/** Where the switch between chat and agent session goes. */
export type SwitchTarget =
  | { kind: "session"; key: string }
  | { kind: "place"; place: Place }
  | { kind: "home" }
  | { kind: "start" };

/**
 * Where the switch goes from the page shown: from a session's page back to the last place outside
 * the sessions, or Home; from any other page to the session visited last when it is still known,
 * else the first listed one, else to starting one.
 */
export function switchTarget({
  surface,
  placeOutsideSessions,
  lastSessionKey,
  known,
  first,
}: {
  surface: MainSurface;
  placeOutsideSessions: Place | null;
  lastSessionKey: string | null;
  known: (key: string) => boolean;
  first: string | null;
}): SwitchTarget {
  if (surface.kind === "agent-session") {
    return placeOutsideSessions ? { kind: "place", place: placeOutsideSessions } : { kind: "home" };
  }
  if (lastSessionKey !== null && known(lastSessionKey)) {
    return { kind: "session", key: lastSessionKey };
  }
  return first !== null ? { kind: "session", key: first } : { kind: "start" };
}

/** Whether the session with `key` is in memory or among the recent ones. */
function isKnownSession(key: string): boolean {
  return (
    agentSessionOf(key) !== undefined ||
    useAgentSessionsStore.getState().recent.some((entry) => entry.key === key)
  );
}

/** Where the switch goes now. */
export function currentSwitchTarget(): SwitchTarget {
  const { mainSurface, placeOutsideSessions, lastSessionKey } = useShellStore.getState();
  return switchTarget({
    surface: mainSurface,
    placeOutsideSessions,
    lastSessionKey,
    known: isKnownSession,
    first: firstListedSession(),
  });
}

/** {@link currentSwitchTarget}, rendering again when it may have changed. */
export function useSwitchTarget(): SwitchTarget {
  useShellStore((s) => s.mainSurface);
  useShellStore((s) => s.placeOutsideSessions);
  useShellStore((s) => s.lastSessionKey);
  useRunningAgentSessionsStore((s) => s.sessions);
  useAgentSessionsStore((s) => s.recent);
  return currentSwitchTarget();
}

/**
 * Opens a session's page and gives focus to it: to the prompt field of a running session, even
 * one that waits for an answer.
 */
export function showAgentSession(key: string): void {
  const session = agentSessionOf(key);
  if (session && isLiveStatus(session.status)) {
    useRunningAgentSessionsStore.setState({ focusComposerKey: key });
  }
  openAgentSession(key);
  focusPageSoon();
}

/** Goes to `target`; does nothing for `start`, which the caller handles. */
export function goToSwitchTarget(target: SwitchTarget): void {
  switch (target.kind) {
    case "session":
      showAgentSession(target.key);
      return;
    case "place":
      openPlace(target.place);
      break;
    case "home":
      useShellStore.getState().setMainSurface({ kind: "home" });
      break;
    case "start":
      return;
  }
  focusPageSoon();
}
