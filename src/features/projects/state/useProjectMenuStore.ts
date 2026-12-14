import { create } from "zustand";

type ProjectMenuState = (
  | { open: false }
  | {
      open: true;
      /** The control the menu hangs under; with none, the menu sits under the top bar. */
      anchor: HTMLElement | null;
      /** Where focus goes when the menu closes. */
      returnFocus: HTMLElement | null;
    }
) & {
  show: (anchor: HTMLElement | null) => void;
  close: () => void;
};

/** Whether the menu that switches projects is open, and where it hangs. */
export const useProjectMenuStore = create<ProjectMenuState>((set) => ({
  open: false,
  show: (anchor) => {
    const active = document.activeElement;
    set({
      open: true,
      anchor,
      returnFocus: anchor ?? (active instanceof HTMLElement ? active : null),
    });
  },
  close: () => set({ open: false }),
}));
