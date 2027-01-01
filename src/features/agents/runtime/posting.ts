/**
 * Where an agent may post without the person confirming each message, and the limit on how often.
 * Pure. Anything missing, malformed or in doubt means asking the person.
 */

import { grantMayCover, hasGrantIn, type AgentGrants } from "./grants";

/** Where an agent posts without asking the person. */
export type AgentPosting =
  /** Nowhere: the person confirms every message. */
  | { kind: "ask" }
  /** In these channels, by workspace. */
  | { kind: "chosen"; channels: Record<string, string[]> }
  /** In every channel it can read. */
  | { kind: "all" };

/** The person confirms every message. */
export const ASK: AgentPosting = Object.freeze({ kind: "ask" });

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `channels` as a posting: workspaces without a channel are left out, and none left means asking. */
function chosen(channels: [string, string[]][]): AgentPosting {
  const kept = channels.filter(([, ids]) => ids.length > 0);
  return kept.length === 0 ? ASK : { kind: "chosen", channels: Object.fromEntries(kept) };
}

/** The channels `posting` lists in the workspace. */
function channelsIn(posting: AgentPosting, workspaceId: string): string[] {
  if (posting.kind !== "chosen") return [];
  return Object.prototype.hasOwnProperty.call(posting.channels, workspaceId)
    ? posting.channels[workspaceId]
    : [];
}

/** The channels `posting` lists, each with its workspace. Nothing unless channels were chosen. */
export function chosenChannels(
  posting: AgentPosting,
): { workspaceId: string; channelId: string }[] {
  if (posting.kind !== "chosen") return [];
  return Object.entries(posting.channels).flatMap(([workspaceId, channelIds]) =>
    channelIds.map((channelId) => ({ workspaceId, channelId })),
  );
}

/**
 * Reads a stored setting.
 *
 * @param value - What the storage held.
 * @returns The setting without repeated channels, or {@link ASK} when any part of it is malformed
 *   or no channel is left.
 */
export function readPosting(value: unknown): AgentPosting {
  if (!isObject(value)) return ASK;
  if (value.kind === "all") return { kind: "all" };
  if (value.kind !== "chosen" || !isObject(value.channels)) return ASK;
  const channels: [string, string[]][] = [];
  for (const [workspaceId, ids] of Object.entries(value.channels)) {
    if (workspaceId === "" || !Array.isArray(ids)) return ASK;
    if (!ids.every((id): id is string => typeof id === "string" && id !== "")) return ASK;
    channels.push([workspaceId, [...new Set(ids)]]);
  }
  return chosen(channels);
}

/** Whether the agent posts in the channel without asking, as far as the setting goes. */
export function postingCovers(
  posting: AgentPosting,
  workspaceId: string,
  channelId: string,
): boolean {
  if (posting.kind === "all") return true;
  return channelsIn(posting, workspaceId).includes(channelId);
}

/**
 * The setting without the channels the agent can't read. "All" stays while it can read anything.
 *
 * @returns {@link ASK} when nothing is left, and `posting` itself when nothing changed.
 */
export function postingWithin(posting: AgentPosting, grants: AgentGrants): AgentPosting {
  if (posting.kind === "ask") return posting;
  if (posting.kind === "all") {
    return Object.keys(grants).some((id) => hasGrantIn(grants, id)) ? posting : ASK;
  }
  let dropped = false;
  const kept = Object.entries(posting.channels).map(([workspaceId, ids]): [string, string[]] => {
    const covered = ids.filter((id) => grantMayCover(grants, workspaceId, id));
    if (covered.length !== ids.length || ids.length === 0) dropped = true;
    return [workspaceId, covered];
  });
  if (kept.length === 0) return ASK;
  return dropped ? chosen(kept) : posting;
}

/**
 * The setting after the person had RIM ask again in one channel.
 *
 * @returns {@link ASK} for "all", which names no channels to take one from, and when it was the
 *   last one.
 */
export function withoutChannel(
  posting: AgentPosting,
  workspaceId: string,
  channelId: string,
): AgentPosting {
  if (posting.kind !== "chosen") return ASK;
  if (!postingCovers(posting, workspaceId, channelId)) return posting;
  return chosen(
    Object.entries(posting.channels).map(([id, ids]): [string, string[]] => [
      id,
      id === workspaceId ? ids.filter((candidate) => candidate !== channelId) : ids,
    ]),
  );
}

/**
 * Whether `after` lets the agent post somewhere without asking where `before` did not.
 */
export function postingAllowsMore(before: AgentPosting, after: AgentPosting): boolean {
  if (after.kind === "ask" || before.kind === "all") return false;
  if (after.kind === "all") return true;
  return chosenChannels(after).some(
    ({ workspaceId, channelId }) => !postingCovers(before, workspaceId, channelId),
  );
}

/** Whether two settings cover the same, in whatever order they list it. */
export function samePosting(a: AgentPosting, b: AgentPosting): boolean {
  return a.kind === b.kind && !postingAllowsMore(a, b) && !postingAllowsMore(b, a);
}

/** The words that notify everyone in a channel when written after an `@`, in any case. */
export const NOTIFYING_WORDS: readonly string[] = ["channel", "here"];

const NOTIFYING_MENTION = new RegExp(`@(?:${NOTIFYING_WORDS.join("|")})`, "i");

/**
 * Whether a message could notify everyone in the channel. Matches `@channel` and `@here` anywhere
 * in the text, inside other words too, so nothing the server counts as one is missed.
 */
export function notifiesEveryone(text: string): boolean {
  return NOTIFYING_MENTION.test(text);
}

/** The most messages an agent posts without asking within {@link POST_WINDOW_MS}. */
export const POST_LIMIT = 10;

/** How far back posts without asking count, in milliseconds. */
export const POST_WINDOW_MS = 600_000;

/** Counts each agent's posts without asking. In memory. */
export interface PostLimit {
  /**
   * Reserves one post for the agent.
   *
   * @returns `false` when the agent has used the limit within the window.
   */
  take: (agentId: string) => boolean;
  /** Returns the agent's latest reservation, for a post that was not sent. */
  giveBack: (agentId: string) => void;
}

/**
 * Makes a limit over a rolling window.
 *
 * @param now - The current time in milliseconds.
 * @param max - The most posts within the window.
 * @param windowMs - The window's length in milliseconds.
 */
export function createPostLimit(
  now: () => number,
  max: number = POST_LIMIT,
  windowMs: number = POST_WINDOW_MS,
): PostLimit {
  const taken = new Map<string, number[]>();
  return {
    take: (agentId) => {
      const at = now();
      const recent = (taken.get(agentId) ?? []).filter((time) => at - time < windowMs);
      const free = recent.length < max;
      taken.set(agentId, free ? [...recent, at] : recent);
      return free;
    },
    giveBack: (agentId) => {
      taken.set(agentId, (taken.get(agentId) ?? []).slice(0, -1));
    },
  };
}
