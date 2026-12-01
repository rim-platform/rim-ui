import { useEffect, useState } from "react";

import { isDirectSpace } from "../../../relay/state/useRelayStore";
import type { JsonValue } from "../../acp/acpConnection";
import { channelName } from "../../runtime/appAgentChanges";
import { lookup, workspaces } from "../../runtime/appAgentReads";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import {
  resolveRimPlaces,
  rimPlaceIds,
  rimPlacesLine,
  type RimPlace,
  type RimPlaceLookup,
} from "./rimPlaces";

/** The app's lookups for naming places, the same the send approval uses. */
const APP_LOOKUP: RimPlaceLookup = { workspaces, isDirectSpace, lookup, channelName };

/**
 * One muted line naming the RIM workspace and channel a tool call's input gives by id, such as
 * "In RIM: #backend in Demo Team", shown only for ids that resolve through the person's own data.
 * Names are plain text with invisible characters shown by name.
 *
 * @param rawInput - The tool call's input as the agent sent it.
 */
export function RimPlacesLine({ rawInput }: { rawInput: JsonValue | undefined }) {
  const { workspaceId, channelId } = rimPlaceIds(rawInput);
  const key = `${workspaceId ?? ""} ${channelId ?? ""}`;
  const [resolved, setResolved] = useState<{ key: string; places: RimPlace[] } | null>(null);

  useEffect(() => {
    if (workspaceId === null) return;
    let live = true;
    void resolveRimPlaces({ workspaceId, channelId }, APP_LOOKUP).then((places) => {
      if (live) setResolved({ key, places });
    });
    return () => {
      live = false;
    };
  }, [key, workspaceId, channelId]);

  const line = resolved?.key === key ? rimPlacesLine(resolved.places) : null;
  if (line === null) return null;
  return <p className="break-words text-xs text-rim-text-muted">{showInvisibleCharacters(line)}</p>;
}
