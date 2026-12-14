import { useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import type { AgentGrants } from "../runtime/grants";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { AgentGrantsPicker } from "./AgentGrantsPicker";
import { useGrantsToSave } from "./grantsPickerData";

export { Check, Spinner } from "./AgentGrantsPicker";
export { GRANT_PROVIDER_NOTE } from "./grantsPickerData";

/** Chooses what one agent may read. Nothing is applied until it is saved. */
export function AgentGrantsDialog({
  agent,
  onClose,
}: {
  agent: ConnectedAgent;
  onClose: () => void;
}) {
  const setGrants = useConnectedAgentsStore((s) => s.setGrants);
  const [draft, setDraft] = useState<AgentGrants>(() => agent.grants ?? {});
  const { ready, toGrants } = useGrantsToSave();

  const save = () => {
    setGrants(agent.id, toGrants(draft));
    onClose();
  };

  return (
    <Dialog open title={`What can ${agent.name} read?`} maxWidth="max-w-lg" onClose={onClose}>
      <AgentGrantsPicker draft={draft} onChange={setDraft} />
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={!ready} onClick={save}>
          Save
        </Button>
      </div>
    </Dialog>
  );
}
