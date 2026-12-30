import { useCallback, useEffect, useState } from "react";

import { projectRepos, type ProjectRepo } from "../../agents/acp/workerFolder";
import { errorMessage } from "../runtime/pastWorkerActions";

/** What is known of the repositories in a project's folder. */
export type ReposCheck =
  | { kind: "checking" }
  | { kind: "failed"; message: string }
  | { kind: "read"; repos: ProjectRepo[] };

const CHECKING: ReposCheck = { kind: "checking" };

/**
 * Reads the branch and uncommitted changes of each repository in a project's folder while the
 * component using it is shown, and again when the project or its folder changes. An answer for
 * another project is dropped.
 *
 * @param projectId - The project, or `null` to read nothing.
 * @param folder - The project's folder, a full path, or `null` to read nothing.
 * @returns What was read, and a way to read it again, which shows it as being checked meanwhile.
 */
export function useProjectRepos(
  projectId: string | null,
  folder: string | null,
): { check: ReposCheck; checkAgain: () => void } {
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<{ asked: string; check: ReposCheck } | null>(null);
  const asked = JSON.stringify([projectId, folder, round]);
  useEffect(() => {
    if (projectId === null || folder === null) return;
    let current = true;
    projectRepos(folder).then(
      (repos) => {
        if (current) setAnswer({ asked, check: { kind: "read", repos } });
      },
      (error: unknown) => {
        if (current) setAnswer({ asked, check: { kind: "failed", message: errorMessage(error) } });
      },
    );
    return () => {
      current = false;
    };
  }, [projectId, folder, asked]);
  const checkAgain = useCallback(() => setRound((value) => value + 1), []);
  return { check: answer?.asked === asked ? answer.check : CHECKING, checkAgain };
}
