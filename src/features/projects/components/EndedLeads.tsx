import { useMemo } from "react";

import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { cannotReopenSentence } from "../../agents/acp/agentSession";
import { openAgentSession, PROFILE_GONE } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { reopenAgentSession } from "../../agents/state/useAgentSessionsStore";
import { useEndedLeadRows, type EndedLead } from "../hooks/useEndedLeadRows";
import { teamFoldKey } from "../state/useTeamFoldStore";
import type { PastWorker } from "../state/useWorkerHistoryStore";
import {
  CleanUpButton,
  ForgetButton,
  PastBox,
  PastFold,
  PastFolderLine,
  PastFootnote,
  PlaceButtons,
  PlaceLine,
  ShowChangesButton,
} from "./PastEntryParts";
import { ENDED_TAG, tagOf, whenText } from "./pastEntryText";

/**
 * A team's ended leads, newest first, under a fold that is closed by default; nothing until the
 * team has one.
 */
export function EndedLeads({ projectId, teamId }: { projectId: string; teamId: string }) {
  const ended = useEndedLeadRows(projectId);
  const leads = useMemo(() => ended.filter((lead) => lead.teamId === teamId), [ended, teamId]);
  if (leads.length === 0) return null;
  return (
    <PastFold
      foldKey={teamFoldKey(projectId, `leads:${teamId}`)}
      label={`Ended leads (${leads.length})`}
      heading="h4"
      className="border-t border-rim-line px-3 py-2"
    >
      <ul className="mt-1 space-y-2">
        {leads.map((lead) => (
          <EndedLeadItem key={lead.key} lead={lead} showTeam={false} />
        ))}
      </ul>
      <PastFootnote />
    </PastFold>
  );
}

/**
 * One ended lead: with a folder of its own, Reopen, Show changes and Clean up, and the rest behind a
 * button; for one that worked in the project's folder, Open and Reopen.
 *
 * @param showTeam - Whether its line says that it is a lead and names its team, for a list of more
 *   than one team.
 */
export function EndedLeadItem({ lead, showTeam }: { lead: EndedLead; showTeam: boolean }) {
  return lead.entry === null ? (
    <FolderlessLead lead={lead} showTeam={showTeam} />
  ) : (
    <LeadWithFolder lead={lead} entry={lead.entry} showTeam={showTeam} />
  );
}

/** What a lead's line says before when it ran. */
function leadMeta(lead: EndedLead, showTeam: boolean): (string | null)[] {
  return [
    showTeam ? "Lead" : null,
    showTeam && lead.teamName !== null ? showInvisibleCharacters(lead.teamName) : null,
    showInvisibleCharacters(lead.program),
  ];
}

/** An ended lead with a folder of its own, from its past entry. */
function LeadWithFolder({
  lead,
  entry,
  showTeam,
}: {
  lead: EndedLead;
  entry: PastWorker;
  showTeam: boolean;
}) {
  const name = showInvisibleCharacters(lead.name);
  return (
    <PastBox
      name={name}
      tag={tagOf(entry)}
      meta={[
        ...leadMeta(lead, showTeam),
        entry.model === null ? null : showInvisibleCharacters(entry.model),
        whenText(entry.startedAt, entry.endedAt),
      ]}
      line={<PlaceLine entry={entry} name={name} />}
      actions={
        entry.cleaned !== "all" && (
          <>
            {lead.reopenable && <ReopenButton lead={lead} name={name} />}
            <ShowChangesButton entry={entry} label={`Show changes of ${name}`} />
            <CleanUpButton entry={entry} label={`Clean up ${name}`} />
          </>
        )
      }
      toggleLabels={{ open: `Show details of ${name}`, fold: `Hide details of ${name}` }}
      testId="ended-lead"
    >
      <PastFolderLine entry={entry} />
      <div className="flex flex-wrap items-center gap-2">
        {lead.openable && <OpenButton lead={lead} name={name} />}
        <PlaceButtons entry={entry} />
        <span className="flex-1" />
        <ForgetButton entry={entry} name={name} />
      </div>
    </PastBox>
  );
}

/** An ended lead that worked in the project's folder, from its recent session. */
function FolderlessLead({ lead, showTeam }: { lead: EndedLead; showTeam: boolean }) {
  const name = showInvisibleCharacters(lead.name);
  return (
    <PastBox
      name={name}
      tag={ENDED_TAG}
      meta={[...leadMeta(lead, showTeam), whenText(lead.startedAt, null)]}
      line={<p className="mt-0.5 text-xs text-rim-text-muted">Project&apos;s folder</p>}
      actions={
        <>
          <OpenButton lead={lead} name={name} />
          {lead.reopenable && <ReopenButton lead={lead} name={name} />}
        </>
      }
      testId="ended-lead"
    />
  );
}

/** Opens an ended lead's session page. */
function OpenButton({ lead, name }: { lead: EndedLead; name: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      aria-label={`Open ${name}`}
      onClick={() => openAgentSession(lead.key)}
    >
      Open
    </Button>
  );
}

/** Starts an ended lead again and opens its session page, or says why it can't. */
function ReopenButton({ lead, name }: { lead: EndedLead; name: string }) {
  const reopen = () => {
    const refused = reopenAgentSession(lead.key);
    if (refused === "profile_gone") toast.error(PROFILE_GONE);
    else if (refused === "cannot_reopen") {
      toast.error(cannotReopenSentence(showInvisibleCharacters(lead.program)));
    } else openAgentSession(lead.key);
  };
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      aria-label={`Reopen ${name}`}
      onClick={reopen}
    >
      Reopen
    </Button>
  );
}
