import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import {
  makeChannel,
  makeMention,
  makeNote,
  makeProject,
  serveProjects,
} from "../__fixtures__/projects";
import { useNewProjectStore } from "../state/useNewProjectStore";
import { useProjectsStore } from "../state/useProjectsStore";
import { ProjectsPage } from "./ProjectsPage";

const CHANNELS = {
  w1: [makeChannel("w1", "c1", "docs"), makeChannel("w1", "c2", "dev")],
  w2: [makeChannel("w2", "c3", "website")],
};

describe("ProjectsPage", () => {
  beforeEach(() => {
    requestMock.mockReset();
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useUnreadStore.setState({ counts: {}, spaceOf: {} });
    useNewProjectStore.setState({ open: false });
    useShellStore.getState().reset();
    useProjectsStore.setState({
      projects: [
        makeProject("z", "Website", { w2: { all: true, channelIds: [] } }),
        makeProject("a", "Relay", {
          w1: { all: false, channelIds: ["c1"] },
          w2: { all: true, channelIds: [] },
        }),
        makeProject("q", "Quiet", { w1: { all: false, channelIds: ["c2"] } }),
      ],
      lastOpenedId: null,
    });
  });

  it("lists the projects by name with their places and what is new", async () => {
    serveProjects(requestMock, {
      channels: CHANNELS,
      counts: { w1: { c1: 4, group: 8 }, w2: { c3: 1 } },
      mentions: { w1: [makeMention("n1", "w1", "c1")] },
    });
    renderWithProviders(<ProjectsPage />);
    expect(await screen.findByText("#docs in Alpha, and all of Beta")).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Projects" })).getAllByRole("button");
    expect(await within(rows[1]).findByText("5 new messages")).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent("Quiet#dev in AlphaNothing new");
    expect(rows[1]).toHaveTextContent("Relay");
    expect(within(rows[1]).getByText("1 mention")).toHaveClass("text-rim-warm");
    expect(rows[2]).toHaveTextContent("WebsiteAll of Beta1 new message");
  });

  it("shows the newest note's headline under the places, and nothing without a note", async () => {
    serveProjects(requestMock, { channels: CHANNELS });
    const notes = [
      makeNote("n2", "2026-12-09T18:57:00.000Z", {
        done: "Fixed it",
        next: "Reproduce it\nwith two relays",
      }),
      makeNote("n1", "2026-12-01T10:00:00.000Z", { next: "Older" }),
    ];
    const [website, relay, quiet] = useProjectsStore.getState().projects;
    useProjectsStore.setState({
      projects: [
        {
          ...website,
          local: {
            ...website.local,
            notes: [makeNote("w", "2026-12-02T10:00:00.000Z", { open: "Hero image" })],
          },
        },
        { ...relay, local: { ...relay.local, notes } },
        quiet,
      ],
    });
    renderWithProviders(<ProjectsPage />);
    const rows = within(screen.getByRole("list", { name: "Projects" })).getAllByRole("button");
    expect(within(rows[1]).getByText("Reproduce it with two relays")).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent("Next: Reproduce it with two relays");
    expect(rows[1]).not.toHaveTextContent("Older");
    expect(rows[2]).toHaveTextContent("Open: Hero image");
    expect(rows[0]).not.toHaveTextContent(/Next:|Open:|Done:/u);
  });

  it("does not say nothing is new where a workspace did not load", async () => {
    serveProjects(requestMock, { channels: CHANNELS, counts: { w2: new Error("down") } });
    renderWithProviders(<ProjectsPage />);
    expect(await screen.findAllByText("Couldn't load everything")).toHaveLength(2);
    expect(screen.getAllByText("Nothing new")).toHaveLength(1);
  });

  it("opens a project", async () => {
    serveProjects(requestMock, { channels: CHANNELS });
    renderWithProviders(<ProjectsPage />);
    await userEvent.click(screen.getByRole("button", { name: /Website/u }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "z" });
  });

  it("says what a project is while there are none, and opens New project", async () => {
    serveProjects(requestMock);
    useProjectsStore.setState({ projects: [] });
    renderWithProviders(<ProjectsPage />);
    expect(screen.getByText("No projects yet.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "A project keeps the workspaces, channels and folder of one piece of work together.",
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    expect(useNewProjectStore.getState().open).toBe(true);
  });
});
