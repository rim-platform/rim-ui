import { ChevronDown, ChevronRight, GitBranch } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { useShellStore } from "../../../shell/state/useShellStore";
import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { agentAvailable } from "../../agent/agentAvailability";
import { backgroundStopText } from "../../agents/acp/backgroundTasks";
import { BackgroundCount } from "../../agents/components/sessions/sessionParts";
import { openAgentSession } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import {
  agentSessionOf,
  askToStopAgentSession,
  requestStopAgentSession,
  stopAgentSession,
  useRunningAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../agents/state/useStartAgentSessionStore";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import { useEndedLeadRows } from "../hooks/useEndedLeadRows";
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
import { EndedLeads } from "./EndedLeads";
import { LeadBranch } from "./LeadBranch";
import { PastFold } from "./PastEntryParts";
import { PastOfTeams, PastWorkers } from "./PastWorkers";

/** What the section says under its teams. */
const TEAMS_FOOTNOTE =
  "Workers run as you, with their own tools and permission settings. Only you answer what they ask. They stop and go away when their own lead ends, and their branches stay.";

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

/** How many leads are starting, in words, or `null` when none is. */
function startingText(count: number): string | null {
  return count === 0 ? null : `${counted(count, "lead")} starting`;
}

/** What each lead of the folded team does and how many workers it runs. */
function leadsSummary({ leads, startingLeads }: TeamView): string {
  const starting = startingText(startingLeads);
  const each = leads.map(
    (lead) =>
      `${showInvisibleCharacters(lead.name)}: ${STATUS_WORDS[lead.status].toLowerCase()}, ${counted(lead.runningWorkers, "worker")}`,
  );
  if (starting !== null) each.push(starting);
  return each.length === 0 ? "No lead running" : each.join(" · ");
}

/** What a team runs, its limit, its report channel and context, on the line of its name. */
function teamLine(view: TeamView, channelTitle: ChannelTitle): string {
  const { team, leads, startingLeads, runningWorkers } = view;
  const report = team.reportChannel;
  const reportTitle = report ? channelTitle(report.workspaceId, report.channelId) : null;
  const starting = startingText(startingLeads);
  const running =
    leads.length > 0
      ? `${counted(leads.length, "lead")} · ${counted(runningWorkers, "worker")} running`
      : starting === null
        ? "No lead running"
        : null;
  return [
    running,
    starting,
    `up to ${counted(team.maxWorkers, "worker")} per lead`,
    report ? `reports to #${reportTitle ?? "channel"}` : null,
    contextTotal(view),
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

/** What stopping the whole team ends, as its confirmation says it. */
function stopTeamText({ leads, startingLeads, runningWorkers }: TeamView): string {
  const running = [
    leads.length === 0
      ? null
      : leads.length === 1
        ? "its lead"
        : leads.length === 2
          ? "both leads"
          : `all ${leads.length} leads`,
    runningWorkers === 0 ? null : counted(runningWorkers, "worker"),
  ]
    .filter((part) => part !== null)
    .join(" and ");
  const one = leads.length + runningWorkers === 1;
  return [
    running === ""
      ? null
      : `${running[0].toUpperCase()}${running.slice(1)} ${one ? "stops" : "stop"}.`,
    startingLeads === 0
      ? null
      : startingLeads === 1
        ? "The lead that is starting is cancelled."
        : `The ${startingLeads} leads that are starting are cancelled.`,
    "Folders and branches stay.",
  ]
    .filter((part) => part !== null)
    .join(" ");
}

/** What stopping `member` ends, as its confirmation says it. */
function stopText(member: TeamMemberView): string {
  const snapshot = agentSessionOf(member.key)?.getSnapshot();
  const inTurn = member.status === "working" || member.status === "waiting_for_person";
  return [
    inTurn
      ? `${member.name} is in the middle of a turn. Stopping ends the agent program, and what it was doing stops where it is.`
      : null,
    snapshot ? backgroundStopText(snapshot.background, snapshot.transcript) : null,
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
 * that start, open, answer and stop them, its ended leads and past workers, and those of teams
 * since removed. With teams off, only the project's ended leads and past workers, if it has any.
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
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  if (!agentAvailable()) return null;
  if (!project.local.teams.on) return <ProjectPast projectId={id} />;
  const confirming =
    stopConfirmKey === null
      ? undefined
      : views.flatMap(membersOf).find((member) => member.key === stopConfirmKey);
  const confirmingLead = views.some((view) => view.leads.some((lead) => lead === confirming));
  const stopping = views.find((view) => view.team.id === stoppingId);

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
          <RemovedTeamsPast project={project} />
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
                onStop={() => setStoppingId(view.team.id)}
              />
            ))}
          </ul>
          <RemovedTeamsPast project={project} />
          <p className="text-xs text-rim-text-muted">{TEAMS_FOOTNOTE}</p>
        </>
      )}
      {stopping && (
        <ConfirmActionDialog
          title={`Stop the ${showInvisibleCharacters(stopping.team.name)} team?`}
          description={stopTeamText(stopping)}
          confirmLabel="Stop team"
          danger
          onConfirm={() => {
            void stopTeam(id, stopping.team.id);
            setStoppingId(null);
          }}
          onClose={() => setStoppingId(null)}
        />
      )}
      {confirming && (
        <ConfirmActionDialog
          title={`Stop ${showInvisibleCharacters(confirming.name)}?`}
          description={stopText(confirming)}
          confirmLabel={confirmingLead ? "Stop lead" : "Stop"}
          danger
          onConfirm={() => void stopAgentSession(confirming.key)}
          onClose={() => useRunningAgentSessionsStore.setState({ stopConfirmKey: null })}
        />
      )}
    </section>
  );
}

/** What a list that may hold ended leads beside past workers is called. */
function pastLabel(leads: number): string {
  return leads === 0 ? "Past workers" : "Past leads and workers";
}

/**
 * Every past worker and ended lead of the project, each with its team's name, under a heading of its
 * own; for a project with teams off. Nothing when there are none.
 */
function ProjectPast({ projectId }: { projectId: string }) {
  const workers = useEndedWorkers(projectId);
  const leads = useEndedLeadRows(projectId);
  if (workers.length === 0 && leads.length === 0) return null;
  return (
    <section aria-labelledby="project-past-workers" className="min-w-0 space-y-3">
      <div className="border-b border-rim-line pb-2">
        <h2 id="project-past-workers" className="text-base font-semibold text-rim-text">
          {pastLabel(leads.length)}
        </h2>
      </div>
      <div>
        <PastOfTeams workers={workers} leads={leads} />
      </div>
    </section>
  );
}

/**
 * The past workers and ended leads of the project's teams that were removed, each with its team's
 * name, under a fold of their own; nothing when there are none.
 */
function RemovedTeamsPast({ project }: { project: Project }) {
  const endedWorkers = useEndedWorkers(project.id);
  const endedLeads = useEndedLeadRows(project.id);
  const teams = project.local.teams.teams;
  const kept = useMemo(() => new Set(teams.map((team) => team.id)), [teams]);
  const workers = endedWorkers.filter((worker) => !kept.has(worker.teamId));
  const leads = endedLeads.filter((lead) => !kept.has(lead.teamId));
  if (workers.length === 0 && leads.length === 0) return null;
  return (
    <PastFold
      foldKey={teamFoldKey(project.id, "removed")}
      label={
        <>
          {pastLabel(leads.length)} of removed teams
          <span className="text-xs font-normal text-rim-text-muted">
            · {workers.length + leads.length}
          </span>
        </>
      }
      heading="h3"
      className="rounded-lg border border-rim-line bg-rim-panel px-3 py-2"
    >
      <PastOfTeams workers={workers} leads={leads} />
    </PastFold>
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
  const { team, leads, startingLeads, waiting } = view;
  const foldKey = teamFoldKey(projectId, team.id);
  const folded = useTeamFoldStore((s) => s.folded[foldKey] === true);
  const toggle = useTeamFoldStore((s) => s.toggle);
  const bodyId = useId();
  const name = showInvisibleCharacters(team.name);
  const workerKeys = useMemo(
    () => leads.flatMap((lead) => lead.workers.map((worker) => worker.key)),
    [leads],
  );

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
        <span className="min-w-0 flex-1 text-xs text-rim-text-muted">
          {teamLine(view, channelTitle)}
        </span>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {(leads.length > 0 || startingLeads > 0) && (
            <Button type="button" size="sm" variant="danger" onClick={onStop}>
              Stop team…
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={`Start a lead of ${name}`}
            onClick={() => startLead(projectId, team.id)}
          >
            Start a lead…
          </Button>
        </div>
      </div>
      {folded ? (
        <div
          id={bodyId}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rim-line px-3 py-2"
        >
          <p className="min-w-0 flex-1 text-xs text-rim-text-muted">
            {leadsSummary(view)}
            {waiting.length > 0 && (
              <span className="text-rim-warm">
                {` · ${waiting.length} ${waiting.length === 1 ? "waits" : "wait"} for you`}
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
          <ul className="divide-y divide-rim-line border-t border-rim-line px-3">
            {leads.length === 0 && startingLeads === 0 && (
              <li className="py-2 text-xs text-rim-text-muted">No lead running.</li>
            )}
            {leads.map((lead) => (
              <LeadBlock key={lead.key} lead={lead} maxWorkers={team.maxWorkers} />
            ))}
            {startingLeads > 0 && (
              <li className="py-2 text-xs text-rim-text-muted">
                {startingText(startingLeads)}: git is making{" "}
                {startingLeads === 1 ? "its folder" : "their folders"}.
              </li>
            )}
          </ul>
          <EndedLeads projectId={projectId} teamId={team.id} />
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

/**
 * Stops a member of a team: a worker at once unless it is in a turn or runs something in the
 * background, a lead always after asking.
 *
 * @param lead - Whether the member is a lead.
 */
function StopButton({
  member,
  name,
  lead,
}: {
  member: TeamMemberView;
  name: string;
  lead: boolean;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      aria-label={`Stop ${name}`}
      className="border-rim-danger/50 text-rim-danger hover:text-rim-danger"
      onClick={() =>
        lead ? askToStopAgentSession(member.key) : requestStopAgentSession(member.key)
      }
    >
      {lead ? "Stop…" : "Stop"}
    </Button>
  );
}

/**
 * One running lead: its title, status, Open and Stop, and under it its program, model, how many of
 * its workers run, where it works and the workers it started.
 *
 * @param maxWorkers - How many workers it may run at once without asking.
 */
function LeadBlock({ lead, maxWorkers }: { lead: LeadView; maxWorkers: number }) {
  const name = showInvisibleCharacters(lead.name);
  return (
    <li aria-label={`${name}, lead`} className="py-2">
      <div className="flex items-center gap-x-3 py-1">
        <StatusDot status={lead.status} />
        <MemberName name={name} />
        <StatusWord text={statusWord(lead, false)} status={lead.status} />
        <BackgroundCount sessionKey={lead.key} />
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
          <StopButton member={lead} name={name} lead />
        </div>
      </div>
      <p className="break-words pl-5 text-xs text-rim-text-muted">
        {`Lead · ${showInvisibleCharacters(lead.program)} · ${modelText(lead.model)} · ${lead.runningWorkers} of ${counted(maxWorkers, "worker")}`}
      </p>
      <LeadPlace lead={lead} />
      {lead.workers.length > 0 ? (
        <ul aria-label={`${name}'s workers`} className="mt-1 space-y-1">
          {lead.workers.map((worker) => (
            <WorkerRow key={worker.key} worker={worker} />
          ))}
        </ul>
      ) : (
        <p className="mt-1 pl-5 text-xs text-rim-text-muted">No workers yet.</p>
      )}
    </li>
  );
}

/** Where a lead works: its branch and what it started from or is in, or the project's folder. */
function LeadPlace({ lead }: { lead: LeadView }) {
  return (
    <p className="flex items-start gap-1.5 pl-5 text-xs text-rim-text-muted">
      <GitBranch aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rim-text-faint" />
      {lead.branch === null ? (
        "Project's folder"
      ) : (
        <span className="min-w-0 break-words">
          <LeadBranch branch={lead.branch} baseBranch={lead.baseBranch} repos={lead.repos} />
        </span>
      )}
    </p>
  );
}

/** A member's name on one line, cut when it is long, with the whole of it on hover. */
function MemberName({ name }: { name: string }) {
  return (
    <span title={name} className="min-w-0 flex-1 truncate text-sm text-rim-text">
      {name}
    </span>
  );
}

/** A worker's branch after its model; nothing when it has none. */
function BranchText({ branch }: { branch: string | null }) {
  if (branch === null) return null;
  return (
    <>
      {" · "}
      <span className="break-all font-mono">{showInvisibleCharacters(branch)}</span>
    </>
  );
}

/**
 * One worker, indented: its name, status, Answer or Open, and Stop, and under it its program, model
 * and branch.
 */
function WorkerRow({ worker }: { worker: TeamMemberView }) {
  const name = showInvisibleCharacters(worker.name);
  return (
    <li className="py-1 pl-5">
      <div className="flex items-center gap-x-3">
        <StatusDot status={worker.status} />
        <MemberName name={name} />
        <StatusWord text={statusWord(worker, true)} status={worker.status} />
        <BackgroundCount sessionKey={worker.key} />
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
          {isLive(worker) && <StopButton member={worker} name={name} lead={false} />}
        </div>
      </div>
      <p className="pl-5 text-xs text-rim-text-muted">
        {`${showInvisibleCharacters(worker.program)} · ${modelText(worker.model)}`}
        <BranchText branch={worker.branch} />
      </p>
    </li>
  );
}
