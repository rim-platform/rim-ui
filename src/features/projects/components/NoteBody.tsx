import { Fragment } from "react";

import { formatEditedAt, formatTime } from "../../../shared/utils/formatTime";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { noteFieldsShown } from "../state/handoffNote";
import type { HandoffNote } from "../state/useProjectsStore";

/** The fields of a note that have text, each under its label, with the line breaks kept. */
export function NoteBody({ note }: { note: HandoffNote }) {
  return (
    <dl className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
      {noteFieldsShown(note).map(({ key, label, text }) => (
        <Fragment key={key}>
          <dt className="font-semibold text-rim-text">{label}</dt>
          <dd className="whitespace-pre-wrap break-words text-rim-text">
            {showInvisibleCharacters(text)}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** When a note was saved, as a day and time with the full date on hover. */
export function NoteTime({ note, className }: { note: HandoffNote; className: string }) {
  return (
    <time dateTime={note.savedAt} title={formatEditedAt(note.savedAt)} className={className}>
      {formatTime(note.savedAt)}
    </time>
  );
}
