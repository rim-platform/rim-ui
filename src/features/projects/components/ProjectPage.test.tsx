import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const openExternalUrl = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/ui/contextMenu/menuActions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../shared/ui/contextMenu/menuActions")>()),
  openExternalUrl,
}));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { callsTo } from "../../conversations/__fixtures__/conversations";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import {
  makeChannel,
  makeMention,
  makeProject,
  serveProjects,
  type ServedWorkspaces,
} from "../__fixtures__/projects";
import { AgentSession } from "../../agents/acp/agentSession";
import { useRunningAgentSessionsStore } from "../../agents/state/useAgentSessionsStore";
import { claudeOwnSentence } from "../state/projectAgents";
import { useProjectMenuStore } from "../state/useProjectMenuStore";
import {
  PROJECT_LINK_URL_LENGTH,
  PROJECT_LINKS_LIMIT,
  useProjectsStore,
} from "../state/useProjectsStore";
import { TITLE_CONTROL_CHARACTER, WEB_ADDRESS_NEEDED, WEB_ADDRESS_TOO_LONG } from "./ProjectLinks";
import { ProjectPage } from "./ProjectPage";

const SERVED: ServedWorkspaces = {
  channels: {
    w1: [
      makeChannel("w1", "c1", "docs"),
      makeChannel("w1", "c2", "dev"),
      makeChannel("w1", "c4", "open", { isMember: false }),
    ],
    w2: [makeChannel("w2", "c3", "website")],
  },
  counts: { w1: { c1: 14, c2: 6, group: 8 }, w2: { c3: 5 } },
  mentions: { w1: [makeMention("n1", "w1", "c1"), makeMention("n2", "w1", "c2")] },
};

const PLACES = {
  w1: { all: false, channelIds: ["c1", "c4"] },
  w2: { all: true, channelIds: [] },
};

function show(served = SERVED, project = makeProject("a", "Relay", PLACES)) {
  serveProjects(requestMock, served);
  useProjectsStore.setState({ projects: [project], lastOpenedId: null });
  renderWithProviders(<ProjectPage id="a" />);
  return userEvent.setup();
}

const region = (name: string) => screen.getByRole("region", { name });
const links = () => useProjectsStore.getState().projects[0].about.links;

describe("ProjectPage", () => {
  beforeEach(() => {
    requestMock.mockReset();
    openExternalUrl.mockReset();
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useUnreadStore.setState({ counts: {}, spaceOf: {} });
    useWorkspaceStore.setState({ workspaceId: "w1" });
    useShellStore.getState().reset();
    useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
    useProjectMenuStore.setState({ open: false });
  });

  it("opens the menu that switches projects from the name, and again closes it", async () => {
    const user = show();
    const name = screen.getByRole("button", { name: /Relay/ });
    expect(name).toHaveAttribute("aria-haspopup", "listbox");
    await user.click(name);
    const state = useProjectMenuStore.getState();
    expect(state.open && state.anchor === name).toBe(true);
    expect(name).toHaveAttribute("aria-expanded", "true");
    await user.click(name);
    expect(useProjectMenuStore.getState().open).toBe(false);
  });

  it("warns in one line while a session of it turned off Claude Code's own connections", async () => {
    const running = (ownRimConnectionsOff: string[] | null) => {
      const session = new AgentSession();
      vi.spyOn(session, "status", "get").mockReturnValue("ready");
      vi.spyOn(session, "getSnapshot").mockReturnValue({
        ...session.getSnapshot(),
        status: "ready",
        ownRimConnectionsOff,
      });
      return session;
    };
    useRunningAgentSessionsStore.setState({
      sessions: { s1: running(["rim-local"]), s2: running(["rim"]), s3: running(["elsewhere"]) },
      projectIds: { s1: "a", s2: "a", s3: "b" },
    });
    show();
    expect(screen.getByText(/^Claude Code also has its own connection to RIM/u)).toHaveTextContent(
      claudeOwnSentence(["rim-local", "rim"]),
    );
    useRunningAgentSessionsStore.setState({ sessions: {}, projectIds: {} });
  });

  it("does not warn without such a session", () => {
    show();
    expect(screen.queryByText(/Claude Code also has/u)).toBeNull();
  });

  it("names the project and its places, and remembers it was opened", async () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: /Relay/ })).toBeInTheDocument();
    expect(
      await screen.findByText("#docs and #open in Alpha, and all of Beta"),
    ).toBeInTheDocument();
    expect(useProjectsStore.getState().lastOpenedId).toBe("a");
  });

  it("shows the mentions and the unread messages of its places only", async () => {
    show();
    const news = region("New in its channels");
    expect(await within(news).findByRole("button", { name: /text of n1/u })).toBeInTheDocument();
    const rows = within(await within(news).findByRole("list", { name: "New messages" }));
    await waitFor(() => expect(rows.getAllByRole("button")).toHaveLength(2));
    const [channel, workspace] = rows.getAllByRole("button");
    expect(channel).toHaveTextContent("14#docsAlpha");
    expect(workspace).toHaveTextContent("5Betain 1 channel");
    expect(within(news).queryByText(/text of n2/u)).not.toBeInTheDocument();
  });

  it("marks nothing read by showing", async () => {
    show();
    await screen.findByRole("button", { name: /text of n1/u });
    await screen.findByRole("list", { name: "New messages" });
    const mutations = requestMock.mock.calls.filter(([doc]) => String(doc).includes("mutation "));
    expect(mutations).toEqual([]);
    expect(useUnreadStore.getState().counts).toMatchObject({ c1: 14, c3: 5 });
  });

  it("opens a mention as Home does, marking that one read", async () => {
    const user = show();
    await user.click(await screen.findByRole("button", { name: /text of n1/u }));
    expect(callsTo(requestMock, "mutation MarkNotificationsRead")).toHaveLength(1);
    expect(useShellStore.getState()).toMatchObject({
      mainSurface: { kind: "conversation" },
      selectedConversationId: "c1",
    });
  });

  it("opens the channel or the workspace of a row", async () => {
    const user = show();
    await user.click(await screen.findByRole("button", { name: /14\s*#docs/u }));
    expect(useShellStore.getState()).toMatchObject({
      mainSurface: { kind: "conversation" },
      selectedConversationId: "c1",
    });
    await user.click(await screen.findByRole("button", { name: /5\s*Beta/u }));
    expect(useWorkspaceStore.getState().workspaceId).toBe("w2");
  });

  it("says when nothing is new", async () => {
    show({ channels: SERVED.channels });
    expect(await screen.findByText("Nothing new.")).toBeInTheDocument();
  });

  it("says which workspace did not load, and tries again", async () => {
    const user = show({ ...SERVED, mentions: {}, counts: { w2: new Error("down") } });
    expect(await screen.findByText("Couldn't load Beta.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing new.")).not.toBeInTheDocument();
    serveProjects(requestMock, SERVED);
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: /5\s*Beta/u })).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load Beta.")).not.toBeInTheDocument();
  });

  it("lists each place, opening it, and says which it can't show any more", async () => {
    const user = show(
      SERVED,
      makeProject("a", "Relay", {
        w1: { all: false, channelIds: ["c4", "gone"] },
        w2: { all: true, channelIds: [] },
      }),
    );
    const places = within(region("Channels"));
    expect(await places.findByText("A channel you can't see any more")).toBeInTheDocument();
    expect(places.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "#openAlpha",
      "Betawhole workspace",
    ]);
    await user.click(places.getByRole("button", { name: /#open/u }));
    expect(useShellStore.getState().selectedConversationId).toBe("c4");
  });

  it("shows the folder when it has one", () => {
    show(SERVED, makeProject("a", "Relay", PLACES, { folder: "/code/relay" }));
    expect(within(region("Folder and links")).getByText("/code/relay")).toHaveClass("font-mono");
  });

  it("adds a web link, opens it outside the app and removes it", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Add a link" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Docs");
    await user.type(screen.getByRole("textbox", { name: "URL" }), "javascript:alert(1)");
    await user.click(screen.getByRole("button", { name: "Add link" }));
    expect(screen.getByRole("alert")).toHaveTextContent(WEB_ADDRESS_NEEDED);
    expect(links()).toEqual([]);

    await user.clear(screen.getByRole("textbox", { name: "URL" }));
    await user.type(screen.getByRole("textbox", { name: "URL" }), "https://example.org/docs");
    await user.click(screen.getByRole("button", { name: "Add link" }));
    expect(links()).toEqual([
      { id: expect.any(String), title: "Docs", url: "https://example.org/docs" },
    ]);
    await user.click(screen.getByRole("link", { name: "Docs" }));
    expect(openExternalUrl).toHaveBeenCalledWith("https://example.org/docs");

    await user.click(screen.getByRole("button", { name: "Remove Docs" }));
    expect(links()).toEqual([]);
  });

  it("refuses a title holding a control character", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Add a link" }));
    await user.click(screen.getByRole("textbox", { name: "Title" }));
    await user.paste("Board\there");
    await user.type(screen.getByRole("textbox", { name: "URL" }), "https://example.org/");
    await user.click(screen.getByRole("button", { name: "Add link" }));
    expect(screen.getByRole("alert")).toHaveTextContent(TITLE_CONTROL_CHARACTER);
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute("aria-invalid", "true");
    expect(links()).toEqual([]);
  });

  it("refuses an address longer than a link keeps", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Add a link" }));
    const long = `https://example.org/${"a".repeat(PROJECT_LINK_URL_LENGTH)}`;
    const url = screen.getByRole("textbox", { name: "URL" });
    await user.click(url);
    await user.paste(long);
    await user.click(screen.getByRole("button", { name: "Add link" }));
    expect(screen.getByRole("alert")).toHaveTextContent(WEB_ADDRESS_TOO_LONG);
    expect(links()).toEqual([]);
  });

  it("takes no more links than a project keeps", () => {
    const project = makeProject("a", "Relay", PLACES);
    project.about.links = Array.from({ length: PROJECT_LINKS_LIMIT }, (_, i) => ({
      id: `l${i}`,
      title: `Link ${i}`,
      url: "https://example.org/",
    }));
    show(SERVED, project);
    expect(screen.getByText("A project keeps at most 20 links.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a link" })).not.toBeInTheDocument();
  });

  it("goes to the list and to the settings", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Project settings" }));
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "project",
      id: "a",
      page: "settings",
    });
    await user.click(screen.getByRole("button", { name: "All projects" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "projects" });
  });

  it("shows the list when there is no such project", () => {
    serveProjects(requestMock, SERVED);
    useProjectsStore.setState({ projects: [makeProject("b", "Other", PLACES)] });
    renderWithProviders(<ProjectPage id="a" page="settings" />);
    expect(screen.getByRole("heading", { level: 1, name: "Projects" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Other/u })).toBeInTheDocument();
  });
});
