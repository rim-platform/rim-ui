import { logger } from "../../../core/logger";
import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { disconnectAgent } from "../../agents/acp/agentPrograms";
import { openAgentsSettings } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useAgentRecordStore } from "../../agents/state/useAgentRecordStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useProjectChannels } from "../hooks/useProjectChannels";
import {
  projectAgentRows,
  projectReadWarnings,
  warningSentence,
  type ReadWarning,
} from "../state/projectAgents";
import { placesInWords } from "../state/projectPlaces";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { ProjectReadCheck } from "./ProjectReadCheck";
import { formatDateTime } from "../../../shared/utils/formatTime";

/** A warning in the warm tone, with a link to Settings > Agents where it names a connection. */
export function ReadWarningLine({ warning }: { warning: ReadWarning }) {
  const shown: ReadWarning =
    warning.kind === "claude_own"
      ? { kind: "claude_own", names: warning.names.map(showInvisibleCharacters) }
      : warning;
  return (
    <p className="text-sm text-rim-warm">
      {warningSentence(shown)}
      {warning.kind !== "claude_unreadable" && (
        <>
          {" "}
          <button
            type="button"
            onClick={openAgentsSettings}
            className="rounded text-rim-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            See that connection
          </button>
        </>
      )}
    </p>
  );
}

/** "Agents can read" and the project's places in words, as the read checkbox says it. */
function readLabel(words: string): string {
  return `Agents can read ${words.replace(/^All of /u, "all of ")}`;
}

/**
 * What agents can read in a project: the switch that lets its agents read its places, each
 * program's identity in the project with its last read and Disconnect, and the warnings about
 * what else can read.
 */
export function ProjectAgentsSection({ project }: { project: Project }) {
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const agents = useConnectedAgentsStore((s) => s.agents);
  const entries = useAgentRecordStore((s) => s.entries);
  const places = useProjectChannels([project]);
  const rows = projectAgentRows(project, profiles, agents, entries);
  const warnings = projectReadWarnings(project, rows, profiles, agents);
  const { about, local } = project;

  const setRead = (agentsRead: boolean) =>
    useProjectsStore.getState().change(project.id, {
      name: about.name,
      places: about.places,
      folder: local.folder,
      profileId: local.profileId,
      model: local.model,
      agentsRead,
    });

  const disconnect = (agentId: string, name: string) => {
    void disconnectAgent(agentId)
      .then(() => toast.success(`Disconnected ${name} in this project`))
      .catch(() => {
        logger.warn("[RIM:projects] could not disconnect a project identity");
        toast.error("It could not be disconnected");
      });
  };

  return (
    <section
      aria-labelledby={`project-reads-${project.id}`}
      className="grid gap-4 border-t border-rim-line pt-6 sm:grid-cols-[12rem_minmax(0,1fr)]"
    >
      <div>
        <h2 id={`project-reads-${project.id}`} className="text-base font-semibold text-rim-text">
          What agents can read
        </h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          Only in this project. Other projects keep their own.
        </p>
      </div>
      <div className="min-w-0 space-y-3">
        <ProjectReadCheck
          places={about.places}
          checked={local.agentsRead}
          onChange={setRead}
          label={readLabel(placesInWords(about.places, places.labelOf, places.titleOf))}
        />
        {rows.length > 0 && (
          <ul
            aria-label="Agents in this project"
            className="divide-y divide-rim-line border-y border-rim-line"
          >
            {rows.map((row) => {
              const name = showInvisibleCharacters(row.name);
              return (
                <li key={row.agentId} className="flex flex-wrap items-center gap-3 py-2">
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="break-words text-sm font-medium text-rim-text">{name}</div>
                    <div className="text-xs text-rim-text-muted">
                      {row.lastReadAt === null
                        ? "No reads yet"
                        : `Last read ${formatDateTime(row.lastReadAt)}`}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-label={`Disconnect ${name} in this project`}
                    onClick={() => disconnect(row.agentId, name)}
                  >
                    Disconnect
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {warnings.map((warning, index) => (
          <ReadWarningLine key={`${warning.kind}-${index}`} warning={warning} />
        ))}
      </div>
    </section>
  );
}
