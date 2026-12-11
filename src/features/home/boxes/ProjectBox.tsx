import { agentAvailable } from "../../agent/agentAvailability";
import { useShellStore } from "../../../shell/state/useShellStore";
import { Button } from "../../../shared/ui/Button";
import { formatTime } from "../../../shared/utils/formatTime";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useStartAgentSessionStore } from "../../agents/state/useStartAgentSessionStore";
import { NoteBody } from "../../projects/components/NoteBody";
import { NewsInWords } from "../../projects/components/ProjectsPage";
import { useProjectsNews } from "../../projects/hooks/useProjectNews";
import { briefStart } from "../../projects/state/briefStart";
import { noteHeadline } from "../../projects/state/handoffNote";
import type { Project } from "../../projects/state/useProjectsStore";
import { useBoxProject, useProjectStatus, type ProjectStatus } from "./useProjectBox";
import type { ProjectSettings } from "./settings";

const CHIP_LABELS: Record<ProjectStatus, string> = {
  needs_you: "Needs you",
  working: "Working",
  brief_ready: "Brief ready",
};

const CHIP_CLASS: Record<ProjectStatus, string> = {
  needs_you: "border-rim-warm/40 text-rim-warm",
  working: "border-rim-accent/40 text-rim-accent",
  brief_ready: "border-rim-accent/40 text-rim-accent",
};

/** Whether `iso` is a time on today's local date. */
function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}

/** The status chip in a project box's header, or nothing when none applies. */
export function ProjectBoxChip({ settings }: { settings: ProjectSettings | null }) {
  const project = useBoxProject(settings);
  if (!project) return null;
  return <ProjectChip project={project} />;
}

function ProjectChip({ project }: { project: Project }) {
  const status = useProjectStatus(project);
  if (!status) return null;
  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${CHIP_CLASS[status]}`}>
      {CHIP_LABELS[status]}
    </span>
  );
}

function openProject(id: string): void {
  useShellStore.getState().setMainSurface({ kind: "project", id });
}

/**
 * One project: its brief when it is from today, else its note's headline, what is new in its
 * places, and buttons to open it and start a session in it. Showing it marks nothing read.
 *
 * @param full - Whether the box is full width, which shows the brief's start and the note side
 *   by side.
 */
export function ProjectBoxBody({ settings, full }: { settings: ProjectSettings; full: boolean }) {
  const project = useBoxProject(settings);
  if (!project) return null;
  return <ProjectContent project={project} full={full} />;
}

function ProjectContent({ project, full }: { project: Project; full: boolean }) {
  const { newsOf } = useProjectsNews([project]);
  const news = newsOf(project);
  const { brief, notes, folder, profileId } = project.local;
  const note = notes[0];
  const todays = brief?.readyAt && isToday(brief.readyAt) ? briefStart(brief.text) : "";
  const headline = note ? noteHeadline(note) : null;

  const briefLine = todays ? (
    <p className="line-clamp-2 break-words text-sm text-rim-text">
      {showInvisibleCharacters(todays)}
    </p>
  ) : null;
  const headlineLine = headline ? (
    <p className="line-clamp-2 break-words text-sm text-rim-text">
      <span className="font-semibold">{headline.label}:</span>{" "}
      {showInvisibleCharacters(headline.text)}
    </p>
  ) : null;

  let top;
  if (full && (briefLine || note)) {
    top = (
      <div className="grid grid-cols-1 gap-x-8 gap-y-3 @min-[40rem]:grid-cols-2">
        <div className="min-w-0">
          {briefLine ?? <p className="text-sm text-rim-text-muted">No brief from today.</p>}
        </div>
        {note && (
          <div className="min-w-0 space-y-2">
            <p className="text-sm font-semibold text-rim-warm">
              You stopped <time dateTime={note.savedAt}>{formatTime(note.savedAt)}</time>
            </p>
            <NoteBody note={note} />
          </div>
        )}
      </div>
    );
  } else {
    top = briefLine ?? headlineLine ?? (
      <p className="text-sm text-rim-text-muted">No brief or note yet.</p>
    );
  }

  return (
    <div className="space-y-3">
      {top}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 text-sm">
          <NewsInWords news={news} inline />
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => openProject(project.id)}
          >
            {brief ? "Read brief" : "Open project"}
          </Button>
          {agentAvailable() && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                useStartAgentSessionStore.getState().showFor({
                  projectId: project.id,
                  profileId,
                  folder,
                })
              }
            >
              New session
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
