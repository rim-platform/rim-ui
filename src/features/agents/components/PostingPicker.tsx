import { useId, useState, type ReactNode } from "react";

import { Button } from "../../../shared/ui/Button";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import {
  ASK,
  chosenChannels,
  postingAllowsMore,
  samePosting,
  type AgentPosting,
} from "../runtime/posting";
import { channelsInWords } from "../runtime/postingWords";
import { Check, Spinner } from "./AgentGrantsPicker";
import { FILTER_FROM } from "./grantsPickerData";

/** A channel the agent can read, and so may be let post in. */
export interface PostingChoice {
  workspaceId: string;
  workspaceName: string;
  channelId: string;
  /** Its name without the "#", as it is shown. */
  name: string;
  isPrivate: boolean;
}

/** What stands for a chosen channel that isn't among the ones listed. */
const UNNAMED_CHANNEL = "A channel RIM can't name";

/** A setting being changed; choosing channels can have none ticked yet. */
interface Draft {
  kind: AgentPosting["kind"];
  /** The ticked channels, kept while another way is chosen. */
  channels: Record<string, string[]>;
}

function draftOf(posting: AgentPosting): Draft {
  return { kind: posting.kind, channels: posting.kind === "chosen" ? posting.channels : {} };
}

/** The setting a draft stands for, or `null` when it chooses channels and none is ticked. */
function postingOfDraft({ kind, channels }: Draft): AgentPosting | null {
  if (kind === "ask") return ASK;
  if (kind === "all") return { kind };
  const ticked = Object.entries(channels).filter(([, ids]) => ids.length > 0);
  return ticked.length === 0 ? null : { kind, channels: Object.fromEntries(ticked) };
}

/** The key a channel is told apart by. */
function keyOf(workspaceId: string, channelId: string): string {
  return `${workspaceId}\u0000${channelId}`;
}

/** One of the ways to post, with its help and what it opens under it. */
function Way({
  group,
  checked,
  onChoose,
  label,
  help,
  children,
}: {
  group: string;
  checked: boolean;
  onChoose: () => void;
  label: string;
  help?: string;
  children?: ReactNode;
}) {
  const helpId = useId();
  return (
    <div>
      <label className="flex items-start gap-3 text-sm text-rim-text">
        <input
          type="radio"
          name={group}
          checked={checked}
          onChange={onChoose}
          aria-describedby={help === undefined ? undefined : helpId}
          className="mt-0.5 accent-rim-accent"
        />
        <span className="min-w-0 break-words">{label}</span>
      </label>
      {help !== undefined && (
        <p id={helpId} className="ml-7 text-xs text-rim-text-muted">
          {help}
        </p>
      )}
      {checked && children !== undefined && <div className="ml-5 mt-1">{children}</div>}
    </div>
  );
}

/** The checkboxes of the channels an agent can read, by workspace when there are several. */
function ChannelChecks({
  choices,
  saved,
  channels,
  onToggle,
}: {
  choices: readonly PostingChoice[];
  saved: AgentPosting;
  channels: Draft["channels"];
  onToggle: (workspaceId: string, channelId: string, on: boolean) => void;
}) {
  const [filter, setFilter] = useState("");
  const listed = new Set(choices.map((choice) => keyOf(choice.workspaceId, choice.channelId)));
  // Listed all the same, so that they can be taken out.
  const unnamed = chosenChannels(saved).filter(
    (ref) => !listed.has(keyOf(ref.workspaceId, ref.channelId)),
  );
  const needle = filter.trim().toLowerCase();
  const shown = choices.filter((choice) => choice.name.toLowerCase().includes(needle));
  const workspaces = new Map(choices.map((choice) => [choice.workspaceId, choice.workspaceName]));
  const ticked = (workspaceId: string, channelId: string) =>
    channels[workspaceId]?.includes(channelId) ?? false;
  const row = (choice: PostingChoice) => (
    <Check
      key={keyOf(choice.workspaceId, choice.channelId)}
      checked={ticked(choice.workspaceId, choice.channelId)}
      onChange={(on) => onToggle(choice.workspaceId, choice.channelId, on)}
    >
      #{choice.name}{" "}
      {choice.isPrivate && <span className="text-xs text-rim-text-muted">private channel</span>}
    </Check>
  );
  return (
    <div role="group" aria-label="Channels">
      {choices.length === 0 && unnamed.length === 0 && (
        <p className="px-2 py-1.5 text-sm text-rim-text-muted">
          There is no channel to choose here.
        </p>
      )}
      {choices.length > FILTER_FROM && (
        <input
          type="search"
          aria-label="Filter channels"
          placeholder="Filter channels"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="mb-1 w-full rounded-lg border border-rim-line bg-rim-void px-3 py-1.5 text-sm text-rim-text"
        />
      )}
      <div className="max-h-64 overflow-y-auto">
        {workspaces.size > 1
          ? [...workspaces].map(([workspaceId, name]) => {
              const rows = shown.filter((choice) => choice.workspaceId === workspaceId);
              return (
                rows.length > 0 && (
                  <div key={workspaceId} role="group" aria-label={name}>
                    <p className="px-2 pt-1.5 text-xs font-medium text-rim-text-muted">{name}</p>
                    {rows.map(row)}
                  </div>
                )
              );
            })
          : shown.map(row)}
        {unnamed.map(({ workspaceId, channelId }) => (
          <Check
            key={keyOf(workspaceId, channelId)}
            checked={ticked(workspaceId, channelId)}
            onChange={(on) => onToggle(workspaceId, channelId, on)}
          >
            {UNNAMED_CHANNEL}
          </Check>
        ))}
      </div>
    </div>
  );
}

/**
 * Chooses where agents post without the person confirming each message: nowhere, in chosen
 * channels, or in every channel they can read. Changes stay a draft until they are saved, and
 * saving one that lets them post in more places asks first.
 *
 * @param posting - The setting as kept. When it changes elsewhere, the draft starts again from it.
 * @param choices - The channels that can be read and are not encrypted.
 * @param isPending - Whether the channels are still loading.
 * @param agentName - The name of the one agent it is for, or `null` for a project's agents.
 * @param onSave - Keeps the setting chosen.
 * @param onCancel - Called when the changes are dropped, which also closes a dialog; without it,
 *   Cancel can only be used while something changed.
 */
export function PostingPicker({
  posting,
  choices,
  isPending,
  agentName,
  onSave,
  onCancel,
}: {
  posting: AgentPosting;
  choices: readonly PostingChoice[];
  isPending: boolean;
  agentName: string | null;
  onSave: (posting: AgentPosting) => void;
  onCancel?: () => void;
}) {
  const group = useId();
  const [base, setBase] = useState(posting);
  const [draft, setDraft] = useState(() => draftOf(posting));
  const [confirming, setConfirming] = useState(false);
  if (!samePosting(base, posting)) {
    setBase(posting);
    setDraft(draftOf(posting));
    setConfirming(false);
  }

  const one = agentName !== null;
  const everywhere = one ? "every channel it can read" : "every channel they can read";
  const consequence = `They carry your name. Anything ${one ? "this agent reads" : "these agents read"}, including private channels and text meant to trick ${one ? "it" : "them"}, can end up in a channel you allow here.`;
  const next = postingOfDraft(draft);
  const changed = next === null || !samePosting(posting, next);

  const choose = (kind: Draft["kind"]) => setDraft((current) => ({ ...current, kind }));
  const toggle = (workspaceId: string, channelId: string, on: boolean) =>
    setDraft((current) => {
      const others = (current.channels[workspaceId] ?? []).filter((id) => id !== channelId);
      return {
        ...current,
        channels: { ...current.channels, [workspaceId]: on ? [...others, channelId] : others },
      };
    });
  const save = () => {
    if (next === null) return;
    if (postingAllowsMore(posting, next)) setConfirming(true);
    else onSave(next);
  };

  /** Where the draft lets them post, with each channel's workspace when there are several. */
  const where = (): string => {
    if (next === null || next.kind !== "chosen") return everywhere;
    const several = new Set(choices.map((choice) => choice.workspaceId)).size > 1;
    const names = chosenChannels(next).map(({ workspaceId, channelId }) => {
      const choice = choices.find(
        (item) => item.workspaceId === workspaceId && item.channelId === channelId,
      );
      if (!choice) return null;
      return several ? `${choice.name} in ${choice.workspaceName}` : choice.name;
    });
    return channelsInWords(names, names.length);
  };

  return (
    <div className="space-y-3">
      <fieldset className="min-w-0 space-y-2">
        <legend className="sr-only">Posting without asking</legend>
        <Way
          group={group}
          checked={draft.kind === "ask"}
          onChoose={() => choose("ask")}
          label="Ask me before every message"
        />
        <Way
          group={group}
          checked={draft.kind === "chosen"}
          onChoose={() => choose("chosen")}
          label="Post without asking in the channels I choose"
        >
          {isPending ? (
            <Spinner />
          ) : (
            <ChannelChecks
              choices={choices}
              saved={posting}
              channels={draft.channels}
              onToggle={toggle}
            />
          )}
        </Way>
        <Way
          group={group}
          checked={draft.kind === "all"}
          onChoose={() => choose("all")}
          label={`Post without asking in ${everywhere}`}
          help="Also private channels, and channels added later."
        />
      </fieldset>
      {draft.kind !== "ask" && (
        <>
          <div className="rounded-lg border border-rim-warm/40 bg-rim-warm/10 px-3 py-2 text-sm">
            <p className="font-medium text-rim-warm">
              You will not see these messages before your team does
            </p>
            <p className="mt-0.5 text-rim-text">{consequence}</p>
          </div>
          <p className="text-xs text-rim-text-muted">
            RIM still asks for @channel and @here, and after 10 messages in 10 minutes.
            {!one && " Workers always ask."}
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={!changed || next === null} onClick={save}>
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!changed && onCancel === undefined}
          onClick={() => {
            setDraft(draftOf(posting));
            onCancel?.();
          }}
        >
          Cancel
        </Button>
      </div>
      {confirming && next !== null && (
        <ConfirmActionDialog
          title={`Let ${one ? showInvisibleCharacters(agentName) : "agents"} post without asking?`}
          description={`${one ? "It" : "They"} will post in ${where()} without asking you${
            next.kind === "all" ? ", also in private channels and channels added later" : ""
          }. You will not see these messages before your team does. ${consequence}`}
          confirmLabel={one ? "Let it post" : "Let them post"}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onSave(next);
          }}
        />
      )}
    </div>
  );
}
