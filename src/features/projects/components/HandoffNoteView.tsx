import { useState } from "react";

import type { Project } from "../state/useProjectsStore";
import { EarlierNotesDialog } from "./EarlierNotesDialog";
import { NoteBody, NoteTime } from "./NoteBody";
import { NoteDialog } from "./NoteDialog";

/** A button that looks like a link, for the note's own actions. */
const NOTE_LINK =
  "rounded text-xs text-rim-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent";

/**
 * Where the person stopped in a project: its newest handoff note under "You stopped here", with
 * Edit note, a new note and the earlier notes, or a way to write the first one.
 */
export function HandoffNoteView({ project }: { project: Project }) {
  const [open, setOpen] = useState<"write" | "edit" | "earlier" | null>(null);
  const [latest, ...earlier] = project.local.notes;
  const close = () => setOpen(null);
  return (
    <section aria-labelledby="project-note" className="min-w-0">
      <h2 id="project-note" className="mb-3 text-base font-semibold text-rim-text">
        Where you stopped
      </h2>
      {latest ? (
        <>
          <div className="mb-3 flex items-center gap-3">
            <span className="shrink-0 text-sm font-semibold text-rim-warm">You stopped here</span>
            <span aria-hidden className="h-px min-w-4 flex-1 bg-rim-warm/70" />
            <NoteTime note={latest} className="shrink-0 text-xs text-rim-warm" />
          </div>
          <NoteBody note={latest} />
          <div className="mt-3 flex flex-wrap gap-4 pl-20">
            <button type="button" onClick={() => setOpen("edit")} className={NOTE_LINK}>
              Edit note
            </button>
            <button type="button" onClick={() => setOpen("write")} className={NOTE_LINK}>
              Write a new note
            </button>
            {earlier.length > 0 && (
              <button type="button" onClick={() => setOpen("earlier")} className={NOTE_LINK}>
                Earlier notes ({earlier.length})
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-rim-text-muted">No handoff note yet.</p>
          <button type="button" onClick={() => setOpen("write")} className={NOTE_LINK}>
            Write a note
          </button>
        </div>
      )}
      {open === "write" && <NoteDialog projectId={project.id} onClose={close} />}
      {open === "edit" && latest && (
        <NoteDialog projectId={project.id} note={latest} onClose={close} />
      )}
      {open === "earlier" && <EarlierNotesDialog notes={earlier} onClose={close} />}
    </section>
  );
}
