import { Dialog } from "../../../shared/ui/Dialog";
import type { HandoffNote } from "../state/useProjectsStore";
import { NoteBody, NoteTime } from "./NoteBody";

/** The notes before a project's newest, the newest first, to read. */
export function EarlierNotesDialog({
  notes,
  onClose,
}: {
  notes: HandoffNote[];
  onClose: () => void;
}) {
  return (
    <Dialog open title="Earlier notes" maxWidth="max-w-lg" onClose={onClose}>
      <ol aria-label="Earlier notes" className="max-h-[60vh] space-y-5 overflow-y-auto pr-1">
        {notes.map((note) => (
          <li
            key={note.id}
            className="space-y-2 border-t border-rim-line pt-3 first:border-t-0 first:pt-0"
          >
            <NoteTime note={note} className="block text-xs text-rim-text-muted" />
            <NoteBody note={note} />
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
