import { useId, useState } from "react";

import { toast } from "../../../../shared/toast";
import type { SessionConfigOption } from "../../acp/acpClient";
import {
  MODEL_CATEGORY,
  type AgentSession,
  type AgentSessionSnapshot,
} from "../../acp/agentSession";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import {
  chooseAgentSessionModel,
  chooseAgentSessionOption,
} from "../../state/useAgentSessionsStore";
import { modelChoiceExplanation, modelChoiceLabel, type ModelChoice } from "./modelChoice";

const SELECT_BASE =
  "truncate rounded border border-rim-line bg-rim-void px-1.5 py-0.5 text-xs text-rim-text disabled:opacity-60";
const SELECT_CLASS = `max-w-[12rem] ${SELECT_BASE}`;
/** The model select is as wide as its longest label, so the model it uses reads in full. */
const MODEL_SELECT_CLASS = `max-w-full ${SELECT_BASE}`;

/** The config options in the order the header shows them: the model ones first, then the agent's order. */
function orderedOptions(options: readonly SessionConfigOption[]): readonly SessionConfigOption[] {
  return [
    ...options.filter((option) => option.category === MODEL_CATEGORY),
    ...options.filter((option) => option.category !== MODEL_CATEGORY),
  ];
}

/** One labelled select of the header. */
function SettingSelect({
  label,
  value,
  disabled,
  onChange,
  children,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-w-0 items-center gap-1 text-xs text-rim-text-muted">
      <span className="shrink-0">{showInvisibleCharacters(label)}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT_CLASS}
      >
        {children}
      </select>
    </label>
  );
}

/**
 * The model select: each model under the label {@link modelChoiceLabel} gives it, so the default
 * entry names the model it stands for, and below it a short line on what the selected entry does.
 * The values are the agent's own, so a label never changes which model is chosen.
 */
function ModelSelect({
  label,
  value,
  disabled,
  onChange,
  groups,
  agentName,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  /** The models, under their group names where the agent grouped them. */
  groups: readonly { name: string | null; choices: readonly ModelChoice[] }[];
  agentName: string;
}) {
  const explanationId = useId();
  const selected = groups.flatMap((group) => group.choices).find((c) => c.value === value);
  const explanation = modelChoiceExplanation(selected, agentName);
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <label className="flex min-w-0 items-center gap-1 text-xs text-rim-text-muted">
        <span className="shrink-0">{showInvisibleCharacters(label)}</span>
        <select
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={explanation ? explanationId : undefined}
          className={MODEL_SELECT_CLASS}
        >
          <ChoiceOptions groups={groups} labelOf={modelChoiceLabel} />
        </select>
      </label>
      {explanation && (
        <p id={explanationId} className="max-w-[24rem] text-xs text-rim-text-faint">
          {showInvisibleCharacters(explanation)}
        </p>
      )}
    </div>
  );
}

/**
 * Values as `<option>`s, under their groups' names where they have them.
 *
 * @param labelOf - The text a value shows; its name when not given. A value's description, when
 *   it has one, is its option's title.
 */
function ChoiceOptions({
  groups,
  labelOf = (choice) => choice.name,
}: {
  groups: readonly { name: string | null; choices: readonly ModelChoice[] }[];
  labelOf?: (choice: ModelChoice) => string;
}) {
  return groups.map((group, index) => {
    const choices = group.choices.map((choice) => (
      <option key={choice.value} value={choice.value} title={choice.description ?? undefined}>
        {showInvisibleCharacters(labelOf(choice))}
      </option>
    ));
    return group.name === null ? (
      choices
    ) : (
      <optgroup key={`group-${index}`} label={showInvisibleCharacters(group.name)}>
        {choices}
      </optgroup>
    );
  });
}

/**
 * The agent's settings in a session's header, as the person's own controls: a select per config
 * option, the model first; without config options, the agent's older model list and modes. They
 * are off while a turn runs and while a change is on its way to the agent.
 */
export function SessionSettings({
  sessionKey,
  session,
  snapshot,
}: {
  sessionKey: string;
  session: AgentSession;
  snapshot: AgentSessionSnapshot;
}) {
  const [busy, setBusy] = useState(false);
  const disabled = busy || snapshot.status !== "ready";
  const agentName = snapshot.name;

  const change = (apply: () => Promise<unknown>) => {
    setBusy(true);
    apply()
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : "The setting did not change.");
      })
      .finally(() => setBusy(false));
  };

  if (snapshot.configOptions.length > 0) {
    return (
      <>
        {orderedOptions(snapshot.configOptions).map((option) => {
          const onChange = (value: string) =>
            change(() => chooseAgentSessionOption(sessionKey, option.id, value));
          return option.category === MODEL_CATEGORY ? (
            <ModelSelect
              key={option.id}
              label={option.name}
              value={option.currentValue}
              disabled={disabled}
              onChange={onChange}
              groups={option.groups}
              agentName={agentName}
            />
          ) : (
            <SettingSelect
              key={option.id}
              label={option.name}
              value={option.currentValue}
              disabled={disabled}
              onChange={onChange}
            >
              <ChoiceOptions groups={option.groups} />
            </SettingSelect>
          );
        })}
      </>
    );
  }

  const { models, modes } = snapshot;
  return (
    <>
      {models && (
        <ModelSelect
          label="Model"
          value={models.currentModelId}
          disabled={disabled}
          onChange={(value) => change(() => chooseAgentSessionModel(sessionKey, value))}
          groups={[
            {
              name: null,
              choices: models.availableModels.map((model) => ({
                value: model.modelId,
                name: model.name,
                description: model.description,
              })),
            },
          ]}
          agentName={agentName}
        />
      )}
      {modes.length > 0 && (
        <SettingSelect
          label="Mode"
          value={snapshot.currentModeId ?? ""}
          disabled={busy || snapshot.status === "starting"}
          onChange={(value) => change(() => session.setMode(value))}
        >
          {modes.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {showInvisibleCharacters(mode.name)}
            </option>
          ))}
        </SettingSelect>
      )}
    </>
  );
}
