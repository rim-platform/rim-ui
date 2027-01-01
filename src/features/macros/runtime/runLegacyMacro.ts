import { graphqlClient } from "../../../core/graphql/client";
import { graphqlErrorMessage } from "../../../core/graphql/errors";
import { toast } from "../../../shared/toast";
import { routedToWorkspace } from "../../relay/state/useRelayStore";
import type { CommandContextInput, CommandDefinition } from "../../commands/types";
import { currentCommandContext } from "../../commands/runtime/commandContext";
import {
  runWithHumanConfirmation,
  strictestSensitivity,
} from "../../commands/runtime/humanConfirmation";
import {
  ExecuteMacroDocument,
  type ExecuteMacroResult,
  type ExecuteMacroInput,
  type Macro,
} from "../api/useMacros";

/**
 * The context a macro run sends, which the server hands to every step.
 *
 * @param workspaceId - The workspace the macro runs in.
 * @param current - The context it was started in.
 * @returns The context's open conversation, open thread and focused surface when `workspaceId` is
 *   its workspace; only `workspaceId` otherwise.
 */
function macroContext(workspaceId: string, current: CommandContextInput): CommandContextInput {
  return current.workspaceId === workspaceId ? current : { workspaceId };
}

/**
 * Runs a saved workspace macro for the user, on the server that hosts `workspaceId`, and toasts
 * how it went. The server holds a macro with a
 * dangerous step until the user confirms it in the confirmation dialog; the confirmed run sends
 * the context the first call sent, read once when the run starts. `commands` is the registry
 * the dialog reads step sensitivities from, and `current` the context it was started in.
 */
export async function runLegacyMacro(
  macro: Pick<Macro, "id" | "name" | "steps">,
  workspaceId: string,
  commands: readonly CommandDefinition[] | undefined,
  current: CommandContextInput = currentCommandContext(),
): Promise<void> {
  const stepIds = macro.steps.map((step) => step.commandId);
  const commandContext = macroContext(workspaceId, current);
  try {
    const outcome = await runWithHumanConfirmation(
      async (confirmation) => {
        const input: ExecuteMacroInput = {
          macroId: macro.id,
          commandContext,
          ...(confirmation && { confirmation }),
        };
        const res = await graphqlClient.request<{ executeMacro: ExecuteMacroResult }>(
          ExecuteMacroDocument,
          routedToWorkspace({ input }, workspaceId),
        );
        return res.executeMacro;
      },
      {
        commandId: "macro.run",
        title: `Run macro "${macro.name}"`,
        description:
          "This macro includes commands marked as dangerous. They may delete data or make irreversible changes.",
        args: { steps: stepIds.join(", ") },
        ...strictestSensitivity(stepIds, commands),
      },
    );
    switch (outcome.kind) {
      case "completed":
        if (outcome.result.status === "SUCCESS") {
          toast.success(`Macro "${macro.name}" executed`);
        } else {
          toast.error(`Macro "${macro.name}" failed`, {
            description: outcome.result.message || "unknown error",
          });
        }
        return;
      case "unconfirmed":
        toast.error(`Macro "${macro.name}" failed`, { description: outcome.message });
        return;
      case "cancelled":
      case "stale":
        return;
    }
  } catch (err) {
    toast.error(`Failed to execute macro: ${graphqlErrorMessage(err, "unknown error")}`);
  }
}
