import { useMemo } from "react";

import { SmallWindowFrame } from "../../../windows/components/SmallWindowFrame";
import type { AgentSessionStatus } from "../../acp/agentSession";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import {
  shownTitle,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { AgentSessionPage } from "./AgentSessionPage";
import { STATUS_LABELS, UNTITLED_SESSION } from "./sessionText";
import { useSessionSnapshot } from "./useSessionSnapshot";
import { useLiveTitles } from "./useSessionStatuses";

/** An agent session's page in a small window of its own, which its title bar names. */
export function AgentSessionWindow({ sessionKey }: { sessionKey: string }) {
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const snapshot = useSessionSnapshot(sessions[sessionKey]);
  const entry = useAgentSessionsStore((s) => s.recent.find((item) => item.key === sessionKey));
  const keys = useMemo(() => [sessionKey], [sessionKey]);
  const liveTitle = useLiveTitles(sessions, keys)[sessionKey];
  const stored = entry ? shownTitle(entry) : (liveTitle ?? null);
  const title = stored ? showInvisibleCharacters(stored) : null;
  const agent = showInvisibleCharacters(snapshot?.name ?? entry?.agentName ?? "Agent session");
  const status: AgentSessionStatus = snapshot?.status ?? "ended";
  const waiting = status === "waiting";
  return (
    <SmallWindowFrame
      surface="Agent session"
      title={title ?? UNTITLED_SESSION}
      detail={
        waiting ? (
          <span className="text-rim-warm">{agent} is waiting for you</span>
        ) : (
          `${agent} · ${STATUS_LABELS[status]}`
        )
      }
      windowTitle={`${waiting ? "Needs you: " : ""}${title ?? agent} · RIM`}
    >
      <AgentSessionPage key={sessionKey} sessionKey={sessionKey} />
    </SmallWindowFrame>
  );
}
