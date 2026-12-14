import { useId } from "react";

import { GRANT_PROVIDER_NOTE } from "../../agents/components/AgentGrantsDialog";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useHomeWorkspaces } from "../../home/api/useHomeWorkspaces";
import { wholeWorkspacesSentence } from "../state/projectPlaces";
import type { ProjectPlaces } from "../state/useProjectsStore";

/** What the checkbox says in the project form. */
export const READ_CHECK_LABEL = "Let this project's agents read these channels";

/**
 * The checkbox that lets a project's agents read its places, with what that includes: private and
 * future channels of a whole workspace, and where what an agent reads goes.
 *
 * @param label - What the checkbox says.
 */
export function ProjectReadCheck({
  places,
  checked,
  onChange,
  label = READ_CHECK_LABEL,
}: {
  places: ProjectPlaces;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}) {
  const id = useId();
  const { workspaces } = useHomeWorkspaces();
  const labelOf = (workspaceId: string) =>
    showInvisibleCharacters(
      workspaces.find((workspace) => workspace.id === workspaceId)?.label ?? "a workspace",
    );
  const whole = wholeWorkspacesSentence(places, labelOf);
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={`${id}-about`}
        className="mt-1 accent-rim-accent"
      />
      <div className="min-w-0">
        <label htmlFor={id} className="block break-words text-sm font-medium text-rim-text">
          {label}
        </label>
        <p id={`${id}-about`} className="mt-0.5 text-sm text-rim-text-muted">
          {whole !== null && (
            <>
              <span className="block">{whole}</span>{" "}
            </>
          )}
          <span className="block">{GRANT_PROVIDER_NOTE}</span>
        </p>
      </div>
    </div>
  );
}
