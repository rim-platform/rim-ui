import type { UseQueryResult } from "@tanstack/react-query";
import { Info, Loader2 } from "lucide-react";
import { useState } from "react";

import type { ConversationSummaryPage } from "../../conversations/types";
import type { Server } from "../../workspaces/api/useMyServers";
import type { AgentGrants } from "../runtime/grants";
import {
  FILTER_FROM,
  FOLD_FROM,
  NO_GRANT,
  SUGGESTED,
  tickable,
  useGrantSources,
  type Grant,
} from "./grantsPickerData";

/** A checkbox whose label holds `children`. */
export function Check({
  checked,
  disabled = false,
  onChange,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-start gap-3 rounded-lg px-2 py-1.5 text-sm text-rim-text">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 accent-rim-accent"
      />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  );
}

/** Shows that a list is loading. */
export function Spinner() {
  return (
    <div role="status" aria-label="Loading" className="flex justify-center py-3">
      <Loader2 className="h-4 w-4 animate-spin text-rim-text-muted" />
    </div>
  );
}

function WorkspaceGrants({
  workspace,
  list,
  grant,
  filter,
  onChange,
}: {
  workspace: Server;
  list: UseQueryResult<ConversationSummaryPage>;
  grant: Grant;
  filter: string;
  onChange: (grant: Grant) => void;
}) {
  const headingId = `agent-grants-${workspace.id}`;
  const toggleChannel = (id: string, on: boolean) => {
    const others = grant.channelIds.filter((channelId) => channelId !== id);
    onChange({ ...grant, channelIds: on ? [...others, id] : others });
  };
  const all = tickable(list.data);
  const needle = filter.trim().toLowerCase();
  const shown = all.filter((channel) =>
    (channel.title ?? channel.id).toLowerCase().includes(needle),
  );
  const rows = shown.map((channel) => (
    <Check
      key={channel.id}
      checked={grant.all || grant.channelIds.includes(channel.id)}
      disabled={grant.all}
      onChange={(on) => toggleChannel(channel.id, on)}
    >
      {channel.title ?? channel.id}{" "}
      {SUGGESTED.test(channel.title ?? "") && (
        <span className="ml-2 rounded-full bg-rim-panel-soft px-2 py-0.5 text-xs text-rim-text-muted">
          Suggested
        </span>
      )}
      {channel.isPrivate && (
        <span className="ml-2 text-xs text-rim-text-muted">private channel</span>
      )}
    </Check>
  ));
  const folded = all.length > FOLD_FROM;
  // Open at first when something is ticked; after that it stays as the person leaves it.
  const [openAtStart] = useState(grant.all || grant.channelIds.length > 0);
  return (
    <section aria-labelledby={headingId}>
      <h5 id={headingId} className="break-words text-sm font-medium text-rim-text">
        {workspace.name}
      </h5>
      <Check checked={grant.all} onChange={(next) => onChange({ ...grant, all: next })}>
        All channels you can see
        <span className="block text-xs text-rim-text-muted">
          Includes private channels you&apos;re in, and channels you join later.
        </span>
      </Check>
      {list.isPending && <Spinner />}
      {list.isError && (
        <p role="alert" className="px-2 py-1.5 text-xs text-rim-danger">
          Could not load this workspace&apos;s channels
        </p>
      )}
      {folded ? (
        <details open={openAtStart || needle !== "" || undefined}>
          <summary className="cursor-pointer px-2 py-1.5 text-sm text-rim-text-muted">
            {all.length} channels
          </summary>
          {rows}
        </details>
      ) : (
        rows
      )}
      {list.data?.pageInfo.hasNext && (
        <p className="px-2 py-1.5 text-xs text-rim-text-muted">
          Only the first {list.data.items.length} channels are listed here. All channels you can see
          also covers the rest.
        </p>
      )}
    </section>
  );
}

/**
 * Lists what an agent could read, by workspace, and says plainly where reads go and how posting
 * works. Nothing is ticked for the person; channels that sound like engineering work are only
 * tagged.
 */
export function AgentGrantsPicker({
  draft,
  onChange,
}: {
  draft: AgentGrants;
  onChange: (next: AgentGrants) => void;
}) {
  const { servers, workspaces, lists } = useGrantSources();
  const [filter, setFilter] = useState("");
  const total = lists.reduce((sum, list) => sum + tickable(list.data).length, 0);

  return (
    <>
      <p className="text-sm text-rim-text-muted">
        Nothing is shared until you tick it. Suggested means the channel&apos;s name sounds like
        engineering work.
      </p>
      {total > FILTER_FROM && (
        <input
          type="search"
          aria-label="Filter channels"
          placeholder="Filter channels"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="mt-3 w-full rounded-lg border border-rim-line bg-rim-void px-3 py-1.5 text-sm text-rim-text"
        />
      )}
      <div className="mt-3 max-h-[50vh] space-y-4 overflow-y-auto">
        {servers.isPending && <Spinner />}
        {servers.isError && (
          <p role="alert" className="text-sm text-rim-danger">
            Could not load your workspaces
          </p>
        )}
        {servers.isSuccess && workspaces.length === 0 && (
          <p className="text-sm text-rim-text-muted">You have no workspaces yet.</p>
        )}
        {workspaces.map((workspace, index) => (
          <WorkspaceGrants
            key={workspace.id}
            workspace={workspace}
            list={lists[index]}
            grant={draft[workspace.id] ?? NO_GRANT}
            filter={filter}
            onChange={(grant) => onChange({ ...draft, [workspace.id]: grant })}
          />
        ))}
      </div>
      <p className="mt-3 text-xs text-rim-text-muted">
        Direct messages, groups and encrypted channels aren&apos;t listed: agents can&apos;t read
        them.
      </p>
      <p className="mt-3 flex items-start gap-2 text-[13px] text-rim-text">
        <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        What it reads is sent to its model provider.
      </p>
      <p className="mt-1 text-[13px] text-rim-text-muted">
        Posting isn&apos;t granted here: the agent can ask to post in a channel it reads, and you
        see the whole message and choose Send or Discard, unless you let it post without asking.
      </p>
    </>
  );
}
