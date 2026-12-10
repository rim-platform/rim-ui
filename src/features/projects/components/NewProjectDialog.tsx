import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { useShellStore } from "../../../shell/state/useShellStore";
import { useNewProjectStore } from "../state/useNewProjectStore";
import { EMPTY_PROJECT, PROJECTS_LIMIT, useProjectsStore } from "../state/useProjectsStore";
import { ProjectForm } from "./ProjectForm";

/** The New project dialog, while it is open. */
export function NewProjectDialogHost() {
  const open = useNewProjectStore((s) => s.open);
  const close = useNewProjectStore((s) => s.close);
  if (!open) return null;
  return <NewProjectDialog onClose={close} />;
}

/** Makes a project and opens its page, or says that there are as many as RIM keeps. */
export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const full = useProjectsStore((s) => s.projects.length >= PROJECTS_LIMIT);
  return (
    <Dialog open title="New project" maxWidth="max-w-lg" onClose={onClose}>
      {full ? (
        <div className="space-y-4">
          <p className="text-sm text-rim-text-muted">
            You have {PROJECTS_LIMIT} projects, the most RIM keeps. Delete one to make another.
          </p>
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      ) : (
        <ProjectForm
          initial={EMPTY_PROJECT}
          submitLabel="Create project"
          onCancel={onClose}
          onSubmit={(input) => {
            const id = useProjectsStore.getState().add(input);
            onClose();
            useShellStore.getState().setMainSurface({ kind: "project", id });
          }}
        />
      )}
    </Dialog>
  );
}
