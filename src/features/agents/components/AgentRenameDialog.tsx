import { useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { editAgentProgram } from "../acp/agentPrograms";
import { cleanName, NAME_RULE } from "../runtime/pairing";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";

/**
 * A small dialog to change an agent's name. The name is cleaned as the server and the pairing
 * clean one; an agent RIM starts has its program's name changed with it.
 *
 * @param agent - The agent to rename.
 * @param profile - The program RIM starts for it, if any.
 * @param onClose - Closes the dialog, saved or not.
 */
export function AgentRenameDialog({
  agent,
  profile,
  onClose,
}: {
  agent: ConnectedAgent;
  profile: AgentProgramProfile | null;
  onClose: () => void;
}) {
  const [value, setValue] = useState(agent.name);
  const cleaned = cleanName(value);
  const [showRule, setShowRule] = useState(false);

  const save = () => {
    if (cleaned === null) {
      setShowRule(true);
      return;
    }
    if (profile) void editAgentProgram(profile.id, { name: cleaned });
    else useConnectedAgentsStore.getState().rename(agent.id, cleaned);
    onClose();
  };

  return (
    <Dialog open title="Rename agent" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label className="block">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint">
            Name
          </span>
          <input
            type="text"
            autoFocus
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setShowRule(false);
            }}
            className="w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40"
          />
        </label>
        {showRule && (
          <p role="alert" className="text-xs text-rim-danger">
            {NAME_RULE}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Dialog>
  );
}
