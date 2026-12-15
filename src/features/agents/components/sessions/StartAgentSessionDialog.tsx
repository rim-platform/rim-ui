import { useEffect, useId, useMemo, useState } from "react";

import { Button } from "../../../../shared/ui/Button";
import { cn } from "../../../../shared/ui/cn";
import { Dialog } from "../../../../shared/ui/Dialog";
import { commandLine } from "../../acp/acpPresets";
import { isFullPath, resolveStoredPrograms } from "../../acp/agentPrograms";
import { ADD_AGAIN } from "../../acp/agentSession";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import { AGENT_TITLE_LENGTH, startAgentSession } from "../../state/useAgentSessionsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../../state/useConnectedAgentsStore";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { AgentFolderField } from "../AgentFolderField";
import { isBareName, programState, useFound } from "../programLookup";
import {
  ADD_PROGRAM_FIRST,
  FOLDER_NEEDED,
  openAgentSession,
  openAgentsSettings,
  sandboxSentence,
} from "./sessionText";

const LABEL_CLASS = "mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint";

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

/** Picks an agent program and a folder, and starts a session there. */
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

  const usable = profiles.filter((profile) => unavailable(profile, found, agents) === null);
  const chosen = usable.find((profile) => profile.id === chosenId) ?? usable[0] ?? null;
  const folderValue = folder ?? chosen?.defaultFolder ?? "";

  const start = () => {
    if (!chosen) return;
    const path = folderValue.trim();
    if (!isFullPath(path)) {
      setProblem(FOLDER_NEEDED);
      return;
    }
    // A project removed while the dialog was open still keeps the session from reading as the
    // program's own identity.
    const key = startAgentSession(chosen, path, projectId, sessionName);
    const { onStarted } = useStartAgentSessionStore.getState();
    onClose();
    openAgentSession(key);
    onStarted?.(key);
  };

  return (
    <Dialog
      open
      title={
        projectName !== null
          ? `Start a session in ${showInvisibleCharacters(projectName)}`
          : "Start an agent session"
      }
      maxWidth="max-w-lg"
      onClose={onClose}
    >
      {profiles.length === 0 ? (
        <div className="space-y-3">
          <p className="text-sm text-rim-text-muted">{ADD_PROGRAM_FIRST}</p>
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
            </div>
          )}
          <div>
            <label htmlFor={`${baseId}-name`} className={LABEL_CLASS}>
              Name (optional)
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
          {problem !== null && (
            <p id={`${baseId}-problem`} role="alert" className="text-sm text-rim-danger">
              {problem}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={chosen === null}>
              Start
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
