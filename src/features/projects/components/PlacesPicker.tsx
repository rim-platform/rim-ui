import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useState } from "react";

import { queryKeys } from "../../../core/query/keys";
import { Check, Spinner } from "../../agents/components/AgentGrantsDialog";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { BROWSE_FILTER, fetchChannels } from "../../conversations/api/useChannels";
import { useHomeWorkspaces, type HomeWorkspace } from "../../home/api/useHomeWorkspaces";
import { useMyServers } from "../../workspaces/api/useMyServers";
import { CHANNEL_GONE, WORKSPACE_GONE } from "../hooks/useProjectChannels";
import { counted, workspaceIdsOf } from "../state/projectPlaces";
import type { ProjectPlaces } from "../state/useProjectsStore";

type Place = ProjectPlaces[string];

const NO_PLACE: Place = { all: false, channelIds: [] };

/** The channels listed before "Show more". */
const CHANNELS_SHOWN = 8;

const TEXT_BUTTON =
  "rounded px-2 py-1 text-xs text-rim-accent hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent";

/** A line saying that something did not load, with Retry. */
function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-2 py-1">
      <p role="alert" className="text-xs text-rim-danger">
        {text}
      </p>
      <button type="button" onClick={onRetry} className={TEXT_BUTTON}>
        Retry
      </button>
    </div>
  );
}

/** One workspace: a checkbox for all of it, and its channels when opened. */
function WorkspacePlace({
  workspace,
  place,
  onChange,
}: {
  workspace: HomeWorkspace;
  place: Place;
  onChange: (place: Place) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(place.channelIds.length > 0);
  const [showAll, setShowAll] = useState(false);
  // The channels picked when the form opened come first, and stay there while it is open.
  const [pickedFirst] = useState(() => new Set(place.channelIds));
  const list = useQuery({
    queryKey: queryKeys.channels(workspace.id),
    enabled: open || place.channelIds.length > 0,
    staleTime: 30_000,
    queryFn: () => fetchChannels(workspace.id, BROWSE_FILTER),
  });
  const label = showInvisibleCharacters(workspace.label);
  const items = list.data?.items ?? [];
  // An encrypted channel is listed only to take it out again.
  const offered = items.filter((channel) => !channel.encryptedAt || pickedFirst.has(channel.id));
  const channels = [
    ...offered.filter((channel) => pickedFirst.has(channel.id)),
    ...offered.filter((channel) => !pickedFirst.has(channel.id)),
  ];
  const shown = showAll ? channels : channels.slice(0, CHANNELS_SHOWN);
  const gone =
    list.data?.pageInfo.hasNext === false
      ? place.channelIds.filter((id) => !items.some((channel) => channel.id === id))
      : [];
  const covers = place.all
    ? "whole workspace"
    : place.channelIds.length > 0
      ? counted(place.channelIds.length, "channel")
      : null;

  const toggleChannel = (id: string, on: boolean) => {
    const others = place.channelIds.filter((channelId) => channelId !== id);
    onChange({ all: false, channelIds: on ? [...others, id] : others });
  };
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <li className="border-b border-rim-line py-1 last:border-b-0">
      <div className="flex items-center gap-1">
        <Check checked={place.all} onChange={(all) => onChange({ all, channelIds: [] })}>
          <span className="font-medium">{label}</span>
        </Check>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`Channels in ${label}`}
          onClick={() => setOpen(!open)}
          className="shrink-0 rounded p-1 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          <Chevron aria-hidden className="h-4 w-4" />
        </button>
        <span className="ml-auto pr-2 text-right text-xs text-rim-text-muted">
          {covers !== null && <span className="block">{covers}</span>}
          {!workspace.local && (
            <span className="block">on another server, agents can&apos;t read it</span>
          )}
        </span>
      </div>
      {open && (
        <div id={listId} role="group" aria-label={`Channels in ${label}`} className="pl-6">
          {list.isPending && <Spinner />}
          {list.isError && (
            <LoadError
              text="Could not load this workspace's channels"
              onRetry={() => void list.refetch()}
            />
          )}
          {list.isSuccess && channels.length === 0 && gone.length === 0 && (
            <p className="px-2 py-1.5 text-xs text-rim-text-muted">No channels to choose.</p>
          )}
          {gone.map((id) => (
            <Check key={id} checked onChange={() => toggleChannel(id, false)}>
              {CHANNEL_GONE}
            </Check>
          ))}
          {shown.map((channel) => (
            <Check
              key={channel.id}
              checked={place.all || place.channelIds.includes(channel.id)}
              disabled={place.all}
              onChange={(on) => toggleChannel(channel.id, on)}
            >
              #{showInvisibleCharacters(channel.title ?? "channel")}
              {channel.isPrivate && (
                <span className="text-xs text-rim-text-muted"> private channel</span>
              )}
            </Check>
          ))}
          {channels.length > shown.length && (
            <button type="button" onClick={() => setShowAll(true)} className={TEXT_BUTTON}>
              Show {channels.length - shown.length} more
            </button>
          )}
          {list.data?.pageInfo.hasNext && (
            <p className="px-2 py-1.5 text-xs text-rim-text-muted">
              Only the first {items.length} channels are listed.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Chooses whole workspaces and single channels. A place the person can no longer see stays
 * listed until they take it out.
 *
 * @param describedBy - The id of what says why the choice is not enough.
 */
export function PlacesPicker({
  places,
  onChange,
  describedBy,
}: {
  places: ProjectPlaces;
  onChange: (places: ProjectPlaces) => void;
  describedBy?: string;
}) {
  const servers = useMyServers();
  const { workspaces } = useHomeWorkspaces();
  const gone = servers.data
    ? workspaceIdsOf(places).filter((id) => !workspaces.some((workspace) => workspace.id === id))
    : [];

  const setPlace = (workspaceId: string, place: Place) => {
    const { [workspaceId]: _before, ...others } = places;
    const covers = place.all || place.channelIds.length > 0;
    onChange(covers ? { ...others, [workspaceId]: place } : others);
  };

  return (
    <fieldset aria-describedby={describedBy} className="min-w-0">
      <legend className="mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint">
        Workspaces and channels
      </legend>
      <div className="max-h-[40vh] overflow-y-auto rounded-lg border border-rim-line px-2">
        {servers.isPending && <Spinner />}
        {servers.isError && !servers.data && (
          <LoadError text="Could not load your workspaces" onRetry={() => void servers.refetch()} />
        )}
        {servers.data && workspaces.length === 0 && (
          <p className="px-2 py-2 text-sm text-rim-text-muted">You have no workspaces yet.</p>
        )}
        <ul>
          {workspaces.map((workspace) => (
            <WorkspacePlace
              key={workspace.id}
              workspace={workspace}
              place={places[workspace.id] ?? NO_PLACE}
              onChange={(place) => setPlace(workspace.id, place)}
            />
          ))}
          {gone.map((id) => (
            <li key={id} className="border-b border-rim-line py-1 last:border-b-0">
              <Check checked onChange={() => setPlace(id, NO_PLACE)}>
                {WORKSPACE_GONE}
              </Check>
            </li>
          ))}
        </ul>
      </div>
    </fieldset>
  );
}
