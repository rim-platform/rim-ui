import { useMemo, useRef } from "react";
import { Sparkles } from "lucide-react";

import { Button } from "../../../../shared/ui/Button";
import { openGivenMessage } from "../../../projects/runtime/givenMessages";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import type { TranscriptItem } from "../../acp/agentSession";
import { askAgain, postingFrom, postingHeldBy, type PostingHolder } from "../../runtime/appPosting";
import { chosenChannels, postingCovers } from "../../runtime/posting";
import {
  askAgainInWords,
  channelInWords,
  NAMED_CHANNELS,
  postingInWords,
} from "../../runtime/postingWords";
import { agentSessionOf, projectOfSession } from "../../state/useAgentSessionsStore";
import { useConnectedAgentsStore } from "../../state/useConnectedAgentsStore";
import { useChannelNames } from "./useChannelNames";

/** Whose setting a session posts by: its project's, else its agent's own. */
function holderOf(sessionKey: string): PostingHolder | null {
  const projectId = projectOfSession(sessionKey);
  if (projectId !== null) return { kind: "project", projectId };
  const agentId = agentSessionOf(sessionKey)?.getSnapshot().rimAgentId;
  return agentId ? { kind: "agent", agentId } : null;
}

/** Whether the project or the agent whose setting it is is still there. */
function holderThere(
  holder: PostingHolder,
  agents: readonly { id: string }[],
  projects: readonly { id: string }[],
): boolean {
  return holder.kind === "agent"
    ? agents.some((agent) => agent.id === holder.agentId)
    : projects.some((project) => project.id === holder.projectId);
}

/**
 * A message the session's agent posted without asking: where, a way to open it, and one to have
 * RIM ask again.
 */
export function RimPostRow({
  item,
  sessionKey,
}: {
  item: Extract<TranscriptItem, { kind: "rim_post" }>;
  sessionKey?: string;
}) {
  const { workspaceId, channelId, messageId } = item;
  const openRef = useRef<HTMLButtonElement>(null);
  const [name] = useChannelNames([{ workspaceId, channelId }]);
  const agents = useConnectedAgentsStore((s) => s.agents);
  const projects = useProjectsStore((s) => s.projects);
  const found = sessionKey === undefined ? null : holderOf(sessionKey);
  const holder = found !== null && holderThere(found, agents, projects) ? found : null;
  const posting = holder === null ? null : postingHeldBy(holder, agents, projects);
  const unasked = posting !== null && postingCovers(posting, workspaceId, channelId);

  return (
    <div className="rounded-lg border border-rim-line bg-rim-panel-soft px-3 py-2">
      <p className="flex items-baseline gap-1.5 break-words text-sm text-rim-text">
        <Sparkles className="h-3 w-3 shrink-0 self-center text-rim-text-faint" aria-hidden />
        <span className="min-w-0">Posted in {channelInWords(name)} without asking</span>
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <Button
          ref={openRef}
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => openGivenMessage({ workspaceId, channelId, messageId })}
        >
          Open message
        </Button>
        {unasked && holder !== null && posting !== null && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              askAgain(holder, workspaceId, channelId);
              // The button goes away with the setting.
              openRef.current?.focus();
            }}
          >
            {askAgainInWords(posting, name)}
          </Button>
        )}
        <span role="status" className="text-xs text-rim-text-muted">
          {holder !== null && !unasked ? "RIM asks you again" : ""}
        </span>
      </div>
    </div>
  );
}

/**
 * The line of a running session's header that says where its agent posts without asking; nothing
 * for one that always asks.
 *
 * @param agentId - The identity the session reads RIM with, or `null` when it has none.
 */
export function UnaskedPostingLine({ agentId }: { agentId: string | null }) {
  const agents = useConnectedAgentsStore((s) => s.agents);
  const projects = useProjectsStore((s) => s.projects);
  const posting = useMemo(
    () => (agentId === null ? null : postingFrom(agentId, agents, projects)),
    [agentId, agents, projects],
  );
  const channels = posting === null ? [] : chosenChannels(posting);
  const names = useChannelNames(channels.slice(0, NAMED_CHANNELS));
  if (posting === null) return null;
  const words = postingInWords(posting, [
    ...names,
    ...channels.slice(names.length).map(() => null),
  ]);
  if (words === null) return null;
  return (
    <p className="flex items-baseline gap-1.5 break-words text-xs text-rim-text-muted">
      <Sparkles className="h-3 w-3 shrink-0 self-center text-rim-text-faint" aria-hidden />
      <span className="min-w-0">{words}</span>
    </p>
  );
}
