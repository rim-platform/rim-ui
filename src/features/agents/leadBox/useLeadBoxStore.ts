/**
 * The message boxes addressed to an agent team, and how their leads' starts go. What a person
 * writes in one is for the lead alone: it is kept here, apart from the drafts of messages, and
 * nothing here is ever posted.
 */

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";

/** A message box addressed to an agent team. */
export interface LeadBox {
  projectId: string;
  teamId: string;
  /** The agent program chosen, or `null` for the project's own or the first usable one. */
  profileId: string | null;
  /** The task as written so far. */
  text: string;
  /** The lead instructions changed for this start, or `null` for the team's own. */
  instructions: string | null;
}

interface LeadBoxState {
  /** The boxes, by the key the message box keeps its draft under. */
  boxes: Record<string, LeadBox>;
  /** Addresses the box `key` to a team, with `text` as the task so far. */
  open: (key: string, team: Pick<LeadBox, "projectId" | "teamId">, text: string) => void;
  /** Changes the box `key`; nothing when it is not open. */
  update: (key: string, patch: Partial<Omit<LeadBox, "projectId" | "teamId">>) => void;
  /** Drops the box `key` with what it holds. */
  close: (key: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

/** The well-formed boxes of what the storage held. */
function readBoxes(persisted: unknown): Record<string, LeadBox> {
  const stored = isRecord(persisted) && isRecord(persisted.boxes) ? persisted.boxes : {};
  const boxes: [string, LeadBox][] = [];
  for (const [key, value] of Object.entries(stored)) {
    if (!isRecord(value)) continue;
    const { projectId, teamId, profileId, text, instructions } = value;
    if (typeof projectId !== "string" || typeof teamId !== "string") continue;
    if (typeof text !== "string" || !isTextOrNull(profileId) || !isTextOrNull(instructions)) {
      continue;
    }
    boxes.push([key, { projectId, teamId, profileId, text, instructions }]);
  }
  return Object.fromEntries(boxes);
}

/** The addressed message boxes, kept per account under the vault. */
export const useLeadBoxStore = create<LeadBoxState>()(
  persist(
    (set) => ({
      boxes: {},
      open: (key, { projectId, teamId }, text) =>
        set((state) => ({
          boxes: {
            ...state.boxes,
            [key]: { projectId, teamId, profileId: null, text, instructions: null },
          },
        })),
      update: (key, patch) =>
        set((state) => {
          const box = state.boxes[key];
          return box ? { boxes: { ...state.boxes, [key]: { ...box, ...patch } } } : state;
        }),
      close: (key) =>
        set((state) => {
          if (!state.boxes[key]) return state;
          const { [key]: _closed, ...boxes } = state.boxes;
          return { boxes };
        }),
    }),
    {
      name: "rim-lead-boxes",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      partialize: (state) => ({ boxes: state.boxes }),
      merge: (persisted, current) => ({ ...current, boxes: readBoxes(persisted) }),
    },
  ),
);
registerSealedStore(useLeadBoxStore);
// Hydrates at once as well, for when this module loads after the vault was unlocked.
void useLeadBoxStore.persist.rehydrate();

/** How the start of a box's lead goes: it runs, or it failed and says why. */
export type LeadStart =
  | { state: "starting" }
  | {
      state: "failed";
      message: string;
      /** The lead's session, when one started before the start failed. */
      sessionKey: string | null;
    };

/** The starts that run or failed, by the box's key, in memory only. */
export const useLeadStartStore = create<{ starts: Record<string, LeadStart> }>(() => ({
  starts: {},
}));
