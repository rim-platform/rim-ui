import { useEffect, useState } from "react";

import { isDirectSpace } from "../../../relay/state/useRelayStore";
import type { JsonValue } from "../../acp/acpConnection";
import { channelName } from "../../runtime/appAgentChanges";
import { lookup, workspaces } from "../../runtime/appAgentReads";
import { askChipLabel, isGenericChip, type RimReference } from "../../runtime/askContext";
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

/**
 * The "About:" chip of a prompt in the transcript. A generic chip of a replayed prompt is named
 * as the live one reads, "About: #backend" or "About: a message in #backend", once its channel
 * resolves through the person's own data; until then, or when it does not resolve, it stays
 * generic. Any other chip is shown as it is. Names are plain text with invisible characters
 * shown by name.
 *
 * @param about - The chip the prompt has.
 * @param reference - The channel or message the replayed context points at, when known.
 */
export function AboutChip({ about, reference }: { about: string; reference?: RimReference }) {
  const target = isGenericChip(about) ? (reference ?? null) : null;
  const workspaceId = target?.workspaceId ?? null;
  const conversationId = target?.conversationId ?? null;
  const key = JSON.stringify([workspaceId, conversationId]);
  const [resolved, setResolved] = useState<{ key: string; name: string | null } | null>(null);

  useEffect(() => {
    if (workspaceId === null || conversationId === null) return;
    let live = true;
    void resolveRimPlaces({ workspaceId, channelId: conversationId }, APP_LOOKUP).then((places) => {
      const channel = places.find((place) => place.kind === "channel");
      if (live) setResolved({ key, name: channel?.name ?? null });
    });
    return () => {
      live = false;
    };
  }, [key, workspaceId, conversationId]);

  const name = target !== null && resolved?.key === key ? resolved.name : null;
  const chip =
    target !== null && name !== null
      ? askChipLabel({ messageId: target.messageId, channelName: name })
      : about;
  return <p className="text-xs text-rim-text-muted">{showInvisibleCharacters(chip)}</p>;
}
