import { useMemo } from "react";

import type { BotInfo, ServerMemberRoleGql } from "../../../core/graphql/generated/schema-types";
import {
  handleDomain,
  personName,
  viewHandle,
  type HandleView,
} from "../../../shared/utils/handles";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";
import { useContactStore } from "../../relay/contacts/useContactStore";
import { useCurrentUser } from "../api/useCurrentUser";
import { useServerMembers, type ServerMember } from "../api/useServerMembers";
import { useKnownHandles } from "../state/useKnownHandles";
import { useIsRemoteSpace, useViewerId } from "../state/viewerId";

type MemberInfo = {
  displayName: string;
  isFormerMember?: boolean;
  username?: string;
  /** `@<username>:<domain>` once a server answered it for this person. */
  handle?: string | null;
  /** How the handle reads to the viewer, and what Copy puts on the clipboard. */
  handleView: HandleView | null;
  role?: ServerMemberRoleGql;
  timeoutUntil?: string | null;
  isCurrentUser: boolean;
  avatarUrl?: string | null;
  statusText?: string | null;
  bio?: string | null;
  joinedAt?: string;
  /** Whether the person is a bot. */
  isBot?: boolean;
  /** What the person who added a bot says about it. */
  bot?: BotInfo | null;
};

export type CurrentUser = NonNullable<ReturnType<typeof useCurrentUser>["data"]>;

/** What a member lookup is built from. */
export interface MemberLookupSources {
  me: CurrentUser | undefined;
  /** The viewer's user id in the space, `undefined` while it is not known. */
  viewerId: string | undefined;
  members: ServerMember[] | undefined;
  aliases: Readonly<Record<string, string>>;
  handles: Readonly<Record<string, string>>;
  inDirectSpace: boolean;
}

/**
 * People of a space by user id, named as the viewer sees them; see `useMemberLookup`. In the
 * direct space nobody has a role.
 */
export function buildMemberLookup({
  me,
  viewerId,
  members,
  aliases,
  handles,
  inDirectSpace,
}: MemberLookupSources) {
  const map = new Map<string, MemberInfo>();
  /** The viewer's own handle domain: handles with it are shown as `@username`. */
  const ownDomain = handleDomain(me?.handle);

  if (me && viewerId) {
    map.set(viewerId, {
      displayName: me.displayName || me.username,
      username: me.username,
      handle: me.handle ?? handles[viewerId] ?? null,
      handleView: null,
      isCurrentUser: true,
      avatarUrl: me.avatarUrl,
      statusText: me.statusText,
      bio: me.bio,
    });
  }

  if (members) {
    for (const member of members) {
      if (!map.has(member.userId)) {
        map.set(member.userId, {
          displayName: personName(
            { ...member, handle: handles[member.userId] },
            member.userId,
            ownDomain,
          ),
          username: member.username,
          handle: handles[member.userId] ?? null,
          handleView: null,
          role: inDirectSpace ? undefined : member.memberRole,
          timeoutUntil: member.timeoutUntil ?? null,
          isCurrentUser: false,
          avatarUrl: member.avatarUrl,
          statusText: member.statusText,
          bio: member.bio,
          joinedAt: member.joinedAt,
          isBot: member.isBot,
          bot: member.bot,
        });
      } else {
        const existing = map.get(member.userId)!;
        existing.role = inDirectSpace ? undefined : member.memberRole;
        existing.timeoutUntil = member.timeoutUntil ?? null;
        existing.joinedAt = member.joinedAt;
        existing.isBot = member.isBot;
        existing.bot = member.bot;
        if (member.avatarUrl) {
          existing.avatarUrl = member.avatarUrl;
        }
        if (member.statusText) {
          existing.statusText = member.statusText;
        }
        if (member.bio) {
          existing.bio = member.bio;
        }
        if (member.displayName) {
          existing.displayName = member.displayName;
        }
        if (member.username) {
          existing.username = member.username;
        }
      }
    }
  }

  for (const member of members ?? []) {
    const alias = member.principalId ? aliases[member.principalId] : undefined;
    const info = map.get(member.userId);
    if (alias && info && !info.isCurrentUser) info.displayName = alias;
  }

  for (const info of map.values()) {
    info.handleView = viewHandle(info.username, info.handle, ownDomain);
  }

  function resolve(userId: string): MemberInfo {
    const handle = handles[userId] ?? null;
    return (
      map.get(userId) ?? {
        displayName: "",
        isFormerMember: !inDirectSpace && members !== undefined,
        handle,
        handleView: viewHandle(null, handle, ownDomain),
        isCurrentUser: false,
      }
    );
  }

  return { resolve, map, ownDomain };
}

export function useMemberLookup(serverId?: string) {
  const inDirectSpace = useIsDirectSpace(serverId);
  const { data: me } = useCurrentUser();
  const ownId = useViewerId(serverId);
  const viewerId = useIsRemoteSpace(serverId) ? ownId : me?.id;
  const { data: members } = useServerMembers(serverId ?? undefined);
  // A name the person gave a contact wins over the name the member published.
  const aliases = useContactStore((s) => s.aliases);
  const handles = useKnownHandles((s) => s.byUser);

  return useMemo(
    () => buildMemberLookup({ me, viewerId, members, aliases, handles, inDirectSpace }),
    [me, viewerId, members, aliases, handles, inDirectSpace],
  );
}
