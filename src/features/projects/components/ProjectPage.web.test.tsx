import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const probeMock = vi.hoisted(() => vi.fn(() => new Promise(() => {})));
vi.mock("../../agents/acp/agentModels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/agentModels")>()),
  probeAgentModels: probeMock,
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeChannel, makeNote, makeProject, serveProjects } from "../__fixtures__/projects";
import { useNewProjectStore } from "../state/useNewProjectStore";
import { EMPTY_SYNC, useProjectsStore, type Project } from "../state/useProjectsStore";
import { NewProjectDialogHost } from "./NewProjectDialog";
import { ProjectPage } from "./ProjectPage";
import { AGENT_PARTS_DESKTOP_ONLY, notSyncedLine } from "./projectPageText";

const BRIEF = {
  askedAt: "2026-12-11T07:40:00.000Z",
  readyAt: "2026-12-11T07:47:00.000Z",
  sessionKey: "s1",
  agentName: "Claude Code",
  text: "Start with the relay.",
  given: [],
  channels: 1,
  cut: false,
  unreadable: 0,
};

/** A project with every part kept on the desktop set. */
function fullProject(): Project {
  return makeProject(
    "a",
    "Relay",
    { w1: { all: false, channelIds: ["c1"] } },
    {
      folder: "/code/relay",
      profileId: "p1",
      model: { configId: "model", value: "opus" },
      agentsRead: true,
      notes: [makeNote("n1", "2026-12-11T07:00:00.000Z", { next: "Ship the relay" })],
      brief: BRIEF,
      briefPrompt: "What changed?",
    },
  );
}

const project = () => useProjectsStore.getState().projects[0];

function show(page?: "settings") {
  renderWithProviders(<ProjectPage id="a" page={page} />);
  return userEvent.setup();
}

describe("projects on the web", () => {
  beforeEach(() => {
    requestMock.mockReset();
    serveProjects(requestMock, { channels: { w1: [makeChannel("w1", "c1", "docs")] } });
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useProjectsStore.setState({ projects: [fullProject()], lastOpenedId: null, sync: EMPTY_SYNC });
    useShellStore.getState().reset();
    useNewProjectStore.setState({ open: false });
    useAgentProgramsStore.setState({
      profiles: [
        {
          id: "p1",
          name: "Claude Code",
          program: "claude",
          resolvedProgram: "/usr/bin/claude",
          args: [],
          defaultFolder: null,
          presetId: null,
          agentId: "own-p1",
          token: "t",
          addedAt: "2026-12-01T00:00:00Z",
        },
      ],
    });
    probeMock.mockClear();
  });

  it("shows the name, places, news and links, and says where the agent parts are", async () => {
    show();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Relay");
    expect(await screen.findByRole("region", { name: "New in its channels" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Links" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add a link" })).toBeVisible();
    expect(screen.getByText(AGENT_PARTS_DESKTOP_ONLY)).toBeVisible();

    for (const name of ["Brief me", "New session"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("region", { name: "Sessions" })).not.toBeInTheDocument();
    expect(screen.queryByText("/code/relay")).not.toBeInTheDocument();
    expect(screen.queryByText(/Start with the relay/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ship the relay/u)).not.toBeInTheDocument();
  });

  it("says when the home server refused to keep the project", () => {
    useProjectsStore.setState({
      sync: { pending: {}, refused: { a: "A person keeps at most 100 projects" } },
    });
    show();
    expect(
      screen.getByText(notSyncedLine("A person keeps at most 100 projects")),
    ).toBeInTheDocument();
  });

  it("changes the name in settings and keeps what stays on the desktop", async () => {
    const user = show("settings");
    for (const name of ["Folder (optional)", "What Brief me asks"]) {
      expect(screen.queryByRole("textbox", { name })).not.toBeInTheDocument();
    }
    for (const name of ["Agent (optional)", "Model"]) {
      expect(screen.queryByRole("combobox", { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("region", { name: /agents/iu })).not.toBeInTheDocument();
    expect(probeMock).not.toHaveBeenCalled();
    const before = project().local;

    await user.type(screen.getByRole("textbox", { name: "Name" }), " two");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(project().about.name).toBe("Relay two");
    expect(project().local).toEqual(before);
  });

  it("deletes the project from settings", async () => {
    const user = show("settings");
    await user.click(screen.getByRole("button", { name: "Delete project…" }));
    expect(screen.getByRole("dialog", { name: "Delete Relay?" })).toHaveTextContent(
      /^Delete Relay\?Its channels stay as they are\./u,
    );
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/folder|identities/u);
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete project" }),
    );
    expect(useProjectsStore.getState().projects).toEqual([]);
    expect(useProjectsStore.getState().sync.pending.a.kind).toBe("delete");
  });

  it("makes a project with a name and places only", async () => {
    useProjectsStore.setState({ projects: [] });
    renderWithProviders(<NewProjectDialogHost />);
    act(() => useNewProjectStore.getState().show());
    const user = userEvent.setup();
    expect(screen.queryByRole("textbox", { name: "Folder (optional)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Agent (optional)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /read/iu })).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Site");
    await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
    await user.click(screen.getByRole("button", { name: "Create project" }));
    expect(project()).toMatchObject({
      about: { name: "Site", places: { w1: { all: true, channelIds: [] } } },
      local: { folder: null, profileId: null, model: null, agentsRead: false },
    });
  });
});
