import { ChevronDown } from "lucide-react";

import { cn } from "../../../shared/ui/cn";
import { PROJECT_MENU_TRIGGER_ATTRIBUTE } from "../../commands/runtime/appCommands/projectCommandIds";
import { useProjectMenuStore } from "../state/useProjectMenuStore";

/** A project's name that opens the menu to switch to another project. */
export function ProjectNameButton({ name, className }: { name: string; className?: string }) {
  const open = useProjectMenuStore((s) => s.open);
  return (
    <button
      type="button"
      {...{ [PROJECT_MENU_TRIGGER_ATTRIBUTE]: "" }}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={`${name}, switch project`}
      onClick={(e) => {
        const menu = useProjectMenuStore.getState();
        if (menu.open) menu.close();
        else menu.show(e.currentTarget);
      }}
      className={cn(
        "flex max-w-full items-center gap-1.5 rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent",
        className,
      )}
    >
      <span className="min-w-0 break-words">{name}</span>
      <ChevronDown aria-hidden className="h-[1em] w-[1em] shrink-0 text-rim-text-muted" />
    </button>
  );
}
