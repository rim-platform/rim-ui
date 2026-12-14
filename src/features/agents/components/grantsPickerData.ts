import { useQueries, type UseQueryResult } from "@tanstack/react-query";

import { BROWSE_FILTER, fetchChannels } from "../../conversations/api/useChannels";
import type { ConversationSummaryPage } from "../../conversations/types";
import { isDirectSpace } from "../../relay/state/useRelayStore";
import { useMyServers, type Server } from "../../workspaces/api/useMyServers";
import type { AgentGrants } from "../runtime/grants";

export type Grant = AgentGrants[string];

export const NO_GRANT: Grant = { all: false, channelIds: [] };

/** More channels than this in all, and the picker offers a filter. */
export const FILTER_FROM = 10;
/** A workspace with more channels than this is folded. */
export const FOLD_FROM = 20;
/** Channel names that sound like engineering work. */
export const SUGGESTED = /engineering|dev|code|incident/i;

/** What every offer of a read grant says about where what the agent reads goes. */
export const GRANT_PROVIDER_NOTE =
  "What it reads goes to the model provider it uses. Once it has the content, RIM can't see or limit where it goes next.";

/** The channels a person can tick: those a grant could cover. */
export function tickable(page: ConversationSummaryPage | undefined) {
  return (page?.items ?? []).filter((channel) => !channel.encryptedAt);
}

/** What saving keeps: no grant in a workspace not shown, or for a channel not shown. */
function grantsToSave(
  draft: AgentGrants,
  workspaces: Server[],
  lists: UseQueryResult<ConversationSummaryPage>[],
): AgentGrants {
  const grants: AgentGrants = {};
  workspaces.forEach((workspace, index) => {
    const grant = draft[workspace.id] ?? NO_GRANT;
    const page = lists[index]?.data;
    const shown = new Set(tickable(page).map((channel) => channel.id));
    const channelIds = grant.all
      ? []
      : grant.channelIds.filter((id) => page === undefined || shown.has(id));
    if (grant.all || channelIds.length > 0) grants[workspace.id] = { all: grant.all, channelIds };
  });
  return grants;
}

/** The workspaces a grant can cover, and each one's channel list. */
export function useGrantSources() {
  const servers = useMyServers();
  const workspaces = (servers.data ?? []).filter((server) => !isDirectSpace(server.id));
  const lists = useQueries({
    queries: workspaces.map((workspace) => ({
      queryKey: ["agents", "channels", workspace.id],
      staleTime: 30_000,
      queryFn: () => fetchChannels(workspace.id, BROWSE_FILTER),
    })),
  });
  return { servers, workspaces, lists };
}

/**
 * @returns `ready`, whether the workspaces have loaded, and `toGrants`, which turns a draft of the
 * picker into the grants to store: nothing for a workspace or channel that was not shown.
 */
export function useGrantsToSave(): {
  ready: boolean;
  toGrants: (draft: AgentGrants) => AgentGrants;
} {
  const { servers, workspaces, lists } = useGrantSources();
  return {
    ready: servers.isSuccess,
    toGrants: (draft) => grantsToSave(draft, workspaces, lists),
  };
}
