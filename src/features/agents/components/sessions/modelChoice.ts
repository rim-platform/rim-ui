/** The model value an agent uses for "whatever model it picks by default". */
export const DEFAULT_MODEL_VALUE = "default";

/** One model an agent offers, from either of its model lists. */
export interface ModelChoice {
  value: string;
  name: string;
  description: string | null;
}

/**
 * The text a model shows in the model select. The default entry shows the model it stands for,
 * which the agent reports as its description, followed by `· Default`; any other entry, and a
 * default entry without a description, shows its own name.
 *
 * @param choice - The model as the agent offered it.
 * @returns The label; the select's value stays `choice.value`.
 */
export function modelChoiceLabel(choice: ModelChoice): string {
  const model = choice.description?.trim();
  if (choice.value === DEFAULT_MODEL_VALUE && model) return `${model} · Default`;
  return choice.name;
}

/**
 * The short line under the model select that says what the selected entry does.
 *
 * @param choice - The selected model, or `undefined` when the agent's current value is not listed.
 * @param agentName - The agent's name as the session shows it.
 * @returns For the default entry, that it follows the agent's default model; for another entry,
 *   its description; `null` when there is nothing to say.
 */
export function modelChoiceExplanation(
  choice: ModelChoice | undefined,
  agentName: string,
): string | null {
  if (!choice) return null;
  if (choice.value === DEFAULT_MODEL_VALUE) return `Follows ${agentName}'s default model.`;
  return choice.description?.trim() || null;
}
