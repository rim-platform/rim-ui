import { useRef, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { untitledLead } from "../../projects/runtime/agentTeam";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import type { AgentSession, AgentSessionSnapshot } from "../acp/agentSession";
import { LeadInstructions } from "../components/sessions/LeadInstructions";
import { openAgentSession } from "../components/sessions/sessionText";
import { useSessionSnapshot } from "../components/sessions/useSessionSnapshot";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { instructionsGo } from "../runtime/sendToSession";
import {
  isLiveStatus,
  setLeadInstructions,
  shownTitle,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { AddressedBox } from "./AddressedBox";
import type { LeadBoxProps } from "./LeadBox";
import { Problem, Reading } from "./LeadBoxParts";
import { sendToLead } from "./sendToLead";
import { cancelBoxStart } from "./startFromBox";
import { useBoxSubject } from "./useBoxSubject";
import { useLeadBoxStore, useLeadStartStore, type LeadBox as Box } from "./useLeadBoxStore";
import { useLeadsInMemory } from "./useOfferedLeads";

/**
 * The message box addressed to a running lead: what is written in it goes to that lead's session
 * and is never posted, saved as a draft or announced as typing. Once the session has ended the text
 * stays, to go to a new lead of the team. Nothing is shown for a key without such a box.
 */
export function RunningLeadBox(props: LeadBoxProps) {
  const box = useLeadBoxStore((s) => s.boxes[props.textKey]);
  if (!box || box.sessionKey === null) return null;
  return <OpenRunningLeadBox {...props} box={box} sessionKey={box.sessionKey} />;
}

function OpenRunningLeadBox({
  workspaceId,
  conversationId,
  textKey,
  rootMessageId,
  onHandBack,
  box,
  sessionKey,
}: LeadBoxProps & { box: Box; sessionKey: string }) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { subject, channel } = useBoxSubject(workspaceId, conversationId, rootMessageId);
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === box.projectId));
  const team = project?.local.teams.on
    ? project.local.teams.teams.find((item) => item.id === box.teamId)
    : undefined;
  const teamName = team ? showInvisibleCharacters(team.name) : null;
  const lead = useLeadsInMemory().find((item) => item.sessionKey === sessionKey);
  const entry = useAgentSessionsStore((s) => s.recent.find((item) => item.key === sessionKey));
  const title =
    lead?.title ??
    (entry ? shownTitle(entry) : null) ??
    (team ? untitledLead(team.name) : "the lead");
  const name = showInvisibleCharacters(title);
  // The name it opened with: an agent names its session anew as it works.
  const [openedFor] = useState(name);

  const session = useRunningAgentSessionsStore((s) => s.sessions[sessionKey]);
  const snapshot = useSessionSnapshot(session);
  const instructions = useRunningAgentSessionsStore((s) => s.leadInstructions[sessionKey]);
  const start = useLeadStartStore((s) => s.starts[textKey]);
  const sending = start?.state === "starting";
  const live = snapshot !== null && isLiveStatus(snapshot.status);
  const canSend = live && snapshot.status !== "starting" && box.text.trim() !== "";

  const startAnew = () => {
    cancelBoxStart(textKey);
    useLeadBoxStore.getState().update(textKey, { sessionKey: null });
  };

  return (
    <AddressedBox
      textKey={textKey}
      text={box.text}
      channel={channel}
      inThread={rootMessageId !== null}
      title={`To ${name}`}
      detail={
        [teamName, project ? showInvisibleCharacters(project.about.name) : null]
          .filter((part) => part !== null)
          .join(" · ") || null
      }
      announcement={`Writing to ${openedFor}. Nothing is posted.`}
      fieldLabel={`Message for ${name}`}
      placeholder="What should it know?"
      inputRef={inputRef}
      onSubmit={() => {
        if (canSend && !sending) void sendToLead(textKey, subject, title);
      }}
      onHandBack={onHandBack}
      buttons={
        <Button type="submit" disabled={!canSend} isLoading={sending}>
          Send
        </Button>
      }
    >
      {live && project && (
        <Reading
          project={project}
          subject={subject}
          channel={channel}
          inThread={rootMessageId !== null}
        />
      )}
      {live && session && (
        <LeadState session={session} snapshot={snapshot} sessionKey={sessionKey} text={box.text} />
      )}
      {live && team && instructions !== undefined && (
        <LeadInstructions
          teamName={team.name}
          instructions={team.leadInstructions}
          changed={instructions}
          goes={instructionsGo(snapshot, box.text)}
          disabled={sending}
          onChange={(changed) => setLeadInstructions(sessionKey, changed)}
        />
      )}
      {!live && (
        <Problem
          action={
            teamName === null
              ? undefined
              : { label: `Start a new lead in ${teamName}`, onClick: startAnew }
          }
        >
          This lead has ended.
        </Problem>
      )}
      {live && start?.state === "failed" && (
        <Problem
          action={{ label: "Open its session", onClick: () => openAgentSession(sessionKey) }}
        >
          {showInvisibleCharacters(start.message)}
        </Problem>
      )}
    </AddressedBox>
  );
}

/** What the lead does now and what that means for the message; nothing while it is free. */
function LeadState({
  session,
  snapshot,
  sessionKey,
  text,
}: {
  session: AgentSession;
  snapshot: AgentSessionSnapshot;
  sessionKey: string;
  text: string;
}) {
  const { status, queued } = snapshot;
  if (status === "starting") {
    return <p className="text-xs text-rim-text-muted">It is still starting.</p>;
  }
  if (status === "ready") {
    return queued.length === 0 ? null : (
      <p className="text-xs text-rim-text-muted">The messages queued for it go with yours.</p>
    );
  }
  const goes = session.canSteer(text)
    ? "It gets your message now."
    : "It gets your message when it finishes.";
  if (status === "working") {
    return <p className="text-xs text-rim-text-muted">It is working. {goes}</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-xs text-rim-warm">It waits for your answer.</p>
      <p className="text-xs text-rim-text-muted">{goes}</p>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => openAgentSession(sessionKey)}
      >
        Open its session
      </Button>
    </div>
  );
}
