import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { useShellStore } from "../../../shell/state/useShellStore";
import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { agentAvailable } from "../../agent/agentAvailability";
import { openAgentSession } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import {
  agentSessionOf,
  requestStopAgentSession,
  stopAgentSession,
  useRunningAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../agents/state/useStartAgentSessionStore";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import { useEndedWorkers } from "../hooks/useEndedWorkers";
import { useProjectTeamViews } from "../hooks/useProjectTeamViews";
import {
  stopLeadText,
  stopTeam,
  type LeadView,
  type TeamMemberView,
  type TeamView,
  type WorkerStatus,
} from "../runtime/agentTeam";
import { teamFoldKey, useTeamFoldStore } from "../state/useTeamFoldStore";
import type { Project } from "../state/useProjectsStore";
import { PastWorkerList, PastWorkers, PastWorkersFold } from "./PastWorkers";

/** What the section says under its teams. */
const TEAMS_FOOTNOTE =
  "Workers run as you, with their own tools and permission settings, next to the project's folder. Only you answer what they ask. Workers are throwaway: they stop and go away when their own lead ends, and their branches stay.";

/** What the section says when the project has no team yet. */
const NO_TEAMS =
  "Make a team for each kind of work, such as Frontend, DevOps or Security, and choose what its leads may start.";

/** A channel's title as the project page shows it, or `null` when it is not known. */
type ChannelTitle = (workspaceId: string, channelId: string) => string | null;

/** Statuses in which a member's program runs. */
const LIVE: ReadonlySet<WorkerStatus> = new Set([
  "starting",
  "working",
  "ready",
  "waiting_for_person",
]);

const DOT_CLASSES: Record<WorkerStatus, string> = {
  starting: "bg-rim-text-faint",
  working: "bg-rim-accent",
  ready: "bg-rim-success",
  waiting_for_person: "bg-rim-warm",
  ended: "bg-rim-text-faint",
  failed: "bg-rim-danger",
  not_running: "bg-rim-text-faint",
};

const STATUS_WORDS: Record<WorkerStatus, string> = {
  starting: "Starting",
  working: "Working",
  ready: "Ready",
  waiting_for_person: "Waits for you",
  ended: "Ended",
  failed: "Failed",
  not_running: "Not running",
};

/** Whether the member's program runs. */
function isLive(member: TeamMemberView): boolean {
  return LIVE.has(member.status);
}

/** Whether the worker with `key` is ready after a turn: it was sent a prompt and is ready again. */
function doneAfterTurn(member: TeamMemberView): boolean {
  if (member.status !== "ready") return false;
  return agentSessionOf(member.key)?.transcript.some((item) => item.kind === "user") ?? false;
}

/** The member's status as a word, with `Done` for a worker ready after a turn. */
function statusWord(member: TeamMemberView, worker: boolean): string {
  return worker && doneAfterTurn(member) ? "Done" : STATUS_WORDS[member.status];
}

/** `count` with `word`, adding an `s` unless it is one. */
function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Every running lead of a team and every worker in memory, each lead before its workers. */
function membersOf(view: TeamView): TeamMemberView[] {
  return view.leads.flatMap((lead) => [lead, ...lead.workers]);
}

/** The sum of the members' context use, rounded to thousands, or `null` when none reports it. */
function contextTotal(view: TeamView): string | null {
  const used = membersOf(view).flatMap((member) => member.contextUsed ?? []);
  if (used.length === 0) return null;
  return `${Math.round(used.reduce((sum, value) => sum + value, 0) / 1000)}k context`;
}

/** What a lead does, as the folded team says it after the lead's name. */
const LEAD_DOES: Record<WorkerStatus, string> = {
  starting: "working",
  working: "working",
  ready: "ready",
  waiting_for_person: "waits for you",
  ended: "ended",
  failed: "failed",
  not_running: "not running",
};

/** How the folded team names its leads and says what each is doing. */
function leadsSummary(leads: readonly LeadView[]): string {
  if (leads.length === 0) return "No lead running";
  return leads
    .map((lead) => `${showInvisibleCharacters(lead.name)}: ${LEAD_DOES[lead.status]}`)
    .join(" · ");
}

/** What stopping `member` ends, as its confirmation says it. */
function stopText(member: TeamMemberView): string {
  const inTurn = member.status === "working" || member.status === "waiting_for_person";
  return [
    inTurn
      ? `${member.name} is in the middle of a turn. Stopping ends the agent program, and what it was doing stops where it is.`
      : null,
    stopLeadText(member.key),
  ]
    .filter((part) => part !== null)
    .map(showInvisibleCharacters)
    .join(" ");
}

/** A member's model as its row shows it. */
function modelText(model: string | null): string {
  return model === null ? "default model" : showInvisibleCharacters(model);
}

/** Opens the project's settings page. */
function openSettings(projectId: string): void {
  useShellStore.getState().setMainSurface({ kind: "project", id: projectId, page: "settings" });
}

/** Opens the start dialog for a lead of the project, of `teamId` or of a team the person picks. */
function startLead(projectId: string, teamId: string | null): void {
  useStartAgentSessionStore
    .getState()
    .showFor({ projectId, profileId: null, folder: null, teamId });
}

/**
 * The project's agent teams on its page, in the desktop app with teams on: each team with its
 * running leads, each with its workers, what they do and what waits for the person, the buttons
 * that start, open, answer and stop them, and the past workers of teams since removed. With teams
 * off, only the project's past workers, if it has any.
 *
 * @param channelTitle - Gives a report channel's title.
 */
export function ProjectTeams({
  project,
  channelTitle,
}: {
  project: Project;
  channelTitle: ChannelTitle;
}) {
  const { id } = project;
  const views = useProjectTeamViews(id);
  const stopConfirmKey = useRunningAgentSessionsStore((s) => s.stopConfirmKey);
  const [stopping, setStopping] = useState<TeamView | null>(null);
  if (!agentAvailable()) return null;
  if (!project.local.teams.on) return <ProjectPastWorkers projectId={id} />;
  const confirming =
    stopConfirmKey === null
      ? undefined
      : views.flatMap(membersOf).find((member) => member.key === stopConfirmKey);
  const stoppingName = stopping ? showInvisibleCharacters(stopping.team.name) : "";

  return (
    <section aria-labelledby="project-teams" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-rim-line pb-2">
        <h2 id="project-teams" className="mr-auto text-base font-semibold text-rim-text">
          Agent teams
        </h2>
        <Button type="button" size="sm" variant="secondary" onClick={() => startLead(id, null)}>
          Start a lead…
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => openSettings(id)}>
          Manage teams
        </Button>
      </div>
      {views.length === 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-rim-text-muted">{NO_TEAMS}</p>
          <Button type="button" size="sm" onClick={() => openSettings(id)}>
            Make a team…
          </Button>
          <RemovedTeamsPastWorkers project={project} />
        </div>
      ) : (
        <>
          <ul className="space-y-2">
            {views.map((view) => (
              <TeamGroup
                key={view.team.id}
                projectId={id}
                view={view}
                channelTitle={channelTitle}
                onStop={() => setStopping(view)}
              />
            ))}
          </ul>
          <RemovedTeamsPastWorkers project={project} />
          <p className="text-xs text-rim-text-muted">{TEAMS_FOOTNOTE}</p>
        </>
      )}
      {stopping && (
        <ConfirmActionDialog
          title={`Stop the ${stoppingName} team?`}
          description="Its leads and workers stop. Their folders and branches stay."
          confirmLabel="Stop team"
          danger
          onConfirm={() => {
            void stopTeam(id, stopping.team.id);
            setStopping(null);
          }}
          onClose={() => setStopping(null)}
        />
      )}
      {confirming && (
        <ConfirmActionDialog
          title={`Stop ${showInvisibleCharacters(confirming.name)}?`}
          description={stopText(confirming)}
          confirmLabel="Stop"
          danger
          onConfirm={() => void stopAgentSession(confirming.key)}
          onClose={() => useRunningAgentSessionsStore.setState({ stopConfirmKey: null })}
        />
      )}
    </section>
  );
}

/**
 * Every past worker of the project, each with its team's name, under a heading of its own; for a
 * project with teams off. Nothing when there are none.
 */
function ProjectPastWorkers({ projectId }: { projectId: string }) {
  const workers = useEndedWorkers(projectId);
  if (workers.length === 0) return null;
  return (
    <section aria-labelledby="project-past-workers" className="min-w-0 space-y-3">
      <div className="border-b border-rim-line pb-2">
        <h2 id="project-past-workers" className="text-base font-semibold text-rim-text">
          Past workers
        </h2>
      </div>
      <div>
        <PastWorkerList workers={workers} showTeam />
      </div>
    </section>
  );
}

/**
 * The past workers of the project's teams that were removed, each with its team's name, under a
 * fold of their own; nothing when there are none.
 */
function RemovedTeamsPastWorkers({ project }: { project: Project }) {
  const ended = useEndedWorkers(project.id);
  const teams = project.local.teams.teams;
  const workers = useMemo(() => {
    const kept = new Set(teams.map((team) => team.id));
    return ended.filter((worker) => !kept.has(worker.teamId));
  }, [ended, teams]);
  return (
    <PastWorkersFold
      workers={workers}
      foldKey={teamFoldKey(project.id, "removed")}
      label="Past workers of removed teams"
      heading="h3"
      showTeam
      className="rounded-lg border border-rim-line bg-rim-panel px-3 py-2"
    />
  );
}

/** One team: its name with a fold button, what it runs, and its leads with their workers or a summary. */
function TeamGroup({
  projectId,
  view,
  channelTitle,
  onStop,
}: {
  projectId: string;
  view: TeamView;
  channelTitle: ChannelTitle;
  onStop: () => void;
}) {
  const { team, leads, waiting } = view;
  const foldKey = teamFoldKey(projectId, team.id);
  const folded = useTeamFoldStore((s) => s.folded[foldKey] === true);
  const toggle = useTeamFoldStore((s) => s.toggle);
  const bodyId = useId();
  const name = showInvisibleCharacters(team.name);
  const workers = useMemo(() => leads.flatMap((lead) => lead.workers), [leads]);
  const report = team.reportChannel;
  const reportTitle = report ? channelTitle(report.workspaceId, report.channelId) : null;
  const context = contextTotal(view);
  const headerLine = [
    `${counted(leads.length, "lead")} · ${counted(view.runningWorkers, "worker")} running`,
    `up to ${counted(team.maxWorkers, "worker")} per lead`,
    report ? `reports to #${reportTitle ?? "channel"}` : null,
    context,
  ]
    .filter((part) => part !== null)
    .join(" · ");
  const waitingWorkers = workers.filter((member) => member.status === "waiting_for_person").length;
  const workerKeys = useMemo(() => workers.map((member) => member.key), [workers]);

  return (
    <li
      aria-label={`${name} team`}
      className="rounded-lg border border-rim-line bg-rim-panel"
      data-testid="agent-team"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <h3 className="min-w-0 text-sm font-semibold text-rim-text">
          <button
            type="button"
            aria-expanded={!folded}
            aria-controls={bodyId}
            onClick={() => toggle(foldKey)}
            className="flex min-w-0 items-center gap-1.5 rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            {folded ? (
              <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-rim-text-faint" />
            ) : (
              <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-rim-text-faint" />
            )}
            <span className="truncate">{name}</span>
          </button>
        </h3>
        <span className="min-w-0 flex-1 text-xs text-rim-text-muted">{headerLine}</span>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {leads.length > 0 && (
            <Button type="button" size="sm" variant="danger" onClick={onStop}>
              Stop team…
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => startLead(projectId, team.id)}
          >
            Start lead
          </Button>
        </div>
      </div>
      {folded ? (
        <div
          id={bodyId}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rim-line px-3 py-2"
        >
          <p className="min-w-0 flex-1 text-xs text-rim-text-muted">
            {leadsSummary(leads)}
            {` · ${counted(workers.length, "worker")}`}
            {waitingWorkers > 0 && (
              <span className="text-rim-warm">
                {` · ${waitingWorkers} ${waitingWorkers === 1 ? "waits" : "wait"} for you`}
              </span>
            )}
          </p>
          {waiting.length > 0 && (
            <Button type="button" size="sm" onClick={() => openAgentSession(waiting[0].key)}>
              Answer
            </Button>
          )}
        </div>
      ) : (
        <div id={bodyId}>
          <ul className="space-y-1 border-t border-rim-line px-3 py-2">
            {leads.length === 0 && (
              <li className="text-xs text-rim-text-muted">No lead running.</li>
            )}
            {leads.map((lead) => (
              <LeadRow key={lead.key} lead={lead} />
            ))}
          </ul>
          <PastWorkers projectId={projectId} teamId={team.id} liveKeys={workerKeys} />
        </div>
      )}
    </li>
  );
}

/** A member's status as a dot. */
function StatusDot({ status }: { status: WorkerStatus }) {
  return <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", DOT_CLASSES[status])} />;
}

/** A member's status as a word, warm while it waits for the person. */
function StatusWord({ text, status }: { text: string; status: WorkerStatus }) {
  return (
    <span
      className={cn(
        "shrink-0 text-xs",
        status === "waiting_for_person" ? "text-rim-warm" : "text-rim-text-muted",
      )}
    >
      {text}
    </span>
  );
}

/** Asks to stop a member of a team. */
function StopButton({ member, name }: { member: TeamMemberView; name: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      aria-label={`Stop ${name}`}
      className="border-rim-danger/50 text-rim-danger hover:text-rim-danger"
      onClick={() => requestStopAgentSession(member.key)}
    >
      Stop
    </Button>
  );
}

/**
 * One running lead: its title, program, model and branch, status, Open and Stop, and under it the
 * workers it started.
 */
function LeadRow({ lead }: { lead: LeadView }) {
  const name = showInvisibleCharacters(lead.name);
  return (
    <li aria-label={`${name}, lead`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
        <StatusDot status={lead.status} />
        <span className="min-w-0 truncate text-sm text-rim-text">{name}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-rim-text-muted">
          {`Lead · ${showInvisibleCharacters(lead.program)} · ${modelText(lead.model)}`}
          <BranchText branch={lead.branch} />
        </span>
        <StatusWord text={statusWord(lead, false)} status={lead.status} />
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={`Open ${name}`}
            onClick={() => openAgentSession(lead.key)}
          >
            Open
          </Button>
          <StopButton member={lead} name={name} />
        </div>
      </div>
      {lead.workers.length > 0 && (
        <ul aria-label={`${name}'s workers`} className="space-y-1">
          {lead.workers.map((worker) => (
            <WorkerRow key={worker.key} worker={worker} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** A member's branch after its model; nothing when it has none. */
function BranchText({ branch }: { branch: string | null }) {
  if (branch === null) return null;
  return (
    <>
      {" · "}
      <span className="font-mono">{showInvisibleCharacters(branch)}</span>
    </>
  );
}

/** One worker, indented: its name, program, model and branch, status, and Answer or Open, Stop. */
function WorkerRow({ worker }: { worker: TeamMemberView }) {
  const name = showInvisibleCharacters(worker.name);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 pl-5">
      <StatusDot status={worker.status} />
      <span className="min-w-0 truncate text-sm text-rim-text">{name}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-rim-text-muted">
        {`${showInvisibleCharacters(worker.program)} · ${modelText(worker.model)}`}
        <BranchText branch={worker.branch} />
      </span>
      <StatusWord text={statusWord(worker, true)} status={worker.status} />
      <div className="flex shrink-0 items-center gap-2">
        {worker.status === "waiting_for_person" ? (
          <Button
            type="button"
            size="sm"
            aria-label={`Answer ${name}`}
            onClick={() => openAgentSession(worker.key)}
          >
            Answer
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={`Open ${name}`}
            onClick={() => openAgentSession(worker.key)}
          >
            Open
          </Button>
        )}
        {isLive(worker) && <StopButton member={worker} name={name} />}
      </div>
    </li>
  );
}
