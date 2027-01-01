/**
 * Sends what is written in a box addressed to a running lead to that lead's session, and nowhere
 * else. When the lead does not take it, the box keeps the text and says why.
 */

import { onVaultLock } from "../../../core/accountVault/accountVault";
import { toast } from "../../../shared/toast";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import { openAgentSession } from "../components/sessions/sessionText";
import { askContext, type AskSubject } from "../runtime/askContext";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { sendToSession } from "../runtime/sendToSession";
import { agentSessionOf } from "../state/useAgentSessionsStore";
import { projectMayRead } from "./startFromBox";
import {
  setLeadStart,
  useLeadBoxStore,
  useLeadStartStore,
  type LeadStart,
} from "./useLeadBoxStore";

/** What a send says when the lead gave no reason of its own. */
const NOT_TAKEN = "The lead's session did not take the message.";

/** Raised at each account lock, so that a send of the account before says nothing after it. */
let generation = 0;
onVaultLock(() => {
  generation += 1;
});

/**
 * Sends the box's text as its lead's session page would on Enter, with the link to `subject` when
 * the project's agents may read it. The box closes once the lead has the message, unless the person
 * changed the text meanwhile. Nothing happens while a send of the box runs, or when the box holds
 * no text or its lead's session is not in memory.
 *
 * @param key - The box's key.
 * @param title - What the lead is called in the message that it was sent.
 */
export async function sendToLead(key: string, subject: AskSubject, title: string): Promise<void> {
  const box = useLeadBoxStore.getState().boxes[key];
  if (!box || box.sessionKey === null || box.text.trim() === "") return;
  if (useLeadStartStore.getState().starts[key]?.state === "starting") return;
  const { sessionKey, projectId, teamId, text } = box;
  const session = agentSessionOf(sessionKey);
  if (!session) return;
  const project = useProjectsStore.getState().projects.find((item) => item.id === projectId);
  const sentIn = generation;
  const sending: LeadStart = { state: "starting" };
  setLeadStart(key, sending);
  // Gone once the person left the box, whose text is then theirs again.
  const stillSending = () => useLeadStartStore.getState().starts[key] === sending;

  let became: "sent" | "queued";
  try {
    became = await sendToSession({
      sessionKey,
      session,
      text,
      context: projectMayRead(project, subject) ? askContext(subject) : undefined,
      project: project ?? null,
      team: project?.local.teams.teams.find((item) => item.id === teamId) ?? null,
    }).taken;
  } catch (error) {
    if (!stillSending()) return;
    const message = error instanceof Error ? error.message : NOT_TAKEN;
    setLeadStart(key, { state: "failed", message, sessionKey });
    return;
  }
  if (generation !== sentIn) return;
  if (stillSending()) {
    const store = useLeadBoxStore.getState();
    if (store.boxes[key]?.text === text) store.close(key);
    setLeadStart(key, null);
  }
  const name = showInvisibleCharacters(title);
  toast.success(became === "sent" ? `Sent to ${name}.` : `Queued for ${name}.`, {
    action: { label: "Open", onClick: () => openAgentSession(sessionKey) },
  });
}
