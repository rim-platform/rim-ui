import { useId } from "react";

import {
  NOTE_FIELD_LENGTH,
  NOTE_FIELDS,
  type HandoffNoteFields,
  type NoteField,
} from "../state/handoffNote";

const FIELD_CLASS =
  "w-full resize-y rounded-lg border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40 disabled:opacity-60";

/** The three labelled fields of a handoff note: Done, Open and Next. */
export function NoteFields({
  fields,
  onChange,
  disabled = false,
}: {
  fields: HandoffNoteFields;
  onChange: (fields: HandoffNoteFields) => void;
  disabled?: boolean;
}) {
  const baseId = useId();
  const change = (key: NoteField, text: string) => onChange({ ...fields, [key]: text });
  return (
    <div className="space-y-3">
      {NOTE_FIELDS.map(({ key, label }) => (
        <div key={key}>
          <label
            htmlFor={`${baseId}-${key}`}
            className="mb-1 block text-sm font-semibold text-rim-text"
          >
            {label}
          </label>
          <textarea
            id={`${baseId}-${key}`}
            rows={3}
            value={fields[key]}
            disabled={disabled}
            maxLength={NOTE_FIELD_LENGTH}
            onChange={(event) => change(key, event.target.value)}
            className={FIELD_CLASS}
          />
        </div>
      ))}
    </div>
  );
}
