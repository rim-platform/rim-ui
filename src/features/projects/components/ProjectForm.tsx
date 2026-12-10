import { useId, useRef, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { isFullPath } from "../../agents/acp/agentPrograms";
import { AgentFolderField } from "../../agents/components/AgentFolderField";
import { FOLDER_NEEDED } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { isEmptyPlaces, samePlaces } from "../state/projectPlaces";
import { PROJECT_NAME_LENGTH, type ProjectInput } from "../state/useProjectsStore";
import { PlacesPicker } from "./PlacesPicker";
import { ProjectReadCheck } from "./ProjectReadCheck";

const LABEL_CLASS = "mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint";
const FIELD_CLASS =
  "w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40";

/** What the form says of a project without a name. */
export const NAME_NEEDED = "Write a name for the project.";

/** What the form says of a project that covers nothing. */
export const PLACE_NEEDED = "Choose at least one workspace or channel.";

interface Problems {
  name?: string;
  places?: string;
  folder?: string;
}

/**
 * The fields of a project, for making one and for changing one.
 *
 * @param initial - What the fields start with; with `changing`, also what counts as unchanged.
 * @param changing - Whether a saved project is being changed: saving waits for a change and then
 *   says "Saved" until the next one.
 * @param onCancel - Adds a Cancel button that runs it.
 * @param readCheck - Whether the form has the checkbox that lets the project's agents read; without
 *   it, the form keeps `initial`'s setting.
 */
export function ProjectForm({
  initial,
  submitLabel,
  changing = false,
  onSubmit,
  onCancel,
  readCheck = true,
}: {
  initial: ProjectInput;
  submitLabel: string;
  changing?: boolean;
  onSubmit: (input: ProjectInput) => void;
  onCancel?: () => void;
  readCheck?: boolean;
}) {
  const baseId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const [name, setName] = useState(initial.name);
  const [places, setPlaces] = useState(initial.places);
  const [folder, setFolder] = useState(initial.folder ?? "");
  const [profileId, setProfileId] = useState(initial.profileId);
  const [agentsRead, setAgentsRead] = useState(initial.agentsRead);
  const [problems, setProblems] = useState<Problems>({});
  const [saved, setSaved] = useState(false);

  // A program removed since it was chosen reads as none.
  const programOf = (id: string | null) =>
    profiles.some((profile) => profile.id === id) ? id : null;
  const input: ProjectInput = {
    name: name.trim(),
    places,
    folder: folder.trim() === "" ? null : folder.trim(),
    profileId: programOf(profileId),
    agentsRead: readCheck ? agentsRead : initial.agentsRead,
  };
  const unchanged =
    input.name === initial.name &&
    samePlaces(input.places, initial.places) &&
    input.folder === initial.folder &&
    input.profileId === programOf(initial.profileId) &&
    input.agentsRead === initial.agentsRead;

  /** Notes a change to `field`, whose problem no longer stands. */
  const edited = (field?: keyof Problems) => {
    setSaved(false);
    if (field) setProblems((current) => ({ ...current, [field]: undefined }));
  };

  const submit = () => {
    const found: Problems = {
      name: input.name === "" ? NAME_NEEDED : undefined,
      places: isEmptyPlaces(input.places) ? PLACE_NEEDED : undefined,
      folder: input.folder !== null && !isFullPath(input.folder) ? FOLDER_NEEDED : undefined,
    };
    setProblems(found);
    if (found.name) nameRef.current?.focus();
    if (found.name || found.places || found.folder) return;
    onSubmit(input);
    setSaved(true);
  };

  const problemLine = (field: keyof Problems) =>
    problems[field] && (
      <p id={`${baseId}-${field}-problem`} role="alert" className="mt-1 text-sm text-rim-danger">
        {problems[field]}
      </p>
    );
  const problemId = (field: keyof Problems) =>
    problems[field] ? `${baseId}-${field}-problem` : undefined;

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div>
        <label htmlFor={`${baseId}-name`} className={LABEL_CLASS}>
          Name
        </label>
        <input
          ref={nameRef}
          id={`${baseId}-name`}
          type="text"
          required
          autoFocus={!changing}
          maxLength={PROJECT_NAME_LENGTH}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            edited("name");
          }}
          aria-invalid={problems.name !== undefined}
          aria-describedby={problemId("name")}
          className={FIELD_CLASS}
        />
        {problemLine("name")}
      </div>
      <div>
        <PlacesPicker
          places={places}
          onChange={(next) => {
            setPlaces(next);
            edited("places");
          }}
          describedBy={problemId("places")}
        />
        {problemLine("places")}
      </div>
      <div>
        <AgentFolderField
          label="Folder (optional)"
          value={folder}
          onChange={(next) => {
            setFolder(next);
            edited("folder");
          }}
          hint="The full path of the folder this work is in."
          invalid={problems.folder !== undefined}
          describedBy={problemId("folder")}
        />
        {problemLine("folder")}
      </div>
      <div>
        <label htmlFor={`${baseId}-agent`} className={LABEL_CLASS}>
          Agent (optional)
        </label>
        <select
          id={`${baseId}-agent`}
          value={input.profileId ?? ""}
          onChange={(event) => {
            setProfileId(event.target.value === "" ? null : event.target.value);
            edited();
          }}
          className={FIELD_CLASS}
        >
          <option value="">None</option>
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {showInvisibleCharacters(profile.name)}
            </option>
          ))}
        </select>
      </div>
      {readCheck && (
        <div className="border-t border-rim-line pt-4">
          <ProjectReadCheck
            places={places}
            checked={agentsRead}
            onChange={(next) => {
              setAgentsRead(next);
              edited();
            }}
          />
        </div>
      )}
      <div className="flex items-center justify-end gap-2">
        {changing && (
          <span role="status" className="text-sm text-rim-text-muted">
            {saved ? "Saved" : ""}
          </span>
        )}
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={changing && unchanged}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
