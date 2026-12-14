import { useEffect } from "react";

import { useAccountVault } from "../../../core/accountVault/accountVault";
import { syncProjects, syncProjectsIfStale } from "./projectSyncApi";

/**
 * Syncs the account's projects with its home server once its data is unlocked, and again when the
 * window gains focus, at most once a minute.
 */
export function useProjectSync(): void {
  const { account } = useAccountVault();
  useEffect(() => {
    if (account === null) return;
    void syncProjects();
    const onFocus = () => void syncProjectsIfStale();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [account]);
}

/** Syncs the account's projects with its home server when the calling page opens. */
export function useSyncProjectsOnOpen(): void {
  useEffect(() => {
    void syncProjects();
  }, []);
}
