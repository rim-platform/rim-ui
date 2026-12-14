import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { MarkdownRenderer, type AppLink } from "../../../shared/ui/MarkdownRenderer";
import { formatEditedAt, formatTime } from "../../../shared/utils/formatTime";
import { cannotReopenSentence } from "../../agents/acp/agentSession";
import { openAgentSession, PROFILE_GONE } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import {
  agentSessionOf,
  isLiveStatus,
  reopenAgentSession,
} from "../../agents/state/useAgentSessionsStore";
import { useProjectChannels } from "../hooks/useProjectChannels";
import { BRIEF_MESSAGES_LIMIT } from "../runtime/briefContext";
import { briefMe, turnOnReadsAndBriefMe } from "../runtime/briefMe";
import {
  isRimLink,
  lookUpGivenMessages,
  openGivenMessage,
  openRimLink,
} from "../runtime/givenMessages";
import { counted } from "../state/projectPlaces";
import { useBriefStore, type RunningBrief } from "../state/useBriefStore";
import { useProjectsStore, type Project, type ProjectBrief } from "../state/useProjectsStore";

/** A button that looks like a link. */
const LINK_BUTTON =
  "rounded text-rim-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent";

/** `rim://` links in a brief open the message or channel in the app; others open outside. */
const RIM_LINKS: AppLink = { matches: isRimLink, open: openRimLink };

/** Whether a brief runs for the project: starting, reading or answering. */
function useBriefRunning(projectId: string): boolean {
  return useBriefStore((s) => {
    const brief = s.briefs[projectId];
    return brief !== undefined && brief.state !== "failed";
  });
}

/**
 * Brief me, or Brief me again when the project keeps a brief; off while one runs. Turning reading
 * on is asked first, in {@link ReadsOffDialog}.
 */
export function BriefMeButton({ project }: { project: Project }) {
  const running = useBriefRunning(project.id);
  const again = project.local.brief !== null;
  return (
    <Button
      type="button"
      size="sm"
      variant={again ? "secondary" : "primary"}
      disabled={running}
      onClick={() => briefMe(project.id)}
    >
      {again ? "Brief me again" : "Brief me"}
    </Button>
  );
}

/** The question Brief me asks when the project's agents may not read its channels. */
export function ReadsOffDialog({ projectId }: { projectId: string }) {
  const open = useBriefStore((s) => s.readsOffFor === projectId);
  if (!open) return null;
  const close = () => useBriefStore.setState({ readsOffFor: null });
  return (
    <Dialog open title="Brief me" onClose={close}>
      <p className="mb-4 text-sm text-rim-text-muted">
        Brief me needs the project&apos;s agents to read its channels. Turn it on?
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={close}>
          Cancel
        </Button>
        <Button type="button" onClick={() => turnOnReadsAndBriefMe(projectId)}>
          Turn on and brief me
        </Button>
      </div>
    </Dialog>
  );
}

/** What a running brief is doing, for the card. */
function runningLine(running: RunningBrief): string {
  const name = showInvisibleCharacters(running.agentName);
  switch (running.state) {
    case "starting":
      return `Starting ${name || "the agent"}…`;
    case "reading":
      return "Reading the project's channels…";
    case "answering":
      return `${name || "The agent"} is writing your brief…`;
    case "failed":
      return `${name || "The agent"} didn't finish the brief.`;
  }
}

/** Opens the brief's session: the running one, or else it reopens it as sessions do. */
function continueInSession(brief: ProjectBrief): void {
  const session = agentSessionOf(brief.sessionKey);
  if (!session || !isLiveStatus(session.status)) {
    const refused = reopenAgentSession(brief.sessionKey);
    if (refused === "profile_gone") toast.error(PROFILE_GONE);
    else if (refused === "cannot_reopen") toast.error(cannotReopenSentence(brief.agentName));
  }
  openAgentSession(brief.sessionKey);
}

/** How many messages the brief was given, and from how many channels. */
function givenSentence(brief: ProjectBrief): string {
  if (brief.given.length === 0) return "RIM gave it no messages.";
  return `RIM gave it ${counted(brief.given.length, "message")} from ${counted(brief.channels, "channel")}.`;
}

/**
 * The project's brief: the last answer to Brief me, with Continue in session and which messages
 * RIM gave it, and while a brief runs what it is doing, the one before dimmed below. Nothing
 * when there is neither.
 */
export function BriefCard({ project }: { project: Project }) {
  const running = useBriefStore((s) => s.briefs[project.id]);
  const [seeWhich, setSeeWhich] = useState(false);
  const brief = project.local.brief;
  const readyAt = brief?.readyAt ?? null;
  // Showing the card is what makes a brief seen.
  useEffect(() => {
    if (readyAt !== null) useProjectsStore.getState().noteBriefSeen(project.id, readyAt);
  }, [project.id, readyAt]);
  if (!brief && !running) return null;
  const failed = running?.state === "failed";
  const busy = running !== undefined && !failed;
  return (
    <section
      aria-labelledby={`project-brief-${project.id}`}
      className="min-w-0 rounded-xl border border-rim-line bg-rim-panel-soft p-5"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={`project-brief-${project.id}`} className="text-base font-semibold text-rim-text">
          Your brief
        </h2>
        {brief?.readyAt && (
          <span className="text-xs text-rim-text-muted">
            {showInvisibleCharacters(brief.agentName) || "The agent"}
            {brief.modelName ? ` (${showInvisibleCharacters(brief.modelName)})` : ""}, ready since{" "}
            <time dateTime={brief.readyAt} title={formatEditedAt(brief.readyAt)}>
              {formatTime(brief.readyAt)}
            </time>
          </span>
        )}
      </div>
      {busy && (
        <p role="status" className="mb-3 flex items-center gap-2 text-sm text-rim-text-muted">
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          {runningLine(running)}
        </p>
      )}
      {failed && (
        <div role="alert" className="mb-3 space-y-1 text-sm text-rim-warm">
          <p>
            {runningLine(running)}
            {brief ? " The one before is still here." : ""}
          </p>
          {running.error && <p className="text-rim-text-muted">{running.error}</p>}
          <button type="button" onClick={() => briefMe(project.id)} className={LINK_BUTTON}>
            Try again
          </button>
        </div>
      )}
      {brief && (
        <div className={busy ? "opacity-50" : undefined} aria-hidden={busy || undefined}>
          <MarkdownRenderer
            content={brief.text}
            showInlineMedia={false}
            appLink={RIM_LINKS}
            className="space-y-2 break-words text-sm text-rim-text"
          />
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rim-line pt-4">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => continueInSession(brief)}
            >
              Continue in session
            </Button>
            <p className="text-xs text-rim-text-muted">
              {givenSentence(brief)}
              {brief.given.length > 0 && (
                <>
                  {" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setSeeWhich(true)}
                    className={LINK_BUTTON}
                  >
                    See which
                  </button>
                </>
              )}
              {brief.cut && (
                <> RIM gave it the newest {BRIEF_MESSAGES_LIMIT}; older ones were left out.</>
              )}
              {brief.unreadable > 0 && (
                <> {counted(brief.unreadable, "channel")} couldn&apos;t be read.</>
              )}
            </p>
          </div>
        </div>
      )}
      {seeWhich && brief && (
        <GivenMessagesDialog project={project} brief={brief} onClose={() => setSeeWhich(false)} />
      )}
    </section>
  );
}

/** The messages RIM gave the brief: channel, author, time and first line, each opening it. */
function GivenMessagesDialog({
  project,
  brief,
  onClose,
}: {
  project: Project;
  brief: ProjectBrief;
  onClose: () => void;
}) {
  const places = useProjectChannels([project]);
  const looked = useQuery({
    queryKey: ["projectBriefGiven", project.id, brief.askedAt],
    queryFn: () => lookUpGivenMessages(brief.given),
    staleTime: 60_000,
  });
  return (
    <Dialog open title="Messages RIM gave it" maxWidth="max-w-lg" onClose={onClose}>
      {looked.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-rim-text-muted">
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          Loading…
        </p>
      ) : (
        <ul aria-label="Messages RIM gave it" className="-mx-2 max-h-[60vh] overflow-y-auto">
          {(looked.data ?? brief.given.map((ref) => ({ ref, shown: null }))).map(
            ({ ref, shown }) => {
              const title = places.titleOf(ref.workspaceId, ref.channelId);
              return (
                <li key={`${ref.channelId}/${ref.messageId}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openGivenMessage(ref, shown?.threadId ?? null);
                    }}
                    className="w-full rounded px-2 py-2 text-left transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
                  >
                    <span className="flex items-baseline gap-2 text-xs text-rim-text-muted">
                      <span className="min-w-0 truncate">#{title ?? "channel"}</span>
                      {shown && (
                        <>
                          <span className="min-w-0 truncate font-semibold text-rim-text">
                            {showInvisibleCharacters(shown.author)}
                          </span>
                          <time
                            dateTime={shown.sentAt}
                            title={formatEditedAt(shown.sentAt)}
                            className="shrink-0"
                          >
                            {formatTime(shown.sentAt)}
                          </time>
                        </>
                      )}
                    </span>
                    <span className="block truncate text-sm text-rim-text">
                      {shown
                        ? showInvisibleCharacters(shown.firstLine)
                        : "A message no longer on this device"}
                    </span>
                  </button>
                </li>
              );
            },
          )}
        </ul>
      )}
    </Dialog>
  );
}
