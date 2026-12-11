import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { FOLDER_NEEDED } from "../../agents/components/sessions/sessionText";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeProject, serveProjects } from "../__fixtures__/projects";
import { useNewProjectStore } from "../state/useNewProjectStore";
import { PROJECTS_LIMIT, useProjectsStore } from "../state/useProjectsStore";
import { NewProjectDialogHost } from "./NewProjectDialog";
import { GRANT_PROVIDER_NOTE } from "../../agents/components/AgentGrantsDialog";
import { NAME_NEEDED, PLACE_NEEDED } from "./ProjectForm";
import { READ_CHECK_LABEL } from "./ProjectReadCheck";

const PROGRAM = {
  id: "p1",
  name: "Claude Code",
  program: "claude",
  resolvedProgram: "/usr/bin/claude",
  args: [],
  defaultFolder: null,
  presetId: null,
  agentId: "a1",
  token: "t",
  addedAt: "2026-12-01T00:00:00Z",
};

function show() {
  renderWithProviders(<NewProjectDialogHost />);
  act(() => useNewProjectStore.getState().show());
  return userEvent.setup();
}

const create = () => screen.getByRole("button", { name: "Create project" });
const projects = () => useProjectsStore.getState().projects;

describe("NewProjectDialog", () => {
  beforeEach(() => {
    requestMock.mockReset();
    serveProjects(requestMock);
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    useAgentProgramsStore.setState({ profiles: [PROGRAM] });
    useNewProjectStore.setState({ open: false });
    useShellStore.getState().reset();
  });

  it("needs a name and a place", async () => {
    const user = show();
    await user.click(create());
    expect(screen.getByText(NAME_NEEDED)).toBeInTheDocument();
    expect(screen.getByText(PLACE_NEEDED)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "  ");
    await user.click(create());
    expect(screen.getByText(NAME_NEEDED)).toBeInTheDocument();
    expect(projects()).toEqual([]);
  });

  it("needs a folder's full path, when there is a folder", async () => {
    const user = show();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
    await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
    await user.type(screen.getByRole("textbox", { name: "Folder (optional)" }), "code/relay");
    await user.click(create());
    expect(screen.getByText(FOLDER_NEEDED)).toBeInTheDocument();
    expect(projects()).toEqual([]);
  });

  it("creates the project and opens its page", async () => {
    const user = show();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " Relay ");
    await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
    await user.type(screen.getByRole("textbox", { name: "Folder (optional)" }), "/code/relay");
    const agent = screen.getByRole("combobox", { name: "Agent (optional)" });
    expect(agent).toHaveDisplayValue("None");
    await user.selectOptions(agent, "Claude Code");
    await user.click(create());

    const [project] = projects();
    expect(project).toMatchObject({
      about: { name: "Relay", places: { w1: { all: true, channelIds: [] } }, links: [] },
      local: { folder: "/code/relay", profileId: "p1", agentsRead: false },
    });
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: project.id });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  describe("model", () => {
    const models = (configId: string | null) => ({
      configId,
      seenAt: "2026-12-11T08:00:00Z",
      options: [
        { value: "sonnet", name: "Sonnet" },
        { value: "opus", name: "Opus" },
      ],
    });
    const OTHER = { ...PROGRAM, id: "p2", name: "Goose" };

    it("has no model to choose until a program is chosen", () => {
      show();
      expect(screen.queryByRole("combobox", { name: "Model" })).not.toBeInTheDocument();
    });

    it("says to start a session once when the program's models are not known", async () => {
      const user = show();
      await user.selectOptions(
        screen.getByRole("combobox", { name: "Agent (optional)" }),
        "Claude Code",
      );
      const model = screen.getByRole("combobox", { name: "Model" });
      expect(model).toHaveDisplayValue("As in your last session");
      expect(within(model).getAllByRole("option")).toHaveLength(1);
      expect(model).toHaveAccessibleDescription(
        "Start a session with Claude Code once to choose its model here.",
      );
    });

    it("saves the model chosen from the program's known models", async () => {
      useAgentProgramsStore.setState({
        profiles: [{ ...PROGRAM, knownModels: models("model") }],
      });
      const user = show();
      await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
      await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
      await user.selectOptions(
        screen.getByRole("combobox", { name: "Agent (optional)" }),
        "Claude Code",
      );
      const model = screen.getByRole("combobox", { name: "Model" });
      expect(within(model).getAllByRole("option")).toHaveLength(3);
      await user.selectOptions(model, "Opus");
      await user.click(create());
      expect(projects()[0].local.model).toEqual({ configId: "model", value: "opus" });
    });

    it("goes back to the last session's model when the program changes", async () => {
      useAgentProgramsStore.setState({
        profiles: [{ ...PROGRAM, knownModels: models(null) }, OTHER],
      });
      const user = show();
      const agent = screen.getByRole("combobox", { name: "Agent (optional)" });
      await user.selectOptions(agent, "Claude Code");
      await user.selectOptions(screen.getByRole("combobox", { name: "Model" }), "Sonnet");
      await user.selectOptions(agent, "Goose");
      expect(screen.getByRole("combobox", { name: "Model" })).toHaveDisplayValue(
        "As in your last session",
      );
      await user.selectOptions(agent, "Claude Code");
      expect(screen.getByRole("combobox", { name: "Model" })).toHaveDisplayValue(
        "As in your last session",
      );
    });
  });

  it("offers the switch for what agents read, off at first, and saves it with the form", async () => {
    const user = show();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
    await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
    const read = screen.getByRole("checkbox", { name: READ_CHECK_LABEL });
    expect(read).not.toBeChecked();
    expect(read).toHaveAccessibleDescription(
      `In Alpha, that includes private channels you're in and channels you join later. ${GRANT_PROVIDER_NOTE}`,
    );
    await user.click(read);
    await user.click(create());
    expect(projects()[0].local.agentsRead).toBe(true);
  });

  it("keeps reading off when the switch is left alone, and names no whole workspace", async () => {
    const user = show();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(screen.getByRole("checkbox", { name: READ_CHECK_LABEL })).toHaveAccessibleDescription(
      GRANT_PROVIDER_NOTE,
    );
    await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
    await user.click(create());
    expect(projects()[0].local.agentsRead).toBe(false);
  });

  it("makes nothing when it is cancelled", async () => {
    const user = show();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(projects()).toEqual([]);
  });

  it("says so when there are as many projects as RIM keeps", () => {
    useProjectsStore.setState({
      projects: Array.from({ length: PROJECTS_LIMIT }, (_, i) => makeProject(`p${i}`, "P", {})),
    });
    show();
    expect(screen.getByText(/You have 100 projects, the most RIM keeps/u)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create project" })).not.toBeInTheDocument();
  });
});
