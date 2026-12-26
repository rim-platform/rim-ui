import "fake-indexeddb/auto";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { lockVault } from "../../../core/accountVault/accountVault";
import { flushSealedStorage, readSealedItem } from "../../../core/accountVault/sealedStorage";
import {
  ConversationTypeEnum,
  ServerMemberRoleGql,
} from "../../../core/graphql/generated/schema-types";
import { TEST_VAULT_ACCOUNT, unlockTestVault } from "../../../test/accountVault";
import { createTestQueryClient } from "../../../test/utils";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { makeConversation } from "../../conversations/__fixtures__/conversations";
import { useConversation } from "../../conversations/api/useConversation";
import { fetchMessageSearchPage } from "../../messages/api/useSearchMessages";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";
import { useServerMembers, type ServerMember } from "../api/useServerMembers";
import { WorkspaceWelcome } from "./WorkspaceWelcome";

vi.mock("../../conversations/api/useConversation", () => ({ useConversation: vi.fn() }));
vi.mock("../../conversations/api/useChannelPosting", () => ({
  usePostingRights: () => ({ thread: true }),
}));
vi.mock("../../relay/state/useRelayStore", () => ({ useIsDirectSpace: vi.fn(() => false) }));
vi.mock("../../messages/api/useSearchMessages", () => ({ fetchMessageSearchPage: vi.fn() }));
vi.mock("../api/useServerMembers", () => ({ useServerMembers: vi.fn() }));
vi.mock("../hooks/useWorkspaceName", () => ({ useWorkspaceName: () => "RIM Community" }));

function showConversation(conversation: ReturnType<typeof makeConversation>) {
  vi.mocked(useConversation).mockReturnValue({ data: conversation } as ReturnType<
    typeof useConversation
  >);
}

function showMembers(...members: Partial<ServerMember>[]) {
  vi.mocked(useServerMembers).mockReturnValue({ data: members } as ReturnType<
    typeof useServerMembers
  >);
}

/** Answers every search of the workspace with `count` messages. */
function foundMessages(count: number) {
  vi.mocked(fetchMessageSearchPage).mockResolvedValue({
    items: Array.from({ length: count }, () => ({})),
  } as Awaited<ReturnType<typeof fetchMessageSearchPage>>);
}

/** Renders inside a query cache of its own, as after a reload. */
function renderWelcome(element: ReactNode) {
  const queryClient = createTestQueryClient();
  return render(element, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

const card = () => screen.queryByRole("region", { name: "Workspace welcome" });
const findCard = () => screen.findByRole("region", { name: "Workspace welcome" });

beforeEach(() => {
  useAuthStore.getState().setSession({ userId: "me" });
  showMembers({ userId: "me", memberRole: ServerMemberRoleGql.MEMBER });
  foundMessages(0);
});

afterEach(async () => {
  cleanup();
  useAuthStore.getState().clearSession();
  await flushSealedStorage();
  lockVault();
  vi.clearAllMocks();
});

describe("WorkspaceWelcome", () => {
  it("dismisses the welcome and keeps it dismissed after reloading the account", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    const user = userEvent.setup();
    const first = renderWelcome(
      <WorkspaceWelcome workspaceId="dismiss-workspace" conversationId="c1" />,
    );

    expect(await screen.findByRole("heading", { name: "Welcome to RIM Community" })).toBeVisible();
    expect(screen.getByText(/Choose Plugins in the top bar/)).toHaveTextContent(
      "Reply to a message to join the conversation.",
    );
    await user.click(screen.getByRole("button", { name: "Dismiss welcome" }));
    expect(card()).toBeNull();

    first.unmount();
    await flushSealedStorage();
    await unlockTestVault();
    renderWelcome(<WorkspaceWelcome workspaceId="dismiss-workspace" conversationId="c1" />);
    expect(card()).toBeNull();
  });

  it("shows on the first channel only, scoped to the workspace and account", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    const { rerender } = renderWelcome(
      <WorkspaceWelcome workspaceId="visit-workspace" conversationId="c1" />,
    );
    expect(await findCard()).toBeVisible();

    rerender(<WorkspaceWelcome workspaceId="visit-workspace" conversationId="c2" />);
    expect(card()).toBeNull();
    rerender(<WorkspaceWelcome workspaceId="visit-workspace" conversationId="c1" />);
    expect(card()).toBeNull();

    rerender(<WorkspaceWelcome workspaceId="second-workspace" conversationId="c3" />);
    expect(await findCard()).toBeVisible();

    await flushSealedStorage();
    await act(() => unlockTestVault({ ...TEST_VAULT_ACCOUNT, principalId: "another-account" }));
    rerender(<WorkspaceWelcome workspaceId="visit-workspace" conversationId="c1" />);
    expect(await findCard()).toBeVisible();
  });

  it("keeps the first welcome for a joined, active workspace channel", async () => {
    await unlockTestVault();
    const element = <WorkspaceWelcome workspaceId="eligible-workspace" conversationId="c1" />;
    showConversation(makeConversation({ conversationType: ConversationTypeEnum.DIRECT }));
    const { rerender } = renderWelcome(element);
    expect(card()).toBeNull();

    for (const conversation of [
      makeConversation({ conversationType: ConversationTypeEnum.GROUP }),
      makeConversation({ isMember: false }),
      makeConversation({ isArchived: true }),
    ]) {
      showConversation(conversation);
      rerender(<WorkspaceWelcome {...element.props} />);
      expect(card()).toBeNull();
    }

    showConversation(makeConversation());
    vi.mocked(useIsDirectSpace).mockReturnValueOnce(true);
    rerender(<WorkspaceWelcome {...element.props} />);
    expect(card()).toBeNull();

    rerender(<WorkspaceWelcome {...element.props} />);
    expect(await findCard()).toBeVisible();
  });

  it("does not greet the workspace's owner", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    showMembers({ userId: "me", memberRole: ServerMemberRoleGql.OWNER });
    renderWelcome(<WorkspaceWelcome workspaceId="owned-workspace" conversationId="c1" />);

    await act(async () => {});
    expect(card()).toBeNull();
    expect(fetchMessageSearchPage).not.toHaveBeenCalled();
  });

  it("does not greet someone who has posted, and asks the server only once", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    foundMessages(1);
    const element = <WorkspaceWelcome workspaceId="posted-workspace" conversationId="c1" />;
    const first = renderWelcome(element);

    await waitFor(() =>
      expect(readSealedItem("rim.workspaceWelcomeSeen:posted-workspace")).toBe("1"),
    );
    expect(fetchMessageSearchPage).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();

    first.unmount();
    renderWelcome(element);
    await act(async () => {});
    expect(card()).toBeNull();
    expect(fetchMessageSearchPage).toHaveBeenCalledTimes(1);
  });

  it("looks for posts under the id a workspace on another server knows the person by", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    showMembers(
      { userId: "someone", principalId: "rimp1_other", memberRole: ServerMemberRoleGql.OWNER },
      {
        userId: "me-at-host",
        principalId: TEST_VAULT_ACCOUNT.principalId,
        memberRole: ServerMemberRoleGql.MEMBER,
      },
    );
    renderWelcome(<WorkspaceWelcome workspaceId="remote-workspace" conversationId="c1" />);

    expect(await findCard()).toBeVisible();
    expect(fetchMessageSearchPage).toHaveBeenCalledWith(
      "remote-workspace",
      "from:me-at-host",
      1,
      expect.anything(),
    );
  });

  it("waits for an answer it could not get, and greets on a later visit", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    vi.mocked(fetchMessageSearchPage).mockRejectedValue(new Error("offline"));
    const element = <WorkspaceWelcome workspaceId="offline-workspace" conversationId="c1" />;
    const first = renderWelcome(element);
    await waitFor(() => expect(fetchMessageSearchPage).toHaveBeenCalled());
    await act(async () => {});
    expect(card()).toBeNull();

    first.unmount();
    foundMessages(0);
    renderWelcome(element);
    expect(await findCard()).toBeVisible();
  });
});
