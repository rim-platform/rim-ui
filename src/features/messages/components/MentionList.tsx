import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import { SquareTerminal } from "lucide-react";

import { Avatar } from "../../../shared/ui/Avatar";
import { BotBadge } from "../../../shared/ui/BotBadge";
import { cn } from "../../../shared/ui/cn";
import { useOwnWindow } from "../../../shared/ui/ownWindow";
import type { AtRow } from "../../agents/leadBox/leadTeams";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";

/** A member the mention list offers. */
export interface MentionSuggestion {
  userId: string;
  /** The text a mention inserts after `@`: the handle as it reads, `null` when none reads. */
  mention: string | null;
  /** The member's whole handle without `@`, when known. */
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  /** The member is a bot. */
  isBot?: boolean;
}

interface MentionListProps {
  people: readonly MentionSuggestion[];
  /** The agent teams and running leads, listed under the people. */
  rows: readonly AtRow[];
  /** The place of the highlighted row, counted over the people and then the rows. */
  selected: number;
  /** The list's id; a row's is this, a hyphen and its place. */
  id: string;
  style: CSSProperties;
  onPerson: (person: MentionSuggestion) => void;
  onRow: (row: AtRow) => void;
}

/**
 * What the `@` typed in a message box can mean: the people and bots, then the person's agent teams
 * and running leads, which a pick addresses the box to instead of posting.
 */
export function MentionList({
  people,
  rows,
  selected,
  id,
  style,
  onPerson,
  onRow,
}: MentionListProps) {
  const { win } = useOwnWindow();
  return createPortal(
    <div
      id={id}
      role="listbox"
      aria-label={rows.length > 0 ? "People, agent teams and leads" : "People"}
      className="max-w-md rounded-lg border border-rim-line bg-rim-panel shadow-lg"
      style={style}
    >
      {people.map((person, index) => (
        <button
          key={person.userId}
          id={`${id}-${index}`}
          type="button"
          role="option"
          aria-selected={index === selected}
          onClick={() => onPerson(person)}
          className={cn(
            "flex w-full items-center gap-2 px-3 py-1.5 text-sm",
            index === selected
              ? "bg-rim-accent/20 text-rim-text"
              : "text-rim-text hover:bg-rim-void/50",
          )}
        >
          <Avatar
            url={person.avatarUrl}
            name={person.displayName ?? person.mention ?? ""}
            userId={person.userId}
            size="sm"
          />
          <span className="font-medium">{person.displayName ?? person.mention}</span>
          {person.isBot && <BotBadge />}
          {person.mention && <span className="text-rim-text-faint">@{person.mention}</span>}
        </button>
      ))}
      {rows.map((row, index) => {
        const place = people.length + index;
        const { key, name, label, detail } = describe(row);
        return (
          <button
            key={key}
            id={`${id}-${place}`}
            type="button"
            role="option"
            aria-selected={place === selected}
            aria-label={label}
            onClick={() => onRow(row)}
            className={cn(
              "flex w-full items-start gap-2 px-3 py-1.5 text-left",
              place === selected ? "bg-rim-accent/20" : "hover:bg-rim-void/50",
            )}
          >
            <SquareTerminal aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rim-accent" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-rim-text">{name}</span>
              <span className="block truncate text-xs text-rim-text-muted">{detail}</span>
            </span>
          </button>
        );
      })}
      {selected >= people.length && rows.length > 0 && (
        <div className="border-t border-rim-line px-3 py-1 text-[11px] text-rim-text-muted">
          Nothing is posted.
        </div>
      )}
    </div>,
    win.document.body,
  );
}

/** What a team's or a running lead's row shows, and what it is called to assistive technology. */
function describe(row: AtRow): { key: string; name: string; label: string; detail: ReactNode } {
  if (row.kind === "team") {
    const { projectId, teamId } = row.team;
    const name = showInvisibleCharacters(row.team.teamName);
    const project = showInvisibleCharacters(row.team.projectName);
    return {
      key: `team-${projectId}-${teamId}`,
      name,
      label: `${name}, agent team in ${project}, starts a lead on this computer`,
      detail: `Start a lead in ${project}`,
    };
  }
  const { sessionKey, status } = row.lead;
  const name = showInvisibleCharacters(row.lead.title);
  const project = showInvisibleCharacters(row.lead.projectName);
  return {
    key: `lead-${sessionKey}`,
    name,
    label: `${name}, running lead in ${project}, writes to it`,
    detail: (
      <>
        Write to this lead
        {status === "working" && " · Working"}
        {status === "waiting" && <span className="text-rim-warm"> · Waits for you</span>}
      </>
    ),
  };
}
