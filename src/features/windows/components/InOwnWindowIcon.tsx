import { ExternalLink } from "lucide-react";

/** Marks a list's row whose agent session or chat is in a window of its own. */
export function InOwnWindowIcon() {
  return (
    <ExternalLink
      role="img"
      aria-label="In its own window"
      className="h-3.5 w-3.5 shrink-0 text-rim-text-muted"
    />
  );
}
