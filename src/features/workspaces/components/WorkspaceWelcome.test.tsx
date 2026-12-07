import "fake-indexeddb/auto";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { lockVault } from "../../../core/accountVault/accountVault";
import { flushSealedStorage } from "../../../core/accountVault/sealedStorage";
import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { TEST_VAULT_ACCOUNT, unlockTestVault } from "../../../test/accountVault";
import { makeConversation } from "../../conversations/__fixtures__/conversations";
import { useConversation } from "../../conversations/api/useConversation";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";
import { WorkspaceWelcome } from "./WorkspaceWelcome";

vi.mock("../../conversations/api/useConversation", () => ({ useConversation: vi.fn() }));
vi.mock("../../conversations/api/useChannelPosting", () => ({
  usePostingRights: () => ({ thread: true }),
}));
vi.mock("../../relay/state/useRelayStore", () => ({ useIsDirectSpace: vi.fn(() => false) }));
vi.mock("../hooks/useWorkspaceName", () => ({ useWorkspaceName: () => "RIM Community" }));

function showConversation(conversation: ReturnType<typeof makeConversation>) {
  vi.mocked(useConversation).mockReturnValue({ data: conversation } as ReturnType<
    typeof useConversation
  >);
}

afterEach(async () => {
  cleanup();
  await flushSealedStorage();
  lockVault();
  vi.clearAllMocks();
});

describe("WorkspaceWelcome", () => {
  it("dismisses the welcome and keeps it dismissed after reloading the account", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    const user = userEvent.setup();
    const first = render(<WorkspaceWelcome workspaceId="dismiss-workspace" conversationId="c1" />);

    expect(screen.getByRole("heading", { name: "Welcome to RIM Community" })).toBeVisible();
    expect(screen.getByText(/Open Plugins beside the conversation/)).toHaveTextContent(
      "Reply to a message to join the conversation.",
    );
    await user.click(screen.getByRole("button", { name: "Dismiss welcome" }));
    expect(screen.queryByRole("region", { name: "Workspace welcome" })).toBeNull();

    first.unmount();
    await flushSealedStorage();
    await unlockTestVault();
    render(<WorkspaceWelcome workspaceId="dismiss-workspace" conversationId="c1" />);
    expect(screen.queryByRole("region", { name: "Workspace welcome" })).toBeNull();
  });

  it("shows on the first channel only, scoped to the workspace and account", async () => {
    await unlockTestVault();
    showConversation(makeConversation());
    const { rerender } = render(
      <WorkspaceWelcome workspaceId="visit-workspace" conversationId="c1" />,
    );
    expect(screen.getByRole("region", { name: "Workspace welcome" })).toBeVisible();

    rerender(<WorkspaceWelcome workspaceId="visit-workspace" conversationId="c2" />);
    expect(screen.queryByRole("region", { name: "Workspace welcome" })).toBeNull();
    rerender(<WorkspaceWelcome workspaceId="visit-workspace" conversationId="c1" />);
    expect(screen.queryByRole("region", { name: "Workspace welcome" })).toBeNull();

    rerender(<WorkspaceWelcome workspaceId="second-workspace" conversationId="c3" />);
    expect(screen.getByRole("region", { name: "Workspace welcome" })).toBeVisible();

    await flushSealedStorage();
    await act(() => unlockTestVault({ ...TEST_VAULT_ACCOUNT, principalId: "another-account" }));
    rerender(<WorkspaceWelcome workspaceId="visit-workspace" conversationId="c1" />);
    expect(screen.getByRole("region", { name: "Workspace welcome" })).toBeVisible();
  });

  it("keeps the first welcome for a joined, active workspace channel", async () => {
    await unlockTestVault();
    const element = <WorkspaceWelcome workspaceId="eligible-workspace" conversationId="c1" />;
    showConversation(makeConversation({ conversationType: ConversationTypeEnum.DIRECT }));
    const { rerender } = render(element);
    expect(screen.queryByRole("region", { name: "Workspace welcome" })).toBeNull();

    for (const conversation of [
      makeConversation({ conversationType: ConversationTypeEnum.GROUP }),
      makeConversation({ isMember: false }),
      makeConversation({ isArchived: true }),
    ]) {
      showConversation(conversation);
      rerender(<WorkspaceWelcome {...element.props} />);
      expect(screen.queryByRole("region", { name: "Workspace welcome" })).toBeNull();
    }

    showConversation(makeConversation());
    vi.mocked(useIsDirectSpace).mockReturnValueOnce(true);
    rerender(<WorkspaceWelcome {...element.props} />);
    expect(screen.queryByRole("region", { name: "Workspace welcome" })).toBeNull();

    rerender(<WorkspaceWelcome {...element.props} />);
    expect(screen.getByRole("region", { name: "Workspace welcome" })).toBeVisible();
  });
});
