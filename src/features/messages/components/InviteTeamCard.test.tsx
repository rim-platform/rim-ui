import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const owner = vi.hoisted(() => ({ value: true }));
const invited = vi.hoisted(() => ({ value: false }));
vi.mock("../../workspaces/api/useMyServerRole", () => ({ useIsOwner: () => owner.value }));
vi.mock("../../home/useWorkspaceInvited", () => ({
  useWorkspaceInvited: () => invited.value,
}));

import { InviteTeamCard } from "./InviteTeamCard";
import { useInviteCardDismissStore } from "../state/useInviteCardDismissStore";
import { useConversationDialogStore } from "../../conversations/state/useConversationDialogStore";

describe("InviteTeamCard", () => {
  beforeEach(() => {
    owner.value = true;
    invited.value = false;
    useInviteCardDismissStore.setState({ dismissed: {} });
  });

  it("shows owners the card with Invite people", () => {
    render(<InviteTeamCard workspaceId="ws-1" />);
    expect(screen.getByText("Invite your team")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invite people" })).toBeInTheDocument();
  });

  it("shows nothing to someone who isn't an owner", () => {
    owner.value = false;
    render(<InviteTeamCard workspaceId="ws-1" />);
    expect(screen.queryByTestId("invite-team-card")).toBeNull();
  });

  it("shows nothing once someone is invited", () => {
    invited.value = true;
    render(<InviteTeamCard workspaceId="ws-1" />);
    expect(screen.queryByTestId("invite-team-card")).toBeNull();
  });

  it("moves focus to the composer when hidden", async () => {
    render(
      <>
        <textarea data-composer-input />
        <InviteTeamCard workspaceId="ws-1" />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Hide Invite your team" }));
    expect(document.querySelector("[data-composer-input]")).toHaveFocus();
  });

  it("opens the invite dialog for its workspace", async () => {
    const openInvite = vi.spyOn(useConversationDialogStore.getState(), "openInvite");
    render(<InviteTeamCard workspaceId="ws-1" />);
    await userEvent.click(screen.getByRole("button", { name: "Invite people" }));
    expect(openInvite).toHaveBeenCalledWith("ws-1");
  });

  it("hides for that workspace once hidden, and stays hidden", async () => {
    const { unmount } = render(<InviteTeamCard workspaceId="ws-1" />);
    await userEvent.click(screen.getByRole("button", { name: "Hide Invite your team" }));
    expect(screen.queryByTestId("invite-team-card")).toBeNull();
    unmount();

    render(<InviteTeamCard workspaceId="ws-1" />);
    expect(screen.queryByTestId("invite-team-card")).toBeNull();
  });

  it("still shows in another workspace", async () => {
    useInviteCardDismissStore.getState().dismiss("ws-1");
    render(<InviteTeamCard workspaceId="ws-2" />);
    expect(screen.getByTestId("invite-team-card")).toBeInTheDocument();
  });
});
