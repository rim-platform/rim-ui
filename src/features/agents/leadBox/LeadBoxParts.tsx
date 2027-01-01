import type { ReactNode } from "react";

import { Button } from "../../../shared/ui/Button";
import type { Project } from "../../projects/state/useProjectsStore";
import type { AskSubject } from "../runtime/askContext";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { offerProjectChannel } from "../state/useAskAgentStore";
import { projectMayRead } from "./startFromBox";

/** What keeps the lead from getting the text, or why it did not take it, with what helps. */
export function Problem({
  children,
  action,
}: {
  children: ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="min-w-0 break-words text-sm text-rim-danger">
        {children}
      </p>
      {action && (
        <Button type="button" size="sm" variant="secondary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** What the lead may read of the channel, and the offer to let it when it may not. */
export function Reading({
  project,
  subject,
  channel,
  inThread,
}: {
  project: Project;
  subject: AskSubject;
  channel: string;
  inThread: boolean;
}) {
  if (projectMayRead(project, subject)) {
    return (
      <p className="text-xs text-rim-text-muted">
        {inThread
          ? "Gets a link to this thread's first message. It can't read the replies yet."
          : `Gets a link to ${channel}.`}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-xs text-rim-text-muted">
        {showInvisibleCharacters(project.about.name)}&apos;s agents can&apos;t read {channel}. The
        lead gets only your text.
      </p>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => offerProjectChannel(project, subject)}
      >
        Let them read {channel}…
      </Button>
    </div>
  );
}
