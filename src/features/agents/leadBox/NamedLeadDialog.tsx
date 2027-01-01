import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import type { OfferedLead, OfferedTeam } from "./leadTeams";
import type { NamedPerson } from "./namedPeople";

interface NamedLeadDialogProps {
  /** The name the message starts with, as it is typed. */
  name: string;
  /** The channel's name without the "#". */
  channelName: string;
  /** The people and bots of that name whom the message can mention. */
  people: readonly NamedPerson[];
  /** The person's agent teams of that name. */
  teams: readonly OfferedTeam[];
  /** The running leads of that name. */
  leads: readonly OfferedLead[];
  onPost: () => void;
  onMention: (person: NamedPerson) => void;
  onStart: (team: OfferedTeam) => void;
  onWrite: (lead: OfferedLead) => void;
  onClose: () => void;
}

/**
 * Asks what a message that starts with an agent team's or a running lead's name is, before anything
 * is sent. Nothing is chosen for the person: the focus starts on the dialog, not on a button.
 */
export function NamedLeadDialog({
  name,
  channelName,
  people,
  teams,
  leads,
  onPost,
  onMention,
  onStart,
  onWrite,
  onClose,
}: NamedLeadDialogProps) {
  const shown = showInvisibleCharacters(name);
  const channel = `#${showInvisibleCharacters(channelName)}`;
  const agent = teams.length > 0 ? "your agent team" : "your running lead";
  const question =
    teams.length > 0 ? "Post this, or start a lead?" : "Post this, or write to your lead?";
  const alike = (person: NamedPerson): boolean =>
    people.filter((other) => called(other) === called(person)).length > 1;
  return (
    <Dialog
      open
      title={people.length > 0 ? `Who is "${shown}"?` : question}
      maxWidth="max-w-md"
      focusPanel
      onClose={onClose}
    >
      <p className="mb-4 break-words text-sm text-rim-text-muted">
        {people.length > 0
          ? `${people.map((person) => `${called(person)} is a ${person.isBot ? "bot" : "person"} here`).join(", ")} and ${shown} is ${agent}.`
          : `"${shown}" is ${agent}. People in ${channel} would see this message.`}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {people.length === 0 && (
          <Button type="button" variant="secondary" onClick={onPost}>
            Post in {channel}
          </Button>
        )}
        {people.map((person) => (
          <Button
            key={person.userId}
            type="button"
            variant="secondary"
            onClick={() => onMention(person)}
          >
            Mention {called(person)}
            {alike(person) && person.mention && ` (@${person.mention})`}
          </Button>
        ))}
        {leads.map((lead) => (
          <Button
            key={lead.sessionKey}
            type="button"
            variant="secondary"
            onClick={() => onWrite(lead)}
          >
            Write to the lead
            {leads.length > 1 && ` in ${showInvisibleCharacters(lead.projectName)}`}
          </Button>
        ))}
        {teams.map((team) => (
          <Button
            key={`${team.projectId}-${team.teamId}`}
            type="button"
            variant="secondary"
            onClick={() => onStart(team)}
          >
            Start a lead{teams.length > 1 && ` in ${showInvisibleCharacters(team.projectName)}`}
          </Button>
        ))}
      </div>
    </Dialog>
  );
}

/** What a person is called in the question. */
function called({ displayName, mention, username }: NamedPerson): string {
  return showInvisibleCharacters(displayName || mention || username || "Someone");
}
