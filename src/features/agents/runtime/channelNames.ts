/** The names of RIM's channels as the person knows them, for what the app says about agents. */

import { isDirectSpace } from "../../relay/state/useRelayStore";
import { resolveRimPlaces, type RimPlaceLookup } from "../components/sessions/rimPlaces";
import { channelName } from "./appAgentChanges";
import { lookup, workspaces } from "./appAgentReads";

/** The app's lookups for naming places, the same the send approval uses. */
export const APP_LOOKUP: RimPlaceLookup = {
  workspaces: () => workspaces(),
  isDirectSpace: (workspaceId) => isDirectSpace(workspaceId),
  lookup: (workspaceId, channelId) => lookup(workspaceId, channelId),
  channelName: (workspaceId, channelId) => channelName(workspaceId, channelId),
};

/**
 * The name of a channel the person can see, without its "#".
 *
 * @returns The name as it is, or `null` when it can't be told: the caller shows invisible
 *   characters.
 */
export async function shownChannelName(
  workspaceId: string,
  channelId: string,
): Promise<string | null> {
  const places = await resolveRimPlaces({ workspaceId, channelId }, APP_LOOKUP);
  return places.find((place) => place.kind === "channel")?.name ?? null;
}
