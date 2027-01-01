import { useEffect, useRef, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { useProjectRepos, type ReposCheck } from "../../projects/hooks/useProjectRepos";
import { BaseBranch } from "../../projects/components/LeadBranch";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import type { ProjectRepo } from "../acp/workerFolder";
import { UncommittedWarning } from "../components/sessions/LeadFolderInfo";
import { LeadInstructions } from "../components/sessions/LeadInstructions";
import { needsChoice } from "../components/sessions/leadRepos";
import { unavailable, useFoundPrograms } from "../components/sessions/profileChoice";
import {
  FIELD_CLASS,
  LEAD_SANDBOX,
  noProgramText,
  openAgentSession,
  openAgentsSettings,
  runningInProjectSentence,
} from "../components/sessions/sessionText";
import { useRunningInProject } from "../components/sessions/useSessionStatuses";
import { isAgentCommand } from "../runtime/addedByRim";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { AddressedBox } from "./AddressedBox";
import { Problem, Reading } from "./LeadBoxParts";
import { cancelBoxStart, fillLeadFromBox, startFromBox } from "./startFromBox";
import { useBoxSubject } from "./useBoxSubject";
import { useLeadBoxStore, useLeadStartStore, type LeadBox as Box } from "./useLeadBoxStore";

/** Where a message box addressed to a lead is. */
export interface LeadBoxProps {
  workspaceId: string;
  conversationId: string;
  /** The key the message box keeps its draft under, and this box its text. */
  textKey: string;
  /** The first message of the thread the box is in, or `null` in a channel. */
  rootMessageId: string | null;
  /**
   * Called when the box gives its place back to the message box while it has the focus, which the
   * message box then takes.
   */
  onHandBack?: () => void;
}

/**
 * The message box addressed to an agent team: what is written in it is the task of a new lead and
 * is never posted, saved as a draft or announced as typing. Only leaving the box, with Escape or
 * its X button, puts the text in the message box, unsent. Nothing is shown for a key without a box,
 * or whose box writes to a running lead.
 */
export function LeadBox(props: LeadBoxProps) {
  const box = useLeadBoxStore((s) => s.boxes[props.textKey]);
  return box?.sessionKey === null ? <OpenLeadBox {...props} box={box} /> : null;
}

function OpenLeadBox({
  workspaceId,
  conversationId,
  textKey,
  rootMessageId,
  onHandBack,
  box,
}: LeadBoxProps & { box: Box }) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const update = useLeadBoxStore((s) => s.update);

  const project = useProjectsStore((s) => s.projects.find((item) => item.id === box.projectId));
  const team = project?.local.teams.on
    ? project.local.teams.teams.find((item) => item.id === box.teamId)
    : undefined;
  const { subject, channel } = useBoxSubject(workspaceId, conversationId, rootMessageId);
  const teamName = team ? showInvisibleCharacters(team.name) : "";

  const profiles = useAgentProgramsStore((s) => s.profiles);
  const agents = useConnectedAgentsStore((s) => s.agents);
  const found = useFoundPrograms(profiles);
  const usable = profiles.filter((profile) => unavailable(profile, found, agents) === null);
  const profile =
    usable.find((item) => item.id === box.profileId) ??
    usable.find((item) => item.id === project?.local.profileId) ??
    usable[0] ??
    null;

  const folder = team ? (project?.local.folder ?? null) : null;
  const { check, checkAgain } = useProjectRepos(team ? box.projectId : null, folder);
  const start = useLeadStartStore((s) => s.starts[textKey]);
  const starting = start?.state === "starting";
  // Set while Enter waits for the project's folder to be read.
  const [waiting, setWaiting] = useState(false);
  // Set when that Enter started nothing, because files there are uncommitted.
  const [heldBack, setHeldBack] = useState(false);

  const ready = team !== undefined && profile !== null && folder !== null;
  const canStart = ready && check.kind !== "failed" && box.text.trim() !== "";

  /** Starts the lead, or opens the start dialog when its repositories have to be chosen. */
  const startNow = (repos: readonly ProjectRepo[]) => {
    if (!profile) return;
    if (needsChoice(repos)) {
      const { projectId, teamId } = box;
      useStartAgentSessionStore
        .getState()
        .showFor({ projectId, teamId, profileId: profile.id, folder: null, lead: true }, (key) =>
          fillLeadFromBox(textKey, key, subject),
        );
      return;
    }
    void startFromBox(textKey, { profile, repos: undefined, subject });
  };

  const submit = () => {
    if (!canStart || starting) return;
    setHeldBack(false);
    if (check.kind === "read") startNow(check.repos);
    else setWaiting(true);
  };

  // An Enter pressed before the folder was read starts the lead now, unless the person has yet to
  // see that files there are uncommitted.
  useEffect(() => {
    if (!waiting || check.kind === "checking") return;
    setWaiting(false);
    if (!canStart || starting || check.kind !== "read") return;
    if (needsChoice(check.repos) || check.repos.every((repo) => repo.uncommitted === 0)) {
      startNow(check.repos);
    } else {
      setHeldBack(true);
    }
    // Only the folder's answer settles the wait; everything else is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, check]);

  const cancel = () => {
    setWaiting(false);
    cancelBoxStart(textKey);
    inputRef.current?.focus();
  };

  return (
    <AddressedBox
      textKey={textKey}
      text={box.text}
      channel={channel}
      inThread={rootMessageId !== null}
      title={team ? `New lead in ${teamName}` : "New lead"}
      detail={project ? showInvisibleCharacters(project.about.name) : null}
      announcement={team ? `New lead in ${teamName}. Nothing is posted.` : ""}
      fieldLabel={team ? `Task for a new lead in ${teamName}` : "Task for a new lead"}
      placeholder="What should it do?"
      inputRef={inputRef}
      onSubmit={submit}
      onEscape={() => {
        if (starting) cancel();
        return starting;
      }}
      onHandBack={onHandBack}
      buttons={
        <>
          {(starting || waiting) && (
            <Button type="button" variant="secondary" onClick={cancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={!canStart} isLoading={starting || waiting}>
            Start lead
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-rim-text-muted">
        {profiles.length > 0 && (
          <label className="flex min-w-0 items-center gap-2">
            Agent
            <select
              value={profile?.id ?? ""}
              disabled={starting}
              onChange={(event) => update(textKey, { profileId: event.target.value })}
              className={`${FIELD_CLASS} min-w-0 max-w-64 px-2 py-1`}
            >
              {profile === null && <option value="">None can start</option>}
              {profiles.map((item) => {
                const reason = unavailable(item, found, agents);
                const name = showInvisibleCharacters(item.name);
                return (
                  <option key={item.id} value={item.id} disabled={reason !== null}>
                    {reason === null ? name : `${name} (${showInvisibleCharacters(reason)})`}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {folder !== null && <StartsFrom check={check} waiting={waiting} />}
      </div>
      {project && team && (
        <Reading
          project={project}
          subject={subject}
          channel={channel}
          inThread={rootMessageId !== null}
        />
      )}
      {check.kind === "read" && !needsChoice(check.repos) && (
        <UncommittedWarning repos={check.repos} />
      )}
      {heldBack && !starting && (
        <p role="status" className="text-xs text-rim-text">
          The lead hasn&apos;t started. Press Enter again to start it without them.
        </p>
      )}
      <RunningCount projectId={project?.id ?? null} />
      {team && (
        <LeadInstructions
          teamName={team.name}
          instructions={team.leadInstructions}
          changed={box.instructions}
          goes={isAgentCommand(box.text) ? "with the message after this command" : "with the task"}
          disabled={starting}
          onChange={(instructions) => update(textKey, { instructions })}
        />
      )}
      <p className="text-xs text-rim-text-muted">{LEAD_SANDBOX}</p>
      {!team ? (
        <Problem>This team is no longer there.</Problem>
      ) : (
        <>
          {folder === null && (
            <Problem>The project has no folder. Choose one in its settings.</Problem>
          )}
          {folder !== null && check.kind === "failed" && (
            <Problem action={{ label: "Check again", onClick: checkAgain }}>
              {showInvisibleCharacters(check.message)}
            </Problem>
          )}
          {profile === null && (
            <Problem action={{ label: "Open Settings > Agents", onClick: openAgentsSettings }}>
              {profiles.length === 0 ? noProgramText(agents) : "None of your agents can start."}
            </Problem>
          )}
        </>
      )}
      {start?.state === "failed" && (
        <Problem
          action={
            start.sessionKey === null
              ? undefined
              : {
                  label: "Open its session",
                  onClick: () => openAgentSession(start.sessionKey as string),
                }
          }
        >
          {showInvisibleCharacters(start.message)}
        </Problem>
      )}
    </AddressedBox>
  );
}

/** The branch or branches the lead's work starts from, once the project's folder was read. */
function StartsFrom({ check, waiting }: { check: ReposCheck; waiting: boolean }) {
  if (check.kind === "failed") return null;
  if (check.kind === "checking") {
    return (
      <p role="status">
        Checking the project&apos;s folder…{waiting && " The lead starts after that."}
      </p>
    );
  }
  const { repos } = check;
  if (needsChoice(repos)) {
    return <p>Its folder holds {repos.length} repositories. You choose the lead&apos;s next.</p>;
  }
  if (repos.length === 1) {
    return (
      <p>
        new branch from <BaseBranch branch={repos[0].branch} />
      </p>
    );
  }
  return <p>new branch in each of its {repos.length} repositories</p>;
}

/** How many agents run in the project already, when any does. */
function RunningCount({ projectId }: { projectId: string | null }) {
  const count = useRunningInProject(projectId);
  if (count === 0) return null;
  return <p className="text-xs text-rim-text-muted">{runningInProjectSentence(count)}</p>;
}
