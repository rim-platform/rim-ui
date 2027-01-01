import { useEffect, useRef, type RefObject } from "react";

import { AGENT_TITLE_LENGTH } from "../../state/useAgentSessionsStore";

/**
 * Gives focus back to the button that starts a rename once the field has closed, unless focus
 * already moved to something the person chose.
 *
 * @param renaming - Whether the field is open.
 * @param buttonRef - The button that opens the field.
 */
export function useRestoreRenameFocus(renaming: boolean, buttonRef: RefObject<HTMLElement | null>) {
  const wasRenaming = useRef(false);
  useEffect(() => {
    if (wasRenaming.current && !renaming) {
      const button = buttonRef.current;
      const doc = button?.ownerDocument;
      if (!doc?.activeElement || doc.activeElement === doc.body) button?.focus();
    }
    wasRenaming.current = renaming;
  }, [renaming, buttonRef]);
}

/**
 * A text field that renames a session in place: Enter or leaving the field saves a changed name, Escape cancels.
 * It takes focus with its text selected.
 *
 * @param value - The name the field starts with.
 * @param onSave - Receives the text as written, empty when the person cleared it; not called when the text is unchanged.
 * @param onCancel - Runs when the person pressed Escape or left the text unchanged.
 * @param label - The field's accessible name.
 */
export function SessionRenameField({
  value,
  onSave,
  onCancel,
  label = "Session name",
}: {
  value: string;
  onSave: (text: string) => void;
  onCancel: () => void;
  label?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const text = ref.current?.value ?? value;
    if (save && text !== value) onSave(text);
    else onCancel();
  };
  return (
    <input
      ref={ref}
      type="text"
      defaultValue={value}
      maxLength={AGENT_TITLE_LENGTH}
      aria-label={label}
      data-owns-escape=""
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
      className="min-w-0 flex-1 rounded border border-rim-line bg-rim-void px-2 py-0.5 text-sm text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
    />
  );
}
