import { ArrowLeft, Loader2, Settings } from "lucide-react";
import { useEffect, useState } from "react";

import { goUpTo } from "../../../shell/navigation/history";
import { useShellStore } from "../../../shell/state/useShellStore";
import { AgentSessionList } from "../../agents/components/sessions/AgentSessionList";
import { useAgentSessionRows } from "../../agents/components/sessions/useAgentSessionRows";
import { useOwnRimConnectionsOff } from "../../agents/components/sessions/useSessionStatuses";
import { START_AGENT_SESSION } from "../../commands/runtime/appCommands/agentCommandIds";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { PageBar } from "../../agents/components/sessions/AgentSessionsPage";
import { Button } from "../../../shared/ui/Button";
import { agentAvailable } from "../../agent/agentAvailability";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { showConversation } from "../../conversations/hooks/useOpenConversation";
import { FailedWorkspaceLine, MentionRow } from "../../home/components/HomeSections";
import { openWorkspace } from "../../home/openWorkspace";
import { CHANNEL_GONE, WORKSPACE_GONE, type ProjectChannels } from "../hooks/useProjectChannels";
import { useProjectNews, type LoadedProjectNews } from "../hooks/useProjectNews";
import { useSyncProjectsOnOpen } from "../api/useProjectSync";
import { counted, placesInWords, workspaceIdsOf } from "../state/projectPlaces";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { BriefCard, BriefMeButton, ReadsOffDialog } from "./BriefCard";
import { HandoffNoteView } from "./HandoffNoteView";
import { ReadWarningLine } from "./ProjectAgentsSection";
import { ProjectLinks } from "./ProjectLinks";
import { ProjectNameButton } from "./ProjectNameButton";
import { ProjectSettings } from "./ProjectSettings";
import { ProjectTeams } from "./ProjectTeams";
import { AGENT_PARTS_DESKTOP_ONLY, notSyncedLine } from "./projectPageText";
import { ProjectsPage } from "./ProjectsPage";

/** The mentions shown at first, and added by each "Show more". */
const MENTIONS_PAGE = 20;

const ROW_BUTTON =
  "flex w-full items-baseline gap-3 rounded px-2 text-left text-sm text-rim-text transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent";

/** One project's page or its settings; the list of projects when there is no such project. */
export function ProjectPage({ id, page }: { id: string; page?: "settings" }) {
  useSyncProjectsOnOpen();
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === id));
  if (!project) return <ProjectsPage />;
  return page === "settings" ? (
    <ProjectSettings project={project} />
  ) : (
    <ProjectOverview project={project} />
  );
}

/**
 * What is new in the project's places, and the places, folder and links it keeps together.
 * Without the agent, as on the web, it leaves out the brief, notes, sessions and folder.
 */
function ProjectOverview({ project }: { project: Project }) {
  const { id } = project;
  const { places, ...news } = useProjectNews(project);
  const refused = useProjectsStore((s) => s.sync.refused[id]);
  const agentParts = agentAvailable();
  useEffect(() => useProjectsStore.getState().opened(id), [id]);

  return (
    <div className="flex h-full flex-col">
      <PageBar>
        <button
          type="button"
          onClick={() => goUpTo({ kind: "projects" })}
          className="flex items-center gap-1.5 rounded p-1 text-sm text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
          All projects
        </button>
      </PageBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="@container mx-auto max-w-5xl px-4 py-6 sm:px-6">
          <header className="mb-6 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold text-rim-text">
                <ProjectNameButton name={showInvisibleCharacters(project.about.name)} />
              </h1>
              <p className="mt-1 break-words text-sm text-rim-text-muted">
                {placesInWords(project.about.places, places.labelOf, places.titleOf)}
              </p>
              {refused !== undefined && (
                <p className="mt-1 break-words text-sm text-rim-warm">{notSyncedLine(refused)}</p>
              )}
              {agentParts ? (
                <OwnConnectionsLine projectId={id} />
              ) : (
                <p className="mt-1 text-sm text-rim-text-muted">{AGENT_PARTS_DESKTOP_ONLY}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {agentParts && (
                <>
                  <BriefMeButton project={project} />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void runCommandFromClick(START_AGENT_SESSION)}
                  >
                    New session
                  </Button>
                </>
              )}
              <button
                type="button"
                aria-label="Project settings"
                title="Project settings"
                onClick={() =>
                  useShellStore.getState().setMainSurface({ kind: "project", id, page: "settings" })
                }
                className="shrink-0 rounded-lg border border-rim-line-strong bg-rim-void p-2 text-rim-text-muted transition hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rim-accent"
              >
                <Settings aria-hidden className="h-4 w-4" />
              </button>
            </div>
          </header>
          <div className="grid grid-cols-1 gap-x-12 gap-y-8 @min-[960px]:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="min-w-0 space-y-8">
              {agentParts && project.local.teams.on && (
                <ProjectTeams project={project} channelTitle={places.titleOf} />
              )}
              {agentParts && <BriefCard project={project} />}
              <NewInChannels project={project} news={news} places={places} />
              {agentParts && <HandoffNoteView project={project} />}
            </div>
            <div className="min-w-0 space-y-8">
              {agentParts && <SessionsSection project={project} />}
              <PlacesSection project={project} places={places} />
              <section aria-labelledby="project-folder" className="space-y-2">
                <h2 id="project-folder" className="text-sm font-semibold text-rim-text">
                  {agentParts ? "Folder and links" : "Links"}
                </h2>
                {agentParts && project.local.folder !== null && (
                  <p className="break-all font-mono text-xs text-rim-text">
                    {showInvisibleCharacters(project.local.folder)}
                  </p>
                )}
                <ProjectLinks project={project} />
              </section>
            </div>
          </div>
        </div>
      </div>
      {agentParts && <ReadsOffDialog projectId={id} />}
    </div>
  );
}

/** One line saying that a running session found Claude Code's own connections to RIM. */
function OwnConnectionsLine({ projectId }: { projectId: string }) {
  const names = useOwnRimConnectionsOff(projectId);
  if (names.length === 0) return null;
  return (
    <div className="mt-1">
      <ReadWarningLine warning={{ kind: "claude_own", names }} />
    </div>
  );
}

/** The project's sessions, the running ones first, with New session and All sessions. */
function SessionsSection({ project }: { project: Project }) {
  const { rows } = useAgentSessionRows({ projectId: project.id });
  return (
    <section aria-labelledby="project-sessions" className="space-y-2">
      <h2 id="project-sessions" className="text-sm font-semibold text-rim-text">
        Sessions
      </h2>
      <AgentSessionList
        rows={rows}
        project={{
          id: project.id,
          profileId: project.local.profileId,
          folder: project.local.folder,
        }}
      />
    </section>
  );
}

/** The project's unread mentions and replies, then a row for each place with unread messages. */
function NewInChannels({
  project,
  news,
  places,
}: {
  project: Project;
  news: LoadedProjectNews;
  places: ProjectChannels;
}) {
  const [shown, setShown] = useState(MENTIONS_PAGE);
  const { mentions, rows, failed, isPending } = news;
  const empty = mentions.length === 0 && rows.length === 0;
  const nameWorkspaces = workspaceIdsOf(project.about.places).length > 1;
  return (
    <section aria-labelledby="project-news" className="min-w-0">
      <h2
        id="project-news"
        className="mb-2 border-b border-rim-line pb-2 text-base font-semibold text-rim-text"
      >
        New in its channels
      </h2>
      {empty && isPending && (
        <p role="status" className="flex items-center gap-2 text-sm text-rim-text-muted">
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          Loading…
        </p>
      )}
      {empty && !isPending && failed.length === 0 && (
        <p className="text-sm text-rim-text-muted">Nothing new.</p>
      )}
      {mentions.length > 0 && (
        <ul aria-label="Mentions and replies" className="space-y-0.5">
          {mentions.slice(0, shown).map((item) => (
            <MentionRow
              key={item.id}
              item={item}
              workspaceName={nameWorkspaces ? places.labelOf(item.serverId) : undefined}
            />
          ))}
        </ul>
      )}
      {mentions.length > shown && (
        <button
          type="button"
          onClick={() => setShown(shown + MENTIONS_PAGE)}
          className="w-full rounded-lg px-2 py-1.5 text-xs text-rim-text-muted transition hover:bg-white/5 hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          Show more
        </button>
      )}
      {rows.length > 0 && (
        <ul aria-label="New messages">
          {rows.map((row) => {
            const whole = row.kind === "workspace";
            const label = places.labelOf(row.workspaceId);
            return (
              <li
                key={whole ? row.workspaceId : row.conversationId}
                className="border-t border-rim-line first:border-t-0"
              >
                <button
                  type="button"
                  onClick={() =>
                    whole
                      ? openWorkspace(row.workspaceId)
                      : showConversation(row.conversationId, row.workspaceId)
                  }
                  className={`${ROW_BUTTON} py-2.5`}
                >
                  <span className="min-w-8 shrink-0 text-center font-semibold">{row.count}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {whole
                      ? label
                      : `#${places.titleOf(row.workspaceId, row.conversationId) ?? "channel"}`}
                  </span>
                  {whole ? (
                    <span className="shrink-0 text-xs text-rim-text-muted">
                      in {counted(row.channels, "channel")}
                    </span>
                  ) : (
                    nameWorkspaces && (
                      <span className="max-w-[40%] truncate text-xs text-rim-text-muted">
                        {label}
                      </span>
                    )
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {failed.map(({ workspace, retry }) => (
        <FailedWorkspaceLine
          key={workspace.id}
          label={showInvisibleCharacters(workspace.label)}
          onRetry={retry}
        />
      ))}
    </section>
  );
}

/** Each place the project covers, opening it; one the person can't see any more only says so. */
function PlacesSection({ project, places }: { project: Project; places: ProjectChannels }) {
  const rows = workspaceIdsOf(project.about.places).flatMap((workspaceId) => {
    const place = project.about.places[workspaceId];
    const label = places.labelOf(workspaceId);
    const known = places.channels[workspaceId];
    const workspaceGone = !known && !places.isPending;
    if (place.all) {
      return [
        {
          key: workspaceId,
          name: workspaceGone ? WORKSPACE_GONE : label,
          note: "whole workspace",
          open: known ? () => openWorkspace(workspaceId) : null,
        },
      ];
    }
    return place.channelIds.map((channelId) => {
      const title = places.titleOf(workspaceId, channelId);
      const gone = title === null && (workspaceGone || known?.complete === true);
      return {
        key: channelId,
        name: title !== null ? `#${title}` : gone ? CHANNEL_GONE : "#channel",
        note: workspaceGone ? "" : label,
        open: gone || !known ? null : () => showConversation(channelId, workspaceId),
      };
    });
  });
  return (
    <section aria-labelledby="project-channels" className="space-y-2">
      <h2 id="project-channels" className="text-sm font-semibold text-rim-text">
        Channels
      </h2>
      <ul className="-mx-2">
        {rows.map(({ key, name, note, open }) => (
          <li key={key}>
            {open ? (
              <button type="button" onClick={open} className={`${ROW_BUTTON} py-1.5`}>
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <span className="max-w-[50%] truncate text-xs text-rim-text-muted">{note}</span>
              </button>
            ) : (
              <p className="flex items-baseline gap-3 px-2 py-1.5 text-sm text-rim-text-muted">
                <span className="min-w-0 flex-1">{name}</span>
                <span className="max-w-[50%] truncate text-xs">{note}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
