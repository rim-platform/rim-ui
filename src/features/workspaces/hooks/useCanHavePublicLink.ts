import { useIsDirectSpace } from "../../relay/state/useRelayStore";

/**
 * Whether `serverId` can have a public link, and so join requests: every workspace but the
 * direct space.
 *
 * @param serverId The workspace, or null when none is open.
 */
export function useCanHavePublicLink(serverId: string | null | undefined): boolean {
  const inDirectSpace = useIsDirectSpace(serverId);
  return Boolean(serverId) && !inDirectSpace;
}
