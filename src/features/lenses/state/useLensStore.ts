import { create } from "zustand";

const LENS_USED_KEY = "rim:lens-used";

function readLensUsed(): boolean {
  try {
    return localStorage.getItem(LENS_USED_KEY) === "1";
  } catch {
    return false;
  }
}

type LensState = {
  /** Whether a lens has been applied on this device before. */
  lensUsed: boolean;
  activeLenses: Record<string, string | null>;
  lensPickerOpen: boolean;

  setActiveLens: (conversationId: string, lensId: string | null) => void;
  getActiveLens: (conversationId: string) => string | null;
  setLensPickerOpen: (open: boolean) => void;
};

export const useLensStore = create<LensState>((set, get) => ({
  activeLenses: {},
  lensPickerOpen: false,
  lensUsed: readLensUsed(),

  setActiveLens: (conversationId, lensId) => {
    if (lensId !== null) {
      try {
        localStorage.setItem(LENS_USED_KEY, "1");
      } catch {
        // The flag only lasts for this session.
      }
    }
    set((state) => ({
      activeLenses: { ...state.activeLenses, [conversationId]: lensId },
      lensUsed: state.lensUsed || lensId !== null,
    }));
  },

  getActiveLens: (conversationId) => get().activeLenses[conversationId] ?? null,

  setLensPickerOpen: (open) => set({ lensPickerOpen: open }),
}));
