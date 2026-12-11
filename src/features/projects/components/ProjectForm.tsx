import { useEffect, useId, useRef, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { agentAvailable } from "../../agent/agentAvailability";
import { knownModelsStale, probeAgentModels } from "../../agents/acp/agentModels";
import { isFullPath } from "../../agents/acp/agentPrograms";
import { AgentFolderField } from "../../agents/components/AgentFolderField";
import {
  modelChoiceExplanation,
  modelChoiceLabel,
} from "../../agents/components/sessions/modelChoice";
import { FOLDER_NEEDED } from "../../agents/components/sessions/sessionText";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { isEmptyPlaces, samePlaces, workspaceIdsOf } from "../state/projectPlaces";
import {
  BRIEF_PROMPT_LENGTH,
  DEFAULT_BRIEF_PROMPT,
  hasControlCharacter,
  PROJECT_CHANNELS_LIMIT,
  PROJECT_NAME_LENGTH,
  PROJECT_WORKSPACES_LIMIT,
  type ProjectInput,
  type ProjectPlaces,
} from "../state/useProjectsStore";
import { PlacesPicker } from "./PlacesPicker";
import { ProjectReadCheck } from "./ProjectReadCheck";

const LABEL_CLASS = "mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint";
const FIELD_CLASS =
  "w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40";

/** What the form says of a project without a name. */
export const NAME_NEEDED = "Write a name for the project.";

/** What the form says of a name that holds a control character, such as a tab. */
export const NAME_CONTROL_CHARACTER = "Leave tabs and other control characters out of the name.";

/** What the form says of a project that covers nothing. */
export const PLACE_NEEDED = "Choose at least one workspace or channel.";

/** What the form says of a project that holds too many workspaces. */
export const TOO_MANY_WORKSPACES = `A project can hold at most ${PROJECT_WORKSPACES_LIMIT} workspaces.`;

/** What the form says of a project that holds too many channels of one workspace. */
export const TOO_MANY_CHANNELS = `A project can hold at most ${PROJECT_CHANNELS_LIMIT} channels of one workspace.`;

/** What is wrong with `places`, or `undefined` when they can be saved. */
function placesProblem(places: ProjectPlaces): string | undefined {
  if (isEmptyPlaces(places)) return PLACE_NEEDED;
  const held = workspaceIdsOf(places);
  if (held.length > PROJECT_WORKSPACES_LIMIT) return TOO_MANY_WORKSPACES;
  const tooMany = held.some(
    (id) => !places[id].all && new Set(places[id].channelIds).size > PROJECT_CHANNELS_LIMIT,
  );
  return tooMany ? TOO_MANY_CHANNELS : undefined;
}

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
 *
 * Without the agent, as on the web, the form has no folder, agent, model, read check or Brief
 * section, starts no model probe, and keeps `initial`'s values of them.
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
  const [retry, setRetry] = useState(0);
  const [probeResult, setProbeResult] = useState<{ key: string; error: string | null } | null>(
    null,
  );
  const [agentsRead, setAgentsRead] = useState(initial.agentsRead);
  const [problems, setProblems] = useState<Problems>({});
  const [saved, setSaved] = useState(false);
  const [prompt, setPrompt] = useState(briefPrompt ?? "");

  const chosenProfile = profiles.find((profile) => profile.id === profileId) ?? null;
  const known = chosenProfile?.knownModels ?? null;
  const desktop = agentAvailable();
  const [openedAt] = useState(() => Date.now());
  // The programs' models are asked for again when they are older than a day.
  const probing = desktop && chosenProfile !== null && knownModelsStale(known, openedAt);
  const probeKey = `${chosenProfile?.id ?? ""}:${retry}`;
  const failure = probeResult?.key === probeKey ? probeResult.error : null;
  const loading = probing && probeResult?.key !== probeKey;
  const listed = known?.options ?? [];
  // A model the project kept stays choosable after the program stopped offering it.
  const offered =
    model !== null && !listed.some((item) => item.value === model.value)
      ? [...listed, { value: model.value, name: model.value, description: null }]
      : listed;
  // Without a choice of its own, the project takes the model the agent starts with.
  const preselected =
    known?.current ??
    (listed.some((item) => item.value === chosenProfile?.preferredModel?.value)
      ? chosenProfile?.preferredModel?.value
      : undefined) ??
    listed[0]?.value ??
    null;
  const shown = model?.value ?? preselected;
  const explanation = chosenProfile
    ? modelChoiceExplanation(
        offered.find((item) => item.value === shown),
        chosenProfile.name,
      )
    : null;
  const modelInput =
    model ??
    (preselected === null ? null : { configId: known?.configId ?? null, value: preselected });

  useEffect(() => {
    if (!probing || chosenProfile === null) return;
    const key = probeKey;
    const folderPath = folder.trim();
    probeAgentModels(chosenProfile, isFullPath(folderPath) ? folderPath : null).then(
      () => setProbeResult({ key, error: null }),
      (error: unknown) =>
        setProbeResult({
          key,
          error: error instanceof Error ? error.message : "it could not be started.",
        }),
    );
    // Only the agent and a retry start a probe, not each letter typed in the folder.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probing, probeKey]);

  // A program removed since it was chosen reads as none.
  const programOf = (id: string | null) =>
    profiles.some((profile) => profile.id === id) ? id : null;
  const edits: ProjectInput = {
    name: name.trim(),
    places,
    folder: folder.trim() === "" ? null : folder.trim(),
    profileId: programOf(profileId),
    model: programOf(profileId) === null ? null : modelInput,
    agentsRead: readCheck ? agentsRead : initial.agentsRead,
  };
  const input: ProjectInput = desktop ? edits : { ...initial, name: edits.name, places };
  const promptInput = !desktop
    ? (briefPrompt ?? null)
    : prompt.trim() === "" || prompt.trim() === DEFAULT_BRIEF_PROMPT
      ? null
      : prompt;
  const unchanged =
    promptInput === (briefPrompt ?? null) &&
    input.name === initial.name &&
    samePlaces(input.places, initial.places) &&
    input.folder === initial.folder &&
    input.profileId === (desktop ? programOf(initial.profileId) : initial.profileId) &&
    model?.value === initial.model?.value &&
    model?.configId === initial.model?.configId &&
    input.agentsRead === initial.agentsRead;

  /** Notes a change to `field`, whose problem no longer stands. */
  const edited = (field?: keyof Problems) => {
    setSaved(false);
    if (field) setProblems((current) => ({ ...current, [field]: undefined }));
  };

  const submit = () => {
    const found: Problems = {
      name:
        input.name === ""
          ? NAME_NEEDED
          : hasControlCharacter(input.name)
            ? NAME_CONTROL_CHARACTER
            : undefined,
      places: placesProblem(input.places),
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
      {desktop && (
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
      )}
      {desktop && (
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
      )}
      {desktop && chosenProfile && (loading || offered.length > 0) && (
        <div>
          <label htmlFor={`${baseId}-model`} className={LABEL_CLASS}>
            Model
          </label>
          <select
            id={`${baseId}-model`}
            disabled={offered.length === 0}
            value={offered.length === 0 ? "" : (shown ?? "")}
            onChange={(event) => {
              const picked = offered.find((item) => item.value === event.target.value);
              setModel(picked ? { configId: known?.configId ?? null, value: picked.value } : null);
              edited();
            }}
            className={FIELD_CLASS}
          >
            {offered.length === 0 ? (
              <option value="">
                Loading {showInvisibleCharacters(chosenProfile.name)}&apos;s models…
              </option>
            ) : (
              offered.map((item) => (
                <option key={item.value} value={item.value}>
                  {showInvisibleCharacters(modelChoiceLabel(item))}
                </option>
              ))
            )}
          </select>
          {explanation && (
            <p className="mt-1 text-sm text-rim-text-muted">
              {showInvisibleCharacters(explanation)}
            </p>
          )}
        </div>
      )}
      {desktop && chosenProfile && !loading && offered.length === 0 && failure !== null && (
        <div className="flex items-center gap-2">
          <p role="status" className="text-sm text-rim-text-muted">
            Couldn&apos;t list {showInvisibleCharacters(chosenProfile.name)}&apos;s models:{" "}
            {failure}
          </p>
          <Button type="button" size="sm" variant="secondary" onClick={() => setRetry(retry + 1)}>
            Try again
          </Button>
        </div>
      )}
      {desktop && readCheck && (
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
      {desktop && briefPrompt !== undefined && (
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
