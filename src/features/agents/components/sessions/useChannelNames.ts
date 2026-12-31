import { useEffect, useState } from "react";

import { shownChannelName } from "../../runtime/channelNames";

/** A channel by its ids. */
export interface ChannelRef {
  workspaceId: string;
  channelId: string;
}

/**
 * The names of channels, looked up through the person's own data.
 *
 * @returns Each channel's name without the "#", in the order given: `null` while it is looked up
 *   and when it can't be told.
 */
export function useChannelNames(channels: readonly ChannelRef[]): (string | null)[] {
  const key = JSON.stringify(channels.map((ref) => [ref.workspaceId, ref.channelId]));
  const [resolved, setResolved] = useState<{ key: string; names: (string | null)[] } | null>(null);

  useEffect(() => {
    let live = true;
    const refs = JSON.parse(key) as [string, string][];
    void Promise.all(refs.map(([workspace, channel]) => shownChannelName(workspace, channel))).then(
      (names) => {
        if (live) setResolved({ key, names });
      },
    );
    return () => {
      live = false;
    };
  }, [key]);

  return resolved?.key === key ? resolved.names : channels.map(() => null);
}
