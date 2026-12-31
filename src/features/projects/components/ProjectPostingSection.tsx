import { PostingPicker } from "../../agents/components/PostingPicker";
import { projectChannelChoices, useProjectChannels } from "../hooks/useProjectChannels";
import { isEmptyPlaces } from "../state/projectPlaces";
import { useProjectsStore, type Project } from "../state/useProjectsStore";

/** What the section says while the project's agents can read nothing. */
export const POSTING_NEEDS_READING =
  "Let agents read this project's channels first. They can only post where they can read.";

/** Where a project's agents post without the person confirming each message. */
export function ProjectPostingSection({ project }: { project: Project }) {
  const places = useProjectChannels([project]);
  const setPosting = useProjectsStore((s) => s.setPosting);
  const { about, local } = project;
  const canRead = local.agentsRead && !isEmptyPlaces(about.places);
  const choices = projectChannelChoices(project, places).flatMap(
    ({ workspaceId, workspaceName, channelId, title, isPrivate, encrypted }) =>
      encrypted || title === null
        ? []
        : [{ workspaceId, workspaceName, channelId, name: title, isPrivate }],
  );
  return (
    <section
      aria-labelledby={`project-posting-${project.id}`}
      className="grid gap-4 border-t border-rim-line pt-6 sm:grid-cols-[12rem_minmax(0,1fr)]"
    >
      <div>
        <h2 id={`project-posting-${project.id}`} className="text-base font-semibold text-rim-text">
          Posting without asking
        </h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          Only in this project. Other projects keep their own.
        </p>
      </div>
      <div className="min-w-0 space-y-3">
        {!canRead ? (
          <p className="text-sm text-rim-text-muted">{POSTING_NEEDS_READING}</p>
        ) : (
          <>
            {places.failed.map(({ workspace, retry }) => (
              <p key={workspace.id} role="alert" className="text-sm text-rim-danger">
                Could not load the channels of {places.labelOf(workspace.id)}.{" "}
                <button
                  type="button"
                  onClick={retry}
                  className="rounded text-rim-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
                >
                  Try again
                </button>
              </p>
            ))}
            <PostingPicker
              posting={local.posting}
              choices={choices}
              isPending={places.isPending}
              agentName={null}
              onSave={(posting) => setPosting(project.id, posting)}
            />
          </>
        )}
      </div>
    </section>
  );
}
