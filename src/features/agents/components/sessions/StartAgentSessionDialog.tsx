import { useEffect, useId, useMemo, useRef, useState } from "react";

import { toast } from "../../../../shared/toast";
import { Button } from "../../../../shared/ui/Button";
import { cn } from "../../../../shared/ui/cn";
import { Dialog } from "../../../../shared/ui/Dialog";
import { commandLine } from "../../acp/acpPresets";
import { isFullPath, resolveStoredPrograms } from "../../acp/agentPrograms";
import { ADD_AGAIN } from "../../acp/agentSession";
import { randomSuffix } from "../../acp/workerFolder";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import {
  AGENT_TITLE_LENGTH,
  isLiveStatus,
  startAgentSession,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../../state/useConnectedAgentsStore";
import { useProjectRepos } from "../../../projects/hooks/useProjectRepos";
import { leadSlug, startLeadSession } from "../../../projects/runtime/agentTeam";
import type { AgentTeam } from "../../../projects/state/projectTeam";
import { useProjectsStore, type Project } from "../../../projects/state/useProjectsStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { AgentFolderField } from "../AgentFolderField";
import { isBareName, programState, useFound } from "../programLookup";
import { LeadFolderInfo } from "./LeadFolderInfo";
import { leadStartRepos } from "./leadRepos";
import {
  FOLDER_NEEDED,
  LABEL_CLASS,
  LEAD_SANDBOX,
  noProgramText,
  openAgentSession,
  openAgentsSettings,
  sandboxSentence,
} from "./sessionText";
import { useStatuses } from "./useSessionStatuses";

/** No repositories ticked. */
const NONE_CHOSEN: ReadonlySet<string> = new Set();

/** The start dialog, while it is open. */
export function StartAgentSessionDialogHost() {
  const open = useStartAgentSessionStore((s) => s.open);
  const close = useStartAgentSessionStore((s) => s.close);
  if (!open) return null;
  return <StartAgentSessionDialog onClose={close} />;
}

/** Why the program of a paused agent can't start a session. */
export const PROGRAM_PAUSED = "Paused. Resume it in Settings › Agents.";

/** Why a profile can't start, or `null` when it can as far as RIM knows. */
function unavailable(
  profile: AgentProgramProfile,
  found: Map<string, string | null>,
  agents: readonly ConnectedAgent[],
): string | null {
  if (agents.some((agent) => agent.id === profile.agentId && agent.paused === true)) {
    return PROGRAM_PAUSED;
  }
  const state = programState(profile, found);
  if (state === "add_again") return ADD_AGAIN;
  if (state === "not_found") return `${profile.program} is not found on this computer.`;
  return null;
}

/** `names` joined with commas and a final "and". */
function joinNames(names: readonly string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The teams of `project` that can be led, when its agent teams are on and it has any. */
function teamsToLead(project: Project | null) {
  return project !== null && project.local.teams.on ? project.local.teams.teams : [];
}

/** How many agents run in the project, or 0 without one; re-renders whenever that changes. */
function useRunningInProject(projectId: string | null): number {
  const projectIds = useRunningAgentSessionsStore((s) => s.projectIds);
  const statuses = useStatuses(useRunningAgentSessionsStore((s) => s.sessions));
  return Object.entries(statuses).filter(
    ([key, status]) => projectId !== null && projectIds[key] === projectId && isLiveStatus(status),
  ).length;
}

/**
 * Picks an agent program and a folder, and starts a session there; in a project with agent teams
 * on, it can start the session as the lead of one of its teams instead, in a folder RIM makes.
 * Closing the dialog cancels a lead's start that still waits for that folder.
 */
export function StartAgentSessionDialog({ onClose }: { onClose: () => void }) {
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const agents = useConnectedAgentsStore((s) => s.agents);
  const names = useMemo(
    () => [...new Set(profiles.map((profile) => profile.program).filter(isBareName))].sort(),
    [profiles],
  );
  const found = useFound(names);
  const unresolved = profiles.some((profile) => profile.resolvedProgram === null);
  useEffect(() => {
    if (unresolved) void resolveStoredPrograms();
  }, [unresolved]);
  const from = useStartAgentSessionStore((s) => s.start);
  const projects = useProjectsStore((s) => s.projects);
  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => a.about.name.localeCompare(b.about.name)),
    [projects],
  );
  const [projectId, setProjectId] = useState<string | null>(from?.projectId ?? null);
  const project = projects.find((item) => item.id === projectId) ?? null;
  const projectName = project?.about.name ?? null;
  const [chosenId, setChosenId] = useState<string | null>(from?.profileId ?? null);
  const [folder, setFolder] = useState<string | null>(from?.folder ?? null);
  const [sessionName, setSessionName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const baseId = useId();
  const teams = teamsToLead(project);
  const toLead = from?.lead === true;
  const [leading, setLeading] = useState(toLead || typeof from?.teamId === "string");
  const [teamId, setTeamId] = useState<string | null>(from?.teamId ?? null);
  // The team chosen, else the first.
  const team = teams.find((item) => item.id === teamId) ?? teams[0] ?? null;
  const asLead = leading && team !== null;
  const [slugSuffix, setSlugSuffix] = useState(randomSuffix);
  const [starting, setStarting] = useState(false);
  // The state above reaches a second submit only after a render.
  const startingLead = useRef(false);
  const shown = useRef(true);
  const leadStart = useRef<AbortController | null>(null);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      leadStart.current?.abort();
    };
  }, []);
  const leadFolder = asLead ? (project?.local.folder ?? null) : null;
  const { check, checkAgain } = useProjectRepos(asLead ? projectId : null, leadFolder);
  const [chosenRepos, setChosenRepos] = useState(NONE_CHOSEN);
  const leadStarts = leadFolder === null ? null : leadStartRepos(check, chosenRepos);
  const running = useRunningInProject(projectId);
  const slug = team === null ? "" : leadSlug(team.name, sessionName, () => slugSuffix);

  const usable = profiles.filter((profile) => unavailable(profile, found, agents) === null);
  const chosen = usable.find((profile) => profile.id === chosenId) ?? usable[0] ?? null;
  const folderValue = folder ?? chosen?.defaultFolder ?? "";

  const opened = (key: string) => {
    const { onStarted } = useStartAgentSessionStore.getState();
    onClose();
    openAgentSession(key);
    onStarted?.(key);
  };

  const startLead = async () => {
    if (!chosen || projectId === null || team === null || leadStarts === null) return;
    startingLead.current = true;
    const controller = new AbortController();
    leadStart.current = controller;
    setStarting(true);
    const result = await startLeadSession(chosen, {
      projectId,
      teamId: team.id,
      name: sessionName,
      slug,
      repos: leadStarts.repos,
      signal: controller.signal,
    });
    startingLead.current = false;
    if (!result.ok) toast.error(result.message);
    if (!shown.current) return;
    if (result.ok) {
      opened(result.value);
      return;
    }
    // A folder of the refused start may be there already.
    setSlugSuffix(randomSuffix());
    setStarting(false);
  };

  const start = () => {
    if (!chosen || startingLead.current) return;
    if (asLead) {
      void startLead();
      return;
    }
    const path = folderValue.trim();
    if (!isFullPath(path)) {
      setProblem(FOLDER_NEEDED);
      return;
    }
    // A project removed while the dialog was open still keeps the session from reading as the
    // program's own identity.
    opened(startAgentSession(chosen, path, projectId, sessionName));
  };

  return (
    <Dialog
      open
      title={
        projectName !== null
          ? `Start a ${asLead ? "lead" : "session"} in ${showInvisibleCharacters(projectName)}`
          : "Start an agent session"
      }
      maxWidth="max-w-lg"
      onClose={onClose}
    >
      {profiles.length === 0 ? (
        <div className="space-y-3">
          <p className="text-sm text-rim-text-muted">{noProgramText(agents)}</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                onClose();
                openAgentsSettings();
              }}
            >
              Open Settings &gt; Agents
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          {sortedProjects.length > 0 && (
            <div>
              <label htmlFor={`${baseId}-project`} className={LABEL_CLASS}>
                Project
              </label>
              <select
                id={`${baseId}-project`}
                value={project?.id ?? ""}
                onChange={(event) => {
                  const picked = projects.find((item) => item.id === event.target.value) ?? null;
                  setProjectId(picked?.id ?? null);
                  setLeading(toLead);
                  setTeamId(null);
                  setChosenRepos(NONE_CHOSEN);
                  // A project brings its own agent and folder; no project keeps what is chosen.
                  if (picked) {
                    if (picked.local.profileId !== null) setChosenId(picked.local.profileId);
                    setFolder(picked.local.folder);
                  }
                  setProblem(null);
                }}
                className="w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition focus:border-rim-accent/40"
              >
                <option value="">No project</option>
                {sortedProjects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {showInvisibleCharacters(item.about.name)}
                  </option>
                ))}
              </select>
              {project && (
                <p className="mt-1 text-xs text-rim-text-muted">
                  The session reads in RIM only what {showInvisibleCharacters(project.about.name)}{" "}
                  allows.
                </p>
              )}
              {toLead && !project && (
                <p className="mt-1 text-xs text-rim-text-muted">
                  Pick a project to lead one of its agent teams.
                </p>
              )}
              {toLead && project && teams.length === 0 && (
                <p className="mt-1 text-xs text-rim-text-muted">
                  {showInvisibleCharacters(project.about.name)} has no agent teams. Add one in its
                  settings.
                </p>
              )}
            </div>
          )}
          {project && teams.length > 0 && (
            <LeadBox
              baseId={baseId}
              teams={teams}
              leading={asLead}
              team={team}
              onLeading={setLeading}
              onTeam={setTeamId}
            />
          )}
          <div>
            <label htmlFor={`${baseId}-name`} className={LABEL_CLASS}>
              {asLead ? "What it leads (optional)" : "Name (optional)"}
            </label>
            <input
              id={`${baseId}-name`}
              type="text"
              value={sessionName}
              maxLength={AGENT_TITLE_LENGTH}
              onChange={(event) => setSessionName(event.target.value)}
              placeholder="The agent names it from your first message"
              className="w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40"
            />
          </div>
          <fieldset className="min-w-0 space-y-1">
            <legend className={LABEL_CLASS}>Agent</legend>
            {profiles.map((profile) => {
              const reason = unavailable(profile, found, agents);
              const id = `${baseId}-${profile.id}`;
              return (
                <label
                  key={profile.id}
                  htmlFor={id}
                  className={cn(
                    "flex items-start gap-2 rounded-lg border border-rim-line px-3 py-2",
                    reason ? "opacity-60" : "cursor-pointer hover:bg-rim-panel-soft",
                  )}
                >
                  <input
                    id={id}
                    type="radio"
                    name={`${baseId}-agent`}
                    className="mt-1"
                    disabled={reason !== null}
                    checked={chosen?.id === profile.id}
                    onChange={() => {
                      setChosenId(profile.id);
                      setFolder(null);
                      setProblem(null);
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-rim-text">
                      {showInvisibleCharacters(profile.name)}
                    </span>
                    <code
                      title={commandLine(profile.program, profile.args)}
                      className="block truncate font-mono text-xs text-rim-text-muted"
                    >
                      {commandLine(profile.program, profile.args)}
                    </code>
                    {reason && <span className="block text-xs text-rim-warm">{reason}</span>}
                  </span>
                </label>
              );
            })}
          </fieldset>
          {asLead ? (
            <>
              {leadFolder === null ? (
                <p role="alert" className="text-sm text-rim-danger">
                  The project has no folder. Choose one in its settings.
                </p>
              ) : (
                <LeadFolderInfo
                  check={check}
                  onCheckAgain={checkAgain}
                  branch={`rim/${slug}`}
                  chosen={chosenRepos}
                  onChoose={setChosenRepos}
                />
              )}
              {running > 0 && (
                <p className="text-xs text-rim-text-muted">
                  {running === 1 ? "1 agent already runs" : `${running} agents already run`} in this
                  project.
                </p>
              )}
              <p className="text-xs text-rim-text-muted">{LEAD_SANDBOX}</p>
            </>
          ) : (
            <>
              <AgentFolderField
                label="Folder"
                value={folderValue}
                onChange={(value) => {
                  setFolder(value);
                  setProblem(null);
                }}
                hint="The full path of the folder the agent works in."
                invalid={problem !== null}
                describedBy={problem !== null ? `${baseId}-problem` : undefined}
              />
              <p className="text-xs text-rim-text-muted">
                {sandboxSentence(folderValue.trim() !== "" ? folderValue.trim() : "that folder")}
              </p>
            </>
          )}
          {problem !== null && (
            <p id={`${baseId}-problem`} role="alert" className="text-sm text-rim-danger">
              {problem}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={chosen === null || (asLead && leadStarts === null)}
              isLoading={starting}
            >
              {asLead ? "Start lead" : "Start"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/**
 * "Lead a team" in the start dialog: the checkbox, the team select, and what a lead of the chosen
 * team may do.
 */
function LeadBox({
  baseId,
  teams,
  leading,
  team,
  onLeading,
  onTeam,
}: {
  baseId: string;
  teams: readonly AgentTeam[];
  leading: boolean;
  /** The team chosen to lead, or `null` when none can be. */
  team: AgentTeam | null;
  onLeading: (checked: boolean) => void;
  onTeam: (teamId: string) => void;
}) {
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const allowed = team
    ? profiles
        .filter((profile) => team.programs[profile.id] !== undefined)
        .map((profile) => showInvisibleCharacters(profile.name))
    : [];
  return (
    <div className="space-y-2 rounded-lg border border-rim-line px-3 py-2">
      <div className="flex items-start gap-2">
        <input
          id={`${baseId}-lead`}
          type="checkbox"
          checked={leading}
          onChange={(event) => onLeading(event.target.checked)}
          className="mt-1 accent-rim-accent"
        />
        <div className="min-w-0">
          <label htmlFor={`${baseId}-lead`} className="block text-sm text-rim-text">
            Lead a team
          </label>
        </div>
      </div>
      {leading && (
        <div>
          <label htmlFor={`${baseId}-team`} className={LABEL_CLASS}>
            Team
          </label>
          <select
            id={`${baseId}-team`}
            value={team?.id ?? ""}
            onChange={(event) => onTeam(event.target.value)}
            aria-describedby={team ? `${baseId}-team-about` : undefined}
            className="w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition focus:border-rim-accent/40"
          >
            {teams.map((item) => (
              <option key={item.id} value={item.id}>
                {showInvisibleCharacters(item.name)}
              </option>
            ))}
          </select>
          {team && (
            <p id={`${baseId}-team-about`} className="mt-1 text-xs text-rim-text-muted">
              {allowed.length > 0
                ? `Can start ${joinNames(allowed)} as workers, up to ${team.maxWorkers} at once.`
                : "Can't start any program as a worker yet. Choose them in the team's settings."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
