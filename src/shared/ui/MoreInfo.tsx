import type { ReactNode } from "react";

/**
 * A closed-by-default disclosure for the longer explanation of the part of a page above it.
 *
 * @param children - The explanation, shown once the person opens it.
 * @param label - The summary line; "More about this" unless the part needs a name.
 */
export function MoreInfo({
  children,
  label = "More about this",
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <details>
      <summary className="cursor-pointer rounded text-[13px] text-rim-text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rim-accent">
        {label}
      </summary>
      <div className="mt-1 space-y-2 text-[13px] text-rim-text-muted">{children}</div>
    </details>
  );
}
