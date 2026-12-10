import { create } from "zustand";

interface NewProjectState {
  open: boolean;
  show: () => void;
  close: () => void;
}

/** Whether the dialog that makes a project is open. */
export const useNewProjectStore = create<NewProjectState>((set) => ({
  open: false,
  show: () => set({ open: true }),
  close: () => set({ open: false }),
}));
