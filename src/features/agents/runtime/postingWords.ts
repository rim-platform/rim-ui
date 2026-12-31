/** Where an agent posts without asking, in words. */

import { showInvisibleCharacters } from "./invisibleCharacters";
import type { AgentPosting } from "./posting";

/** The most channels named before the rest are counted. */
export const NAMED_CHANNELS = 3;

/**
 * A channel as a sentence names it.
 *
 * @param name - Its name without the "#", or `null` when it isn't known.
 * @returns "#dev", or "a channel".
 */
export function channelInWords(name: string | null): string {
  return name === null ? "a channel" : `#${showInvisibleCharacters(name)}`;
}

/**
 * Several channels as one phrase, such as "#dev and #ops" or "#a, #b, #c and 2 more". A channel
 * whose name isn't known is counted.
 *
 * @param names - Each channel's name without the "#", or `null`.
 * @param most - The most channels named.
 */
export function channelsInWords(
  names: readonly (string | null)[],
  most: number = NAMED_CHANNELS,
): string {
  const named = names
    .filter((name) => name !== null)
    .slice(0, most)
    .map(channelInWords);
  const rest = names.length - named.length;
  if (named.length === 0) return `${rest} ${rest === 1 ? "channel" : "channels"}`;
  const parts = rest === 0 ? named : [...named, `${rest} more`];
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * The button that has RIM ask again before the agent posts in a channel. A setting for every
 * channel is turned off whole, so it names none.
 *
 * @param name - The channel's name without the "#", or `null` when it isn't known.
 */
export function askAgainInWords(posting: AgentPosting, name: string | null): string {
  if (posting.kind === "all") return "Ask me again";
  return `Ask me again in ${name === null ? "this channel" : channelInWords(name)}`;
}

/**
 * What a setting other than asking says about the agent, such as "Posts without asking in #dev".
 *
 * @param names - The chosen channels' names, in the setting's order.
 * @returns The sentence without a full stop, or `null` for a setting that asks everywhere.
 */
export function postingInWords(
  posting: AgentPosting,
  names: readonly (string | null)[],
): string | null {
  if (posting.kind === "ask") return null;
  if (posting.kind === "all") return "Posts without asking in every channel it can read";
  return `Posts without asking in ${channelsInWords(names)}`;
}

/** Why an agent that can read nothing can't be let post anywhere yet. */
export const READS_NOTHING = "Let it read a channel first. It can only post where it can read.";
