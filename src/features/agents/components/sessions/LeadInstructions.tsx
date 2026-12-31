import { useId, useState } from "react";

import { Button } from "../../../../shared/ui/Button";
import { TEAM_INSTRUCTIONS_LENGTH } from "../../../projects/state/projectTeam";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { FIELD_CLASS } from "./sessionText";

interface LeadInstructionsProps {
  teamName: string;
  /** The team's instructions for its leads. */
  instructions: string;
  /** The text changed for this lead, or `null` for the team's own. */
  changed: string | null;
  /** When the instructions are sent, as the sentence says it. */
  goes: string;
  disabled?: boolean;
  onChange: (changed: string | null) => void;
}

/**
 * The line saying that a team's instructions go to a lead with the person's prompt, opening to
 * read or change them for that lead only; nothing for a team without any and no change.
 */
export function LeadInstructions({
  teamName,
  instructions,
  changed,
  goes,
  disabled = false,
  onChange,
}: LeadInstructionsProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  if (instructions === "" && changed === null) return null;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-rim-text-muted">{sentence(teamName, changed, goes)}</p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={shown}
          aria-controls={shown ? id : undefined}
          onClick={() => setShown((before) => !before)}
        >
          Read or change
        </Button>
        {changed !== null && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            Use the team&apos;s
          </Button>
        )}
      </div>
      {shown && (
        <textarea
          id={id}
          rows={4}
          value={changed ?? instructions}
          maxLength={TEAM_INSTRUCTIONS_LENGTH}
          disabled={disabled}
          aria-label="Instructions for this lead"
          onChange={(event) => onChange(event.target.value)}
          className={`${FIELD_CLASS} w-full resize-y px-3 py-2`}
        />
      )}
    </div>
  );
}

/** What the line says of the instructions. */
function sentence(teamName: string, changed: string | null, goes: string): string {
  if (changed === null) return `${showInvisibleCharacters(teamName)}'s instructions go ${goes}.`;
  if (changed.trim() === "") return "This lead gets no instructions.";
  return `Your changed instructions go ${goes}, for this lead only.`;
}
