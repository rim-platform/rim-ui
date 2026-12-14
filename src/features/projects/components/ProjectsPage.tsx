import { Button } from "../../../shared/ui/Button";
import { useShellStore } from "../../../shell/state/useShellStore";
import { PageBar } from "../../agents/components/sessions/AgentSessionsPage";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { NEW_PROJECT } from "../../commands/runtime/appCommands/projectCommandIds";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { useSyncProjectsOnOpen } from "../api/useProjectSync";
import { useProjectsNews, type LoadedProjectNews } from "../hooks/useProjectNews";
import { noteHeadline } from "../state/handoffNote";
import { counted, placesInWords } from "../state/projectPlaces";
import { useProjectsStore, type Project } from "../state/useProjectsStore";

/**
 * What is new in a project, in words: its mentions and messages, or that there is nothing.
 *
 * @param inline - Whether the parts run on one line, "2 mentions, 22 new messages", rather than
 *   one to a line.
 */
export function NewsInWords({ news, inline }: { news: LoadedProjectNews; inline?: boolean }) {
  const { mentionCount, messageCount, failed, isPending } = news;
  if (mentionCount === 0 && messageCount === 0) {
    if (isPending) return <span className="text-rim-text-faint">Loading…</span>;
    if (failed.length === 0) return <span className="text-rim-text-muted">Nothing new</span>;
  }
  const part = inline ? "" : "block ";
  return (
    <>
      {mentionCount > 0 && (
        <span className={`${part}text-rim-warm`}>{counted(mentionCount, "mention")}</span>
      )}
      {inline && mentionCount > 0 && messageCount > 0 && <span className="text-rim-text">, </span>}
      {messageCount > 0 && (
        <span className={`${part}text-rim-text`}>{counted(messageCount, "new message")}</span>
      )}
      {failed.length > 0 && (
        <span className={`${part}text-rim-text-muted`}>
          {inline && (mentionCount > 0 || messageCount > 0) ? ". " : ""}Couldn&apos;t load
          everything
        </span>
      )}
    </>
  );
}

function ProjectRow({
  project,
  news,
  places,
}: {
  project: Project;
  news: LoadedProjectNews;
  places: string;
}) {
  const latest = project.local.notes[0];
  const headline = latest ? noteHeadline(latest) : null;
  return (
    <li className="border-b border-rim-line first:border-t">
      <button
        type="button"
        onClick={() => useShellStore.getState().setMainSurface({ kind: "project", id: project.id })}
        className="flex w-full flex-wrap items-start gap-x-6 gap-y-1 px-2 py-4 text-left transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
      >
        <span className="min-w-0 flex-[1_1_16rem]">
          <span className="block break-words text-base font-semibold text-rim-text">
            {showInvisibleCharacters(project.about.name)}
          </span>
          <span className="mt-1 block break-words text-xs text-rim-text-muted">{places}</span>
          {headline && (
            <span className="mt-1 block truncate text-sm text-rim-text">
              <span className="font-semibold">{headline.label}:</span>{" "}
              {showInvisibleCharacters(headline.text.replace(/\s+/gu, " ").trim())}
            </span>
          )}
        </span>
        <span className="w-40 shrink-0 text-sm">
          <NewsInWords news={news} />
        </span>
      </button>
    </li>
  );
}

/** Every project on this device by name, each with its places and what is new in them. */
export function ProjectsPage() {
  useSyncProjectsOnOpen();
  const projects = useProjectsStore((s) => s.projects);
  const { newsOf, places } = useProjectsNews(projects);
  const sorted = [...projects].sort((a, b) => a.about.name.localeCompare(b.about.name));
  const newProject = (
    <Button type="button" size="sm" onClick={() => void runCommandFromClick(NEW_PROJECT)}>
      New project
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      <PageBar>
        <h1 className="text-sm font-medium text-rim-text">Projects</h1>
      </PageBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 sm:px-6">
          {sorted.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-rim-line bg-rim-panel p-6 text-center">
              <p className="text-sm font-semibold text-rim-text">No projects yet.</p>
              <p className="text-xs text-rim-text-muted">
                A project keeps the workspaces, channels and folder of one piece of work together.
              </p>
              {newProject}
            </div>
          ) : (
            <>
              <div className="flex justify-end">{newProject}</div>
              <ul aria-label="Projects">
                {sorted.map((project) => (
                  <ProjectRow
                    key={project.id}
                    project={project}
                    news={newsOf(project)}
                    places={placesInWords(project.about.places, places.labelOf, places.titleOf)}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
