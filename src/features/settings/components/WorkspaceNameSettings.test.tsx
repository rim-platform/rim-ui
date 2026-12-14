import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ServerMemberRoleGql } from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { fakeServerInfo } from "../../../test/serverInfo";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { WORKSPACE_RENAME } from "../../updater/api/serverCapabilities";
import { WorkspaceNameSettings } from "./WorkspaceNameSettings";

const gql = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../../core/graphql/client", () => ({ graphqlClient: gql }));

function renderSettings(role: ServerMemberRoleGql, capabilities: string[] = [WORKSPACE_RENAME]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(queryKeys.server("ws-1"), { id: "ws-1", name: "Acme", viewerRole: role });
  qc.setQueryData(queryKeys.serverInfo, fakeServerInfo({}, { capabilities }));
  render(
    <QueryClientProvider client={qc}>
      <WorkspaceNameSettings serverId="ws-1" />
    </QueryClientProvider>,
  );
}

describe("WorkspaceNameSettings", () => {
  beforeEach(() => {
    gql.request.mockReset();
    gql.request.mockReturnValue(new Promise(() => {}));
  });
  afterEach(() => useRelayStore.getState().reset());

  it("shows the owner the name in a field whose Save waits for a change", async () => {
    renderSettings(ServerMemberRoleGql.OWNER);
    const user = userEvent.setup();
    expect(screen.getByRole("heading", { name: "Name" })).toBeInTheDocument();
    const field = screen.getByRole("textbox", { name: "Workspace name" });
    expect(field).toHaveValue("Acme");
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await user.clear(field);
    await user.type(field, "   ");
    expect(save).toBeDisabled();
    await user.clear(field);
    await user.type(field, "Acme ");
    expect(save).toBeDisabled();
    await user.type(field, "Labs");
    expect(save).toBeEnabled();
  });

  it("saves with Enter and says Saving… then Saved", async () => {
    let answer: (value: unknown) => void = () => {};
    gql.request.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderSettings(ServerMemberRoleGql.OWNER);
    const user = userEvent.setup();
    const field = screen.getByRole("textbox", { name: "Workspace name" });

    await user.clear(field);
    await user.type(field, "  Acme Labs {Enter}");

    expect(gql.request).toHaveBeenCalledWith(expect.anything(), {
      serverId: "ws-1",
      name: "Acme Labs",
    });
    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();

    answer({ renameWorkspace: { id: "ws-1", name: "Acme Labs" } });
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(field).toHaveValue("Acme Labs");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    await user.type(field, "!");
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("puts the current name back on Escape", async () => {
    renderSettings(ServerMemberRoleGql.OWNER);
    const user = userEvent.setup();
    const field = screen.getByRole("textbox", { name: "Workspace name" });

    await user.type(field, " Labs");
    expect(field).toHaveValue("Acme Labs");
    await user.keyboard("{Escape}");

    expect(field).toHaveValue("Acme");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(gql.request).not.toHaveBeenCalled();
  });

  it("owns Escape while the name is edited, so Settings stays open", async () => {
    renderSettings(ServerMemberRoleGql.OWNER);
    const user = userEvent.setup();
    const field = screen.getByRole("textbox", { name: "Workspace name" });
    expect(field).not.toHaveAttribute("data-owns-escape");
    await user.type(field, "!");
    expect(field).toHaveAttribute("data-owns-escape");
  });

  it("keeps text typed while the rename is saving", async () => {
    let answer: (value: unknown) => void = () => {};
    gql.request.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderSettings(ServerMemberRoleGql.OWNER);
    const user = userEvent.setup();
    const field = screen.getByRole("textbox", { name: "Workspace name" });

    await user.type(field, " Labs{Enter}");
    await screen.findByRole("button", { name: "Saving…" });
    await user.type(field, " Two");
    answer({ renameWorkspace: { id: "ws-1", name: "Acme Labs" } });

    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
    expect(field).toHaveValue("Acme Labs Two");
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("shows why a save failed under the field and keeps the edit", async () => {
    gql.request.mockRejectedValue(new Error("Name taken"));
    renderSettings(ServerMemberRoleGql.OWNER);
    const user = userEvent.setup();
    const field = screen.getByRole("textbox", { name: "Workspace name" });

    await user.type(field, " Labs");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(field).toHaveValue("Acme Labs");
    expect(screen.queryByText("Saved")).toBeNull();
    await user.type(field, "!");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("is not shown to a moderator", () => {
    renderSettings(ServerMemberRoleGql.MODERATOR);
    expect(screen.queryByRole("heading", { name: "Name" })).not.toBeInTheDocument();
  });

  it("is not shown on a server without the capability", () => {
    renderSettings(ServerMemberRoleGql.OWNER, []);
    expect(screen.queryByRole("heading", { name: "Name" })).not.toBeInTheDocument();
  });

  it("is not shown in the direct space", () => {
    useRelayStore.setState({
      info: { serverId: "rims1_here", roles: ["host"], directSpaceId: "ws-1" },
    });
    renderSettings(ServerMemberRoleGql.OWNER);
    expect(screen.queryByRole("heading", { name: "Name" })).not.toBeInTheDocument();
  });
});
