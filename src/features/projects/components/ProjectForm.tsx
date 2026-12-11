import { useId, useRef, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { isFullPath } from "../../agents/acp/agentPrograms";
import { AgentFolderField } from "../../agents/components/AgentFolderField";
import { FOLDER_NEEDED } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { isEmptyPlaces, samePlaces } from "../state/projectPlaces";
import {
  BRIEF_PROMPT_LENGTH,
  DEFAULT_BRIEF_PROMPT,
  PROJECT_NAME_LENGTH,
  type ProjectInput,
} from "../state/useProjectsStore";
import { PlacesPicker } from "./PlacesPicker";
import { ProjectReadCheck } from "./ProjectReadCheck";

const LABEL_CLASS = "mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint";
const FIELD_CLASS =
  "w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40";

/** The Model select's first choice: the program's remembered model. */
export const MODEL_AS_LAST = "As in your last session";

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
 * @param briefPrompt - What Brief me asks, `null` for the default: given, the form has a Brief
 *   section that changes it, and `onSubmit` gets it as written, `null` for the default.
 */
export function ProjectForm({
  initial,
  submitLabel,
  changing = false,
  onSubmit,
  onCancel,
  readCheck = true,
  briefPrompt,
}: {
  initial: ProjectInput;
  submitLabel: string;
  changing?: boolean;
  onSubmit: (input: ProjectInput, briefPrompt: string | null) => void;
  onCancel?: () => void;
  readCheck?: boolean;
  briefPrompt?: string | null;
}) {
  const baseId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const [name, setName] = useState(initial.name);
  const [places, setPlaces] = useState(initial.places);
  const [folder, setFolder] = useState(initial.folder ?? "");
  const [profileId, setProfileId] = useState(initial.profileId);
  const [model, setModel] = useState(initial.model);
  const [agentsRead, setAgentsRead] = useState(initial.agentsRead);
  const [problems, setProblems] = useState<Problems>({});
  const [saved, setSaved] = useState(false);
  const [prompt, setPrompt] = useState(briefPrompt ?? "");

  const chosenProfile = profiles.find((profile) => profile.id === profileId) ?? null;
  const known = chosenProfile?.knownModels?.options ?? [];
  // A model the project kept stays choosable after the program stopped offering it.
  const offered =
    model !== null && !known.some((item) => item.value === model.value)
      ? [...known, { value: model.value, name: model.value }]
      : known;

  // A program removed since it was chosen reads as none.
  const programOf = (id: string | null) =>
    profiles.some((profile) => profile.id === id) ? id : null;
  const input: ProjectInput = {
    name: name.trim(),
    places,
    folder: folder.trim() === "" ? null : folder.trim(),
    profileId: programOf(profileId),
    model: programOf(profileId) === null ? null : model,
    agentsRead: readCheck ? agentsRead : initial.agentsRead,
  };
  const promptInput =
    prompt.trim() === "" || prompt.trim() === DEFAULT_BRIEF_PROMPT ? null : prompt;
  const unchanged =
    promptInput === (briefPrompt ?? null) &&
    input.name === initial.name &&
    samePlaces(input.places, initial.places) &&
    input.folder === initial.folder &&
    input.profileId === programOf(initial.profileId) &&
    input.model?.value === initial.model?.value &&
    input.model?.configId === initial.model?.configId &&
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
    onSubmit(input, promptInput);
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
            setModel(null);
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
      {chosenProfile && (
        <div>
          <label htmlFor={`${baseId}-model`} className={LABEL_CLASS}>
            Model
          </label>
          <select
            id={`${baseId}-model`}
            value={
              model !== null && offered.some((item) => item.value === model.value)
                ? model.value
                : ""
            }
            onChange={(event) => {
              const picked = offered.find((item) => item.value === event.target.value);
              setModel(
                picked
                  ? { configId: chosenProfile.knownModels?.configId ?? null, value: picked.value }
                  : null,
              );
              edited();
            }}
            aria-describedby={offered.length === 0 ? `${baseId}-model-hint` : undefined}
            className={FIELD_CLASS}
          >
            <option value="">{MODEL_AS_LAST}</option>
            {offered.map((item) => (
              <option key={item.value} value={item.value}>
                {showInvisibleCharacters(item.name)}
              </option>
            ))}
          </select>
          {offered.length === 0 && (
            <p id={`${baseId}-model-hint`} className="mt-1 text-sm text-rim-text-muted">
              Start a session with {showInvisibleCharacters(chosenProfile.name)} once to choose its
              model here.
            </p>
          )}
        </div>
      )}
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
      {briefPrompt !== undefined && (
        <section
          aria-labelledby={`${baseId}-brief`}
          className="space-y-2 border-t border-rim-line pt-4"
        >
          <h2 id={`${baseId}-brief`} className="text-base font-semibold text-rim-text">
            Brief
          </h2>
          <div>
            <label htmlFor={`${baseId}-brief-prompt`} className={LABEL_CLASS}>
              What Brief me asks
            </label>
            <textarea
              id={`${baseId}-brief-prompt`}
              rows={4}
              maxLength={BRIEF_PROMPT_LENGTH}
              value={prompt}
              placeholder={DEFAULT_BRIEF_PROMPT}
              onChange={(event) => {
                setPrompt(event.target.value);
                edited();
              }}
              className={FIELD_CLASS}
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={prompt === ""}
            onClick={() => {
              setPrompt("");
              edited();
            }}
          >
            Use the default
          </Button>
        </section>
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
