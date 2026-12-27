import { useEffect } from "react";

import { useShellStore } from "../state/useShellStore";

/**
 * After an account is created here or linked to this desktop app, opens Home once and clears the
 * flag, so a later workspace switch or sign-in opens nothing. The flag is dropped without opening
 * Home when the person has already picked a conversation or started a direct message.
 */
export function useOpenHomeOnce(): void {
  const pending = useShellStore((s) => s.openHomeOnce);
  const selected = useShellStore((s) => s.selectedConversationId);
  const draft = useShellStore((s) => s.draftDirect);

  useEffect(() => {
    if (!pending) return;
    const shell = useShellStore.getState();
    shell.setOpenHomeOnce(false);
    if (selected !== null || draft !== null) return;
    shell.setMainSurface({ kind: "home" });
  }, [pending, selected, draft]);
}
