import { useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { EMPTY_NOTE_FIELDS, isEmptyNote, type HandoffNoteFields } from "../state/handoffNote";
import { useProjectsStore, type HandoffNote } from "../state/useProjectsStore";
import { NoteFields } from "./NoteFields";

/**
 * Writes a new handoff note for a project, or edits `note`. A new one becomes the project's
 * newest and its time is now; an edited one keeps its time.
 */
export function NoteDialog({
  projectId,
  note,
  onClose,
}: {
  projectId: string;
  note?: HandoffNote;
  onClose: () => void;
}) {
  const [fields, setFields] = useState<HandoffNoteFields>(
    note ? { done: note.done, open: note.open, next: note.next } : EMPTY_NOTE_FIELDS,
  );
  const save = () => {
    const store = useProjectsStore.getState();
    if (note) store.editNote(projectId, note.id, fields);
    else store.addNote(projectId, fields, null);
    onClose();
  };
  return (
    <Dialog
      open
      title={note ? "Edit the handoff note" : "Write a handoff note"}
      maxWidth="max-w-lg"
      onClose={onClose}
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isEmptyNote(fields)) save();
        }}
      >
        <NoteFields fields={fields} onChange={setFields} />
        <p className="text-xs text-rim-text-muted">
          Leave a field empty if there is nothing to say.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Discard
          </Button>
          <Button type="submit" disabled={isEmptyNote(fields)}>
            Save note
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
