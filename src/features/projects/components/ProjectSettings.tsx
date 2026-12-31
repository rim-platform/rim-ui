import { ArrowLeft } from "lucide-react";
import { useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { agentAvailable } from "../../agent/agentAvailability";
import { goUpTo } from "../../../shell/navigation/history";
import { useShellStore } from "../../../shell/state/useShellStore";
import { PageBar } from "../../agents/components/sessions/AgentSessionsPage";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { deleteProject } from "../runtime/projectIdentity";
import { ProjectAgentsSection } from "./ProjectAgentsSection";
import { ProjectForm } from "./ProjectForm";
import { ProjectNameButton } from "./ProjectNameButton";
import { ProjectPostingSection } from "./ProjectPostingSection";
import { ProjectTeamsSection } from "./ProjectTeamsSection";

/**
 * Changes or deletes a project; without the agent, as on the web, it has no sections about agents.
 */
export function ProjectSettings({ project }: { project: Project }) {
  const [confirming, setConfirming] = useState(false);
  const desktop = agentAvailable();
  const { id, about, local } = project;
  const name = showInvisibleCharacters(about.name);
  return (
    <div className="flex h-full flex-col">
      <PageBar>
        <button
          type="button"
          onClick={() => goUpTo({ kind: "project", id })}
          aria-label={`Back to ${name}`}
          className="shrink-0 rounded p-1 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
        </button>
        <ProjectNameButton name={name} className="min-w-0 p-1 text-sm text-rim-text" />
      </PageBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 sm:px-6">
          <h1 className="text-2xl font-semibold text-rim-text">Project settings</h1>
          <ProjectForm
            changing
            initial={{ name: about.name, places: about.places, ...local }}
            submitLabel="Save changes"
            readCheck={false}
            briefPrompt={local.briefPrompt}
            onSubmit={(input, briefPrompt) => {
              useProjectsStore.getState().change(id, input);
              useProjectsStore.getState().setBriefPrompt(id, briefPrompt);
            }}
          />
          {desktop && <ProjectAgentsSection project={project} />}
          {desktop && <ProjectPostingSection project={project} />}
          {desktop && <ProjectTeamsSection project={project} />}
          <div className="border-t border-rim-line pt-6">
            <Button type="button" variant="danger" onClick={() => setConfirming(true)}>
              Delete project…
            </Button>
          </div>
        </div>
      </div>
      {confirming && (
        <ConfirmActionDialog
          title={`Delete ${name}?`}
          description={
            desktop
              ? "Its channels, folder and files stay as they are. The identities its agents read with are disconnected."
              : "Its channels stay as they are."
          }
          confirmLabel="Delete project"
          danger
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            deleteProject(id);
            useShellStore.getState().setMainSurface({ kind: "projects" });
          }}
        />
      )}
    </div>
  );
}
