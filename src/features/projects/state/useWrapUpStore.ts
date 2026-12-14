import { create } from "zustand";

import { onVaultLock } from "../../../core/accountVault/accountVault";
import type { AgentSession, TranscriptItem } from "../../agents/acp/agentSession";
import {
  EMPTY_NOTE_FIELDS,
  parseHandoffDraft,
  WRAP_UP_PROMPT,
  type HandoffNoteFields,
} from "./handoffNote";

/**
 * Where a wrap-up is: the agent is answering, its answer is in the draft, or it gave none (the
 * turn failed, was cancelled or the run ended) and the person writes the note.
 */
export type WrapUpState = "answering" | "drafted" | "unanswered";

/** A handoff note being drafted from a project session. */
export interface WrapUp {
  /** The project the note goes to. */
  projectId: string;
  /** Where the wrap-up turn starts in the session's transcript. */
  start: number;
  state: WrapUpState;
  /** The note as it stands, the agent's answer as the person changed it. */
  draft: HandoffNoteFields;
  /** Whether its panel is open; Escape closes it and Wrap up opens it again. */
  shown: boolean;
}

interface WrapUpStoreState {
  /** The wrap-ups by session key; never stored, so a draft lasts until the app closes. */
  wrapUps: Record<string, WrapUp>;
}

/** The handoff notes being drafted from project sessions while the app runs. */
export const useWrapUpStore = create<WrapUpStoreState>(() => ({ wrapUps: {} }));

/** Changes the wrap-up of `key`, when there is one. */
function update(key: string, change: Partial<WrapUp>): void {
  useWrapUpStore.setState((state) => {
    const current = state.wrapUps[key];
    return current ? { wrapUps: { ...state.wrapUps, [key]: { ...current, ...change } } } : state;
  });
}

/** The text of the agent's messages in `items`, one message after another. */
export function agentAnswerText(items: readonly TranscriptItem[]): string {
  return items
    .flatMap((item) =>
      item.kind === "agent_message"
        ? [
            item.content
              .map((block) => (block.type === "text" ? block.text : ""))
              .join("")
              .trim(),
          ]
        : [],
    )
    .filter((text) => text !== "")
    .join("\n\n");
}

/**
 * Sends Wrap up's request to the session as the person's own prompt, opens the draft panel, and
 * fills the draft from the agent's answer once the turn ends.
 *
 * @param key - The session's key.
 * @param session - The session, which must be ready.
 * @param projectId - The project the note goes to.
 * @param text - The prompt as the person sends it, the request unchanged.
 * @returns Once the turn has ended; it rejects, with no wrap-up kept, when the prompt was refused.
 */
export async function sendWrapUp(
  key: string,
  session: AgentSession,
  projectId: string,
  text: string = WRAP_UP_PROMPT,
): Promise<void> {
  const start = session.transcript.length;
  useWrapUpStore.setState((state) => ({
    wrapUps: {
      ...state.wrapUps,
      [key]: { projectId, start, state: "answering", draft: EMPTY_NOTE_FIELDS, shown: true },
    },
  }));
  let reason: Awaited<ReturnType<AgentSession["prompt"]>>;
  try {
    reason = await session.prompt(text);
  } catch (error) {
    discardWrapUp(key);
    throw error;
  }
  if (useWrapUpStore.getState().wrapUps[key]?.start !== start) return;
  if (reason === null || reason === "cancelled") {
    update(key, { state: "unanswered", draft: EMPTY_NOTE_FIELDS, shown: true });
    return;
  }
  const answer = agentAnswerText(session.transcript.slice(start));
  update(key, { state: "drafted", draft: parseHandoffDraft(answer), shown: true });
}

/** Replaces the draft of `key` with what the person wrote. */
export function setWrapUpDraft(key: string, draft: HandoffNoteFields): void {
  update(key, { draft });
}

/** Opens or closes the draft panel of `key`, keeping the draft. */
export function showWrapUp(key: string, shown: boolean): void {
  update(key, { shown });
}

/** Forgets the wrap-up of `key` and its draft. */
export function discardWrapUp(key: string): void {
  useWrapUpStore.setState((state) => {
    if (!state.wrapUps[key]) return state;
    const { [key]: _gone, ...wrapUps } = state.wrapUps;
    return { wrapUps };
  });
}

// The drafts belong to the account signed in, as its sessions do.
onVaultLock(() => {
  useWrapUpStore.setState({ wrapUps: {} });
});
