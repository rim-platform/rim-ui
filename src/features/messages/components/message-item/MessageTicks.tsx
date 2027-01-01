import { memo } from "react";
import { Check, CheckCheck } from "lucide-react";

import { cn } from "../../../../shared/ui/cn";
import type { MessageTicksView } from "./types";

/**
 * The ticks on a message the viewer sent in a direct conversation: one faint tick once the server
 * has it, two blue ones once the other person read it. Both take the same space, so a row does not
 * move when its message is read.
 */
export const MessageTicks = memo(function MessageTicks({ state, reader }: MessageTicksView) {
  const read = state === "read";
  const label = !read ? "Sent" : reader ? `Read by ${reader}` : "Read";
  const Icon = read ? CheckCheck : Check;
  return (
    <span
      title={label}
      data-ticks={state}
      className={cn(
        "flex h-5 w-[18px] shrink-0 select-none items-center justify-end self-end",
        read ? "text-rim-accent" : "text-rim-text-faint",
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
});
