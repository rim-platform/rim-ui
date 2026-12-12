import { useEffect, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { REFUSE_AGENT_PAIRING } from "../../commands/runtime/appCommands/agentCommandIds";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { cleanName, type PendingView } from "../runtime/pairing";
import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import { useAgentRecordStore } from "../state/useAgentRecordStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";
import { usePendingPairingStore } from "../state/usePendingPairingStore";

function secondsLeft(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}

/** The question a program's request to connect asks the person. */
function AgentPairQuestion({
  view,
  onApprove,
  onRefuse,
}: {
  view: PendingView;
  onApprove: (replaceId?: string) => void;
  onRefuse: () => void;
}) {
  const unused = useConnectedAgentsStore((s) =>
    s.agents.find(
      (agent) =>
        agent.projectId === null &&
        agent.lastSeenAt === undefined &&
        cleanName(agent.name) === view.name,
    ),
  );
  const used = useAgentRecordStore((s) =>
    unused === undefined ? false : s.entries.some((entry) => entry.agentId === unused.id),
  );
  const startedByRim = useAgentProgramsStore((s) =>
    unused === undefined ? false : s.profiles.some((profile) => profile.agentId === unused.id),
  );
  const offered = unused !== undefined && !used && !startedByRim ? unused : undefined;
  const [replace, setReplace] = useState(true);
  const [left, setLeft] = useState(() => secondsLeft(view.expiresAt));

  useEffect(() => {
    const ticker = setInterval(() => setLeft(secondsLeft(view.expiresAt)), 1000);
    return () => clearInterval(ticker);
  }, [view.expiresAt]);

  return (
    <>
      <p className="break-words text-sm text-rim-text">
        A program on this computer that calls itself “{view.name}” is asking to connect.
      </p>
      <p className="mt-3 text-sm text-rim-text-muted">Check that it shows this code:</p>
      <p
        role="img"
        aria-label={view.code.split("").join(" ")}
        className="mt-1 font-mono text-2xl text-rim-text"
      >
        {view.code.slice(0, 3)} {view.code.slice(3)}
      </p>
      <p className="mt-3 text-sm text-rim-text-muted">
        It can read nothing until you choose what, and anything it sends or changes waits for you.
        Another program running as you can still do what you can, so connect only programs you
        trust.
      </p>
      {offered && (
        <fieldset className="mt-3">
          <legend className="break-words text-sm text-rim-text">
            There&apos;s already an unused agent called {offered.name}.
          </legend>
          <label className="mt-1 flex items-center gap-2 text-sm text-rim-text">
            <input
              type="radio"
              name="pair-replace"
              checked={replace}
              onChange={() => setReplace(true)}
              className="accent-rim-accent"
            />
            Replace the old one
          </label>
          <label className="flex items-center gap-2 text-sm text-rim-text">
            <input
              type="radio"
              name="pair-replace"
              checked={!replace}
              onChange={() => setReplace(false)}
              className="accent-rim-accent"
            />
            Keep both
          </label>
        </fieldset>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" autoFocus onClick={onRefuse}>
          Don&apos;t connect
        </Button>
        <Button
          type="button"
          onClick={() => onApprove(offered && replace ? offered.id : undefined)}
        >
          The code matches, connect
        </Button>
      </div>
      <p className="mt-3 text-right text-xs text-rim-text-faint">Expires in {left} s</p>
    </>
  );
}

/**
 * Shows the dialog of the request waiting for the person, on every screen of the app. The dialog
 * stays mounted while closed, so closing it gives focus back to where it was.
 */
export function AgentPairDialogHost() {
  const view = usePendingPairingStore((s) => s.pending);
  const approve = usePendingPairingStore((s) => s.approve);
  const refuse = usePendingPairingStore((s) => s.refuse);
  return (
    <Dialog
      open={view !== null}
      title="Connect this program to RIM?"
      maxWidth="max-w-md"
      onClose={() => {
        if (view) refuse(view.requestId);
      }}
    >
      {view && (
        <AgentPairQuestion
          key={view.requestId}
          view={view}
          onApprove={(replaceId) => approve(view.requestId, replaceId)}
          onRefuse={() => void runCommandFromClick(REFUSE_AGENT_PAIRING)}
        />
      )}
    </Dialog>
  );
}
