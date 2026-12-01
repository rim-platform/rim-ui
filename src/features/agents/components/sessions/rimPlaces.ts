/** The RIM workspace and channel a tool call's input names by id, as the person knows them. */

import type { JsonValue } from "../../acp/acpConnection";
import { idOf } from "../../runtime/agentReads";
import type { GrantChannel } from "../../runtime/grants";

/** A workspace or channel of RIM's, by the name the person sees. */
export type RimPlace =
  { kind: "workspace"; name: string } | { kind: "channel"; name: string; workspaceName?: string };

/** The ids a tool call's input gives for a workspace and a channel, `null` where it gives none. */
export interface RimPlaceIds {
  workspaceId: string | null;
  channelId: string | null;
}

/** What naming the places needs from the app: the same lookups the send approval uses. */
export interface RimPlaceLookup {
  /** The workspaces RIM lists, without direct spaces. */
  workspaces: () => Promise<{ id: string; name: string }[]>;
  isDirectSpace: (workspaceId: string) => boolean;
  /** The conversation by id; `null` when it cannot be found or seen. */
  lookup: (workspaceId: string, channelId: string) => Promise<GrantChannel | null>;
  /** The channel's title, falling back on its id. */
  channelName: (workspaceId: string, channelId: string) => Promise<string>;
}

/**
 * The workspace and channel ids in a tool call's input: the `workspaceId` and `channelId` fields
 * RIM's own tools take, of a top-level object only, when shaped like ids RIM issues.
 *
 * @param rawInput - The input as the agent sent it.
 * @returns The ids, `null` for each one missing or not shaped like an id.
 */
export function rimPlaceIds(rawInput: JsonValue | undefined): RimPlaceIds {
  if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) {
    return { workspaceId: null, channelId: null };
  }
  const own = (key: string) =>
    Object.prototype.hasOwnProperty.call(rawInput, key) ? idOf(rawInput[key]) : null;
  return { workspaceId: own("workspaceId"), channelId: own("channelId") };
}

/**
 * Names the workspace and channel the ids point at. A workspace is named when RIM lists it; a
 * channel when the person can see it and it is a channel that is not encrypted, so direct
 * messages, groups, encrypted conversations and anything in a direct space are left out. Lookups
 * that fail count as not found. It never throws.
 *
 * @param ids - The ids, as {@link rimPlaceIds} found them.
 * @param deps - The lookups to name them with.
 * @returns The workspace, then the channel, each only when it resolved.
 */
export async function resolveRimPlaces(
  { workspaceId, channelId }: RimPlaceIds,
  deps: RimPlaceLookup,
): Promise<RimPlace[]> {
  try {
    if (workspaceId === null) return [];
    if (deps.isDirectSpace(workspaceId)) return [];
    const [listed, channel] = await Promise.all([
      deps.workspaces().catch(() => []),
      channelId === null ? null : deps.lookup(workspaceId, channelId).catch(() => null),
    ]);
    const workspaceName = listed.find((workspace) => workspace.id === workspaceId)?.name;
    const places: RimPlace[] = workspaceName ? [{ kind: "workspace", name: workspaceName }] : [];
    if (channelId === null || channel === null || !channel.isChannel || channel.encrypted) {
      return places;
    }
    const name = await deps.channelName(workspaceId, channelId).catch(() => channelId);
    if (name.trim() === "" || name === channelId) return places;
    places.push(
      workspaceName ? { kind: "channel", name, workspaceName } : { kind: "channel", name },
    );
    return places;
  } catch {
    return [];
  }
}

/**
 * Names the RIM workspace and channel a tool call's input gives by id.
 *
 * @param rawInput - The input as the agent sent it.
 * @param deps - The lookups to name them with.
 * @returns The places that resolved; none for input that names none.
 */
export function rimPlaces(
  rawInput: JsonValue | undefined,
  deps: RimPlaceLookup,
): Promise<RimPlace[]> {
  return resolveRimPlaces(rimPlaceIds(rawInput), deps);
}

/**
 * The line a card shows for the places: "In RIM: #backend in Demo Team", "In RIM: Demo Team" or
 * "In RIM: #backend". Names are given as they are; the caller shows invisible characters.
 *
 * @returns The line, or `null` when no place resolved.
 */
export function rimPlacesLine(places: readonly RimPlace[]): string | null {
  const workspace = places.find((place) => place.kind === "workspace");
  const channel = places.find((place) => place.kind === "channel");
  if (channel) {
    const where = channel.workspaceName ?? workspace?.name;
    return where ? `In RIM: #${channel.name} in ${where}` : `In RIM: #${channel.name}`;
  }
  return workspace ? `In RIM: ${workspace.name}` : null;
}
