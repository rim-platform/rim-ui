import { grantMayCover, hasGrantIn } from "../../agents/runtime/grants";
import type { ProjectPlaces } from "./useProjectsStore";

/** Whether `places` cover the conversation: it is listed, or its whole workspace is. */
export function placeCovers(
  places: ProjectPlaces,
  workspaceId: string,
  conversationId: string,
): boolean {
  return grantMayCover(places, workspaceId, conversationId);
}

/** The workspaces `places` cover whole or in part. */
export function workspaceIdsOf(places: ProjectPlaces): string[] {
  return Object.keys(places).filter((workspaceId) => hasGrantIn(places, workspaceId));
}

/** Whether `places` cover nothing. */
export function isEmptyPlaces(places: ProjectPlaces): boolean {
  return workspaceIdsOf(places).length === 0;
}

/** Whether two sets of places cover the same, in whatever order they list it. */
export function samePlaces(a: ProjectPlaces, b: ProjectPlaces): boolean {
  const ids = workspaceIdsOf(a);
  if (ids.length !== workspaceIdsOf(b).length) return false;
  return ids.every((id) => {
    if (!hasGrantIn(b, id) || a[id].all !== b[id].all) return false;
    if (a[id].all) return true;
    const other = new Set(b[id].channelIds);
    return (
      a[id].channelIds.length === other.size &&
      a[id].channelIds.every((channelId) => other.has(channelId))
    );
  });
}

/** `count` of `noun`, such as "1 channel" or "3 channels". */
export function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** `parts` as one phrase, with commas between them and `last` before the last one. */
function joinedParts(parts: string[], last: string): string {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")}${last}${parts[parts.length - 1]}`;
}

/** The most places named one by one. */
const NAMED_PLACES = 3;

/**
 * What `places` cover in words, such as "#docs in RIM Development, and all of Halden Studio".
 * With more than three places, or a channel without a known title, channels are counted.
 *
 * @param labelOf - The name to show for a workspace.
 * @param titleOf - The title to show for a channel, or `null` when it is not known.
 */
export function placesInWords(
  places: ProjectPlaces,
  labelOf: (workspaceId: string) => string,
  titleOf: (workspaceId: string, channelId: string) => string | null,
): string {
  const ids = workspaceIdsOf(places);
  const whole = ids.filter((id) => places[id].all);
  const picked = ids.filter((id) => !places[id].all);
  const channels = picked.reduce((total, id) => total + places[id].channelIds.length, 0);
  const parts: string[] = [];
  if (whole.length + channels > NAMED_PLACES) {
    if (picked.length > 0) {
      const where = picked.length === 1 ? labelOf(picked[0]) : `${picked.length} workspaces`;
      parts.push(`${counted(channels, "channel")} in ${where}`);
    }
    if (whole.length > 0) {
      parts.push(`all of ${whole.length === 1 ? labelOf(whole[0]) : `${whole.length} workspaces`}`);
    }
  } else {
    for (const id of picked) {
      const titles = places[id].channelIds.map((channelId) => titleOf(id, channelId));
      const named = titles.every((title) => title !== null)
        ? joinedParts(
            titles.map((title) => `#${title}`),
            " and ",
          )
        : counted(titles.length, "channel");
      parts.push(`${named} in ${labelOf(id)}`);
    }
    for (const id of whole) parts.push(`all of ${labelOf(id)}`);
  }
  const words = joinedParts(parts, ", and ");
  return picked.length === 0 && whole.length > 0 ? `A${words.slice(1)}` : words;
}

/** `names` as one phrase, such as "A, B and C". */
function joinedNames(names: string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The sentence for the whole workspaces a project holds, or `null` when it holds none.
 *
 * @param labelOf - The name to show for a workspace.
 */
export function wholeWorkspacesSentence(
  places: ProjectPlaces,
  labelOf: (workspaceId: string) => string,
): string | null {
  const whole = workspaceIdsOf(places).filter((id) => places[id].all);
  if (whole.length === 0) return null;
  return `In ${joinedNames(whole.map(labelOf))}, that includes private channels you're in and channels you join later.`;
}
