import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { ServerMemberRoleGql } from "../../../core/graphql/generated/schema-types";

vi.mock("../api/useCurrentUser", () => ({
  useCurrentUser: vi.fn(),
}));

vi.mock("../api/useServerMembers", () => ({
  useServerMembers: vi.fn(),
}));

import { useMemberLookup } from "./useMemberLookup";
import { useCurrentUser } from "../api/useCurrentUser";
import { useServerMembers } from "../api/useServerMembers";
import { ownRemoteMember, REMOTE_USER_ID, startWithRemoteSpaces } from "../../../test/remoteSpace";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useKnownHandles } from "../state/useKnownHandles";

describe("useMemberLookup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useRelayStore.getState().reset();
  });

  it("returns a resolve function", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    vi.mocked(useServerMembers).mockReturnValue({ data: undefined } as ReturnType<
      typeof useServerMembers
    >);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    expect(typeof result.current.resolve).toBe("function");
  });

  it("resolve returns fallback for unknown userId", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    vi.mocked(useServerMembers).mockReturnValue({ data: undefined } as ReturnType<
      typeof useServerMembers
    >);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    const info = result.current.resolve("unknown-user-id-xxx");
    expect(info.displayName).toBe("");
    expect(info.isCurrentUser).toBe(false);
  });

  it("marks a missing workspace member as former but keeps direct-message peers unmarked", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    vi.mocked(useServerMembers).mockReturnValue({ data: [] } as unknown as ReturnType<
      typeof useServerMembers
    >);
    useRelayStore.setState({ info: { serverId: "relay", roles: [], directSpaceId: "direct" } });
    const { result, rerender } = renderHook(({ id }) => useMemberLookup(id), {
      initialProps: { id: "ws-1" },
    });
    expect(result.current.resolve("departed").isFormerMember).toBe(true);
    rerender({ id: "direct" });
    expect(result.current.resolve("peer").isFormerMember).toBe(false);
  });

  it("resolve returns current user info with isCurrentUser true", () => {
    vi.mocked(useCurrentUser).mockReturnValue({
      data: {
        id: "me-id",
        username: "me",
        displayName: "Me User",
        avatarUrl: "https://avatar.com/me.jpg",
        statusText: "Busy",
        bio: "Hello",
      },
    } as ReturnType<typeof useCurrentUser>);
    vi.mocked(useServerMembers).mockReturnValue({ data: undefined } as ReturnType<
      typeof useServerMembers
    >);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    const info = result.current.resolve("me-id");
    expect(info.displayName).toBe("Me User");
    expect(info.username).toBe("me");
    expect(info.isCurrentUser).toBe(true);
    expect(info.avatarUrl).toBe("https://avatar.com/me.jpg");
    expect(info.statusText).toBe("Busy");
  });

  it("resolve returns server member info", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    vi.mocked(useServerMembers).mockReturnValue({
      data: [
        {
          userId: "user-1",
          username: "alice",
          memberRole: ServerMemberRoleGql.MODERATOR,
          joinedAt: "2025-01-01T00:00:00Z",
          avatarUrl: null,
          statusText: null,
          bio: null,
          displayName: "Alice",
        },
      ],
    } as ReturnType<typeof useServerMembers>);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    const info = result.current.resolve("user-1");
    expect(info.displayName).toBe("Alice");
    expect(info.username).toBe("alice");
    expect(info.role).toBe(ServerMemberRoleGql.MODERATOR);
    expect(info.isCurrentUser).toBe(false);
  });

  it("knows the viewer in a space on another server by the id that server gave them", () => {
    startWithRemoteSpaces({ away: "workspace" });
    vi.mocked(useCurrentUser).mockReturnValue({
      data: { id: "me", username: "me", displayName: "Me User" },
    } as ReturnType<typeof useCurrentUser>);
    vi.mocked(useServerMembers).mockReturnValue({ data: undefined } as ReturnType<
      typeof useServerMembers
    >);
    const { result, rerender } = renderHook(() => useMemberLookup("away"));
    expect(result.current.map.size).toBe(0);

    vi.mocked(useServerMembers).mockReturnValue({
      data: [ownRemoteMember],
    } as unknown as ReturnType<typeof useServerMembers>);
    rerender();
    expect(result.current.resolve(REMOTE_USER_ID).isCurrentUser).toBe(true);
    expect(result.current.map.has("me")).toBe(false);
    useAuthStore.setState({ session: null });
  });

  it("gives nobody a workspace role in the direct space", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    vi.mocked(useServerMembers).mockReturnValue({
      data: [
        {
          userId: "u-bob",
          username: "bob",
          memberRole: ServerMemberRoleGql.GUEST,
          joinedAt: "2025-01-01T00:00:00Z",
          avatarUrl: null,
          statusText: null,
          bio: null,
          displayName: "Bob",
        },
      ],
    } as ReturnType<typeof useServerMembers>);
    useRelayStore.setState({ info: { serverId: "relay", roles: [], directSpaceId: "direct" } });

    const { result: direct } = renderHook(() => useMemberLookup("direct"));
    expect(direct.current.resolve("u-bob").role).toBeUndefined();
    const { result: workspace } = renderHook(() => useMemberLookup("ws-1"));
    expect(workspace.current.resolve("u-bob").role).toBe(ServerMemberRoleGql.GUEST);
  });

  it("prefers current user entry but enriches with member data", () => {
    vi.mocked(useCurrentUser).mockReturnValue({
      data: {
        id: "me-id",
        username: "me",
        displayName: "Me",
        avatarUrl: null,
        statusText: null,
        bio: null,
      },
    } as ReturnType<typeof useCurrentUser>);
    vi.mocked(useServerMembers).mockReturnValue({
      data: [
        {
          userId: "me-id",
          username: "me",
          memberRole: ServerMemberRoleGql.OWNER,
          joinedAt: "2024-01-01T00:00:00Z",
          avatarUrl: "https://avatar.com/new.jpg",
          statusText: "Updated status",
          bio: "Updated bio",
          displayName: "New Display",
        },
      ],
    } as ReturnType<typeof useServerMembers>);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    const info = result.current.resolve("me-id");
    expect(info.isCurrentUser).toBe(true);
    expect(info.role).toBe(ServerMemberRoleGql.OWNER);
    expect(info.avatarUrl).toBe("https://avatar.com/new.jpg");
    expect(info.statusText).toBe("Updated status");
    expect(info.displayName).toBe("New Display");
  });

  it("uses username as displayName fallback", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    vi.mocked(useServerMembers).mockReturnValue({
      data: [
        {
          userId: "user-1",
          username: "bob",
          memberRole: ServerMemberRoleGql.MEMBER,
          joinedAt: "2025-01-01T00:00:00Z",
          avatarUrl: null,
          statusText: null,
          bio: null,
          displayName: null,
        },
      ],
    } as ReturnType<typeof useServerMembers>);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    const info = result.current.resolve("user-1");
    expect(info.displayName).toBe("bob");
  });

  it("exposes a map of all members", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    vi.mocked(useServerMembers).mockReturnValue({
      data: [
        {
          userId: "user-1",
          username: "alice",
          memberRole: ServerMemberRoleGql.MODERATOR,
          joinedAt: "2025-01-01T00:00:00Z",
          avatarUrl: null,
          statusText: null,
          bio: null,
          displayName: "Alice",
        },
        {
          userId: "user-2",
          username: "bob",
          memberRole: ServerMemberRoleGql.MEMBER,
          joinedAt: "2025-01-01T00:00:00Z",
          avatarUrl: null,
          statusText: null,
          bio: null,
          displayName: "Bob",
        },
      ],
    } as ReturnType<typeof useServerMembers>);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    expect(result.current.map.size).toBe(2);
    expect(result.current.map.has("user-1")).toBe(true);
    expect(result.current.map.has("user-2")).toBe(true);
  });

  it("reads handles against the viewer's own domain and never names anyone by an r_ name", () => {
    useKnownHandles.setState({
      byUser: { "u-bob": "@bob:home.example", "u-ada": "@ada:elsewhere.example" },
    });
    vi.mocked(useCurrentUser).mockReturnValue({
      data: {
        id: "me-id",
        username: "kuba",
        displayName: "Kuba",
        avatarUrl: null,
        statusText: null,
        bio: null,
        principalId: null,
        handle: "@kuba:home.example",
      },
    } as ReturnType<typeof useCurrentUser>);
    const member = (userId: string, username: string, displayName: string | null) => ({
      userId,
      username,
      displayName,
      memberRole: ServerMemberRoleGql.MEMBER,
      joinedAt: "2026-01-01T00:00:00Z",
      avatarUrl: null,
      statusText: null,
      bio: null,
    });
    vi.mocked(useServerMembers).mockReturnValue({
      data: [
        member("u-bob", "bob", null),
        member("u-ada", "r_aaaaaa", null),
        member("u-zed", "r_zzzzzz", null),
      ],
    } as ReturnType<typeof useServerMembers>);

    try {
      const { result } = renderHook(() => useMemberLookup("ws-1"));
      expect(result.current.ownDomain).toBe("home.example");
      expect(result.current.resolve("me-id").handleView).toEqual({
        shown: "@kuba",
        copied: "@kuba:home.example",
      });
      expect(result.current.resolve("u-bob").handleView?.shown).toBe("@bob");
      expect(result.current.resolve("u-ada").displayName).toBe("ada:elsewhere.example");
      expect(result.current.resolve("u-ada").handleView?.shown).toBe("@ada:elsewhere.example");
      expect(result.current.resolve("u-zed").displayName).toBe("Unknown user");
      expect(result.current.resolve("u-zed").handleView).toBeNull();
    } finally {
      useKnownHandles.setState({ byUser: {} });
    }
  });

  it("carries a bot's mark and disclosure, and none for a person", () => {
    vi.mocked(useCurrentUser).mockReturnValue({ data: undefined } as ReturnType<
      typeof useCurrentUser
    >);
    const base = {
      memberRole: ServerMemberRoleGql.GUEST,
      joinedAt: "2026-01-01T00:00:00Z",
      avatarUrl: null,
      statusText: null,
      bio: null,
      displayName: null,
    };
    const bot = { runBy: "us", readsGoTo: "our server", addedByName: "Ivana" };
    vi.mocked(useServerMembers).mockReturnValue({
      data: [
        { ...base, userId: "bot-1", username: "helper", isBot: true, bot },
        { ...base, userId: "u-bob", username: "bob", isBot: false, bot: null },
      ],
    } as ReturnType<typeof useServerMembers>);

    const { result } = renderHook(() => useMemberLookup("ws-1"));
    expect(result.current.resolve("bot-1").isBot).toBe(true);
    expect(result.current.resolve("bot-1").bot).toEqual(bot);
    expect(result.current.resolve("u-bob").isBot).toBe(false);
    expect(result.current.resolve("u-bob").bot).toBeNull();
  });
});
