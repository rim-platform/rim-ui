import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

vi.mock("../../agent/agentAvailability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agent/agentAvailability")>()),
  agentAvailable: () => true,
}));
vi.mock("../../agents/acp/agentModels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/agentModels")>()),
  probeAgentModels: () => new Promise(() => {}),
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeChannel, makeProject, serveProjects } from "../__fixtures__/projects";
import { useProjectMenuStore } from "../state/useProjectMenuStore";
import {
  PROJECT_CHANNELS_LIMIT,
  PROJECT_WORKSPACES_LIMIT,
  useProjectsStore,
} from "../state/useProjectsStore";
import { NAME_CONTROL_CHARACTER, TOO_MANY_CHANNELS, TOO_MANY_WORKSPACES } from "./ProjectForm";
import { ProjectPage } from "./ProjectPage";

const project = () => useProjectsStore.getState().projects[0];
const save = () => screen.getByRole("button", { name: "Save changes" });

function show() {
  renderWithProviders(<ProjectPage id="a" page="settings" />);
  return userEvent.setup();
}

describe("ProjectSettings", () => {
  beforeEach(() => {
    requestMock.mockReset();
    serveProjects(requestMock, { channels: { w1: [makeChannel("w1", "c1", "docs")] } });
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useProjectsStore.setState({
      projects: [
        makeProject(
          "a",
          "Relay",
          { w1: { all: false, channelIds: ["c1"] } },
          { profileId: "removed-program" },
        ),
      ],
      lastOpenedId: "a",
    });
    useShellStore.getState().reset();
    useShellStore.getState().setMainSurface({ kind: "project", id: "a", page: "settings" });
    useProjectMenuStore.setState({ open: false });
  });

  it("saves once something changed, and says so until the next change", async () => {
    const user = show();
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(screen.getByRole("combobox", { name: "Agent (optional)" })).toHaveDisplayValue("None");
    expect(save()).toBeDisabled();

    await user.type(name, " two");
    expect(save()).toBeEnabled();
    await user.click(save());
    expect(project().about.name).toBe("Relay two");
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    expect(save()).toBeDisabled();

    await user.type(name, "!");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(save()).toBeEnabled();
  });

  it("changes the model, keeping the saved one selected", async () => {
    useAgentProgramsStore.setState({
      profiles: [
        {
          id: "claude",
          name: "Claude Code",
          program: "claude",
          resolvedProgram: "/usr/bin/claude",
          args: [],
          defaultFolder: null,
          presetId: null,
          agentId: "a1",
          token: "t",
          addedAt: "2026-12-01T00:00:00Z",
          knownModels: {
            configId: "model",
            current: "sonnet",
            seenAt: new Date().toISOString(),
            options: [
              { value: "sonnet", name: "Sonnet" },
              { value: "opus", name: "Opus" },
            ],
          },
        },
      ],
    });
    useProjectsStore.getState().change("a", {
      name: "Relay",
      places: { w1: { all: false, channelIds: ["c1"] } },
      folder: null,
      profileId: "claude",
      model: { configId: "model", value: "sonnet" },
      agentsRead: false,
    });
    const user = show();
    const model = screen.getByRole("combobox", { name: "Model" });
    expect(model).toHaveDisplayValue("Sonnet");
    await user.selectOptions(model, "Opus");
    await user.click(save());
    expect(project().local.model).toEqual({ configId: "model", value: "opus" });
    expect(save()).toBeDisabled();
  });

  it("changes the places", async () => {
    const user = show();
    await user.click(await screen.findByRole("checkbox", { name: "Beta" }));
    await user.click(save());
    expect(project().about.places).toEqual({
      w1: { all: false, channelIds: ["c1"] },
      w2: { all: true, channelIds: [] },
    });
  });

  it("refuses a name holding a control character", async () => {
    const user = show();
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.click(name);
    await user.paste("\tnext");
    await user.click(save());
    expect(screen.getByRole("alert")).toHaveTextContent(NAME_CONTROL_CHARACTER);
    expect(project().about.name).toBe("Relay");
  });

  it("refuses more workspaces than a project holds", async () => {
    const many = Object.fromEntries(
      Array.from({ length: PROJECT_WORKSPACES_LIMIT + 1 }, (_, i) => [
        `w${i + 10}`,
        { all: true, channelIds: [] },
      ]),
    );
    useProjectsStore.setState({ projects: [makeProject("a", "Relay", many)] });
    const user = show();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " two");
    await user.click(save());
    expect(screen.getByRole("alert")).toHaveTextContent(TOO_MANY_WORKSPACES);
    expect(project().about.name).toBe("Relay");
  });

  it("refuses more channels of one workspace than a project holds", async () => {
    const channelIds = Array.from({ length: PROJECT_CHANNELS_LIMIT + 1 }, (_, i) => `c${i}`);
    useProjectsStore.setState({
      projects: [makeProject("a", "Relay", { w1: { all: false, channelIds } })],
    });
    const user = show();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " two");
    await user.click(save());
    expect(screen.getByRole("alert")).toHaveTextContent(TOO_MANY_CHANNELS);
    expect(project().about.name).toBe("Relay");
  });

  it("goes back to the project", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Back to Relay" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "a" });
  });

  it("opens the menu that switches projects from the name", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Relay, switch project" }));
    expect(useProjectMenuStore.getState().open).toBe(true);
  });

  it("asks before deleting, then opens the list", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "Delete project…" }));
    expect(screen.getByRole("dialog", { name: "Delete Relay?" })).toHaveTextContent(
      "Its channels, folder and files stay as they are.",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(useProjectsStore.getState().projects).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Delete project…" }));
    await user.click(screen.getByRole("button", { name: "Delete project" }));
    expect(useProjectsStore.getState()).toMatchObject({ projects: [], lastOpenedId: null });
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "projects" });
  });
});
