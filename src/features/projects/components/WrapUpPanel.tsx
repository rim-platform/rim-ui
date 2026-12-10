import { useId, useRef, useState } from "react";

import { OverlayPanel } from "../../../shell/components/OverlayPanel";
import { useOverlayFocus } from "../../../shell/hooks/useOverlayFocus";
import { useShellWidth } from "../../../shell/hooks/useShellWidth";
import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { requestStopAgentSession } from "../../agents/state/useAgentSessionsStore";
import { isEmptyNote, noAnswerSentence } from "../state/handoffNote";
import { useProjectsStore } from "../state/useProjectsStore";
import {
  discardWrapUp,
  setWrapUpDraft,
  showWrapUp,
  useWrapUpStore,
  type WrapUp,
} from "../state/useWrapUpStore";
import { NoteFields } from "./NoteFields";

/**
 * The handoff note drafted from a project session, beside the transcript in a wide window and
 * over it in a narrower one, while its panel is open. Nothing is saved before Save note.
 *
 * @param sessionKey - The session's key.
 * @param agentName - The agent's name, as shown.
 * @param canStop - Whether the session is still running, so saving may stop it.
 */
export function WrapUpPanel({
  sessionKey,
  agentName,
  canStop,
}: {
  sessionKey: string;
  agentName: string;
  canStop: boolean;
}) {
  const wrapUp = useWrapUpStore((s) => s.wrapUps[sessionKey]);
  const wide = useShellWidth() === "wide";
  if (!wrapUp?.shown) return null;
  const content = (
    <WrapUpForm sessionKey={sessionKey} wrapUp={wrapUp} agentName={agentName} canStop={canStop} />
  );
  if (wide) return <WideColumn>{content}</WideColumn>;
  return (
    <OverlayPanel label="Handoff note" onClose={() => showWrapUp(sessionKey, false)}>
      {content}
    </OverlayPanel>
  );
}

/** The panel's own column at the right of the session, taking focus when it opens. */
function WideColumn({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useOverlayFocus(ref);
  return (
    <section
      ref={ref}
      aria-label="Handoff note"
      tabIndex={-1}
      className="w-[22rem] shrink-0 overflow-y-auto border-l border-rim-line outline-none"
    >
      {children}
    </section>
  );
}

function WrapUpForm({
  sessionKey,
  wrapUp,
  agentName,
  canStop,
}: {
  sessionKey: string;
  wrapUp: WrapUp;
  agentName: string;
  canStop: boolean;
}) {
  const [stopAfter, setStopAfter] = useState(true);
  const stopId = useId();
  const projectName = useProjectsStore(
    (s) => s.projects.find((project) => project.id === wrapUp.projectId)?.about.name ?? null,
  );
  const answering = wrapUp.state === "answering";

  const save = () => {
    const id = useProjectsStore.getState().addNote(wrapUp.projectId, wrapUp.draft, sessionKey);
    if (id === null) {
      toast.error("The project is no longer here");
      return;
    }
    discardWrapUp(sessionKey);
    toast.success(`Note saved to ${showInvisibleCharacters(projectName ?? "the project")}`);
    if (canStop && stopAfter) requestStopAgentSession(sessionKey);
  };

  return (
    <div className="space-y-4 p-6">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-rim-text">Handoff note</h2>
        <p className="text-sm text-rim-text-muted">
          Change anything before you save, or leave a field empty. You&apos;ll see the note when you
          come back.
        </p>
      </div>
      {answering && (
        <p role="status" className="text-sm text-rim-text-muted">
          Waiting for {agentName}…
        </p>
      )}
      {wrapUp.state === "unanswered" && (
        <p role="status" className="text-sm text-rim-warm">
          {noAnswerSentence(agentName)}
        </p>
      )}
      <NoteFields
        fields={wrapUp.draft}
        disabled={answering}
        onChange={(draft) => setWrapUpDraft(sessionKey, draft)}
      />
      {canStop && (
        <div className="flex items-center gap-2">
          <input
            id={stopId}
            type="checkbox"
            checked={stopAfter}
            onChange={(event) => setStopAfter(event.target.checked)}
            className="accent-rim-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          />
          <label htmlFor={stopId} className="text-sm text-rim-text">
            Stop the session after saving
          </label>
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={answering || isEmptyNote(wrapUp.draft)}
          onClick={save}
        >
          Save note
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => discardWrapUp(sessionKey)}
        >
          Discard
        </Button>
      </div>
      <p className="text-xs text-rim-text-faint">Kept on this device. Only you can see it.</p>
    </div>
  );
}
