import { useEffect, useState } from "react";
import { homeDir } from "@tauri-apps/api/path";

import { logger } from "../../../../core/logger";

/** The person's home folder, a full path, or `null` until it is known or when it can't be read. */
export function useHomeFolder(): string | null {
  const [folder, setFolder] = useState<string | null>(null);
  useEffect(() => {
    let shown = true;
    homeDir().then(
      (path) => {
        if (shown) setFolder(path);
      },
      (error: unknown) => logger.warn("[RIM:agents] the home folder is not known", error),
    );
    return () => {
      shown = false;
    };
  }, []);
  return folder;
}
