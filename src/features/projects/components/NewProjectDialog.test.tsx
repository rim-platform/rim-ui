import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const available = vi.hoisted(() => ({ value: true }));
vi.mock("../../agent/agentAvailability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agent/agentAvailability")>()),
  agentAvailable: () => available.value,
}));
const probeMock = vi.hoisted(() => vi.fn());
vi.mock("../../agents/acp/agentModels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/agentModels")>()),
  probeAgentModels: (...args: unknown[]) => probeMock(...args),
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
    available.value = true;
    probeMock.mockReset().mockReturnValue(new Promise(() => {}));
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
    const models = (current: string | null, seenAt = new Date().toISOString()) => ({
      configId: "model",
      seenAt,
      current,
      options: [
        { value: "sonnet", name: "Sonnet", description: null },
        { value: "opus", name: "Opus", description: null },
      ],
    });
    const OTHER = { ...PROGRAM, id: "p2", name: "Goose" };
    const chooseAgent = async (user: ReturnType<typeof show>, name = "Claude Code") =>
      user.selectOptions(screen.getByRole("combobox", { name: "Agent (optional)" }), name);

    beforeEach(() => {
      probeMock.mockReset().mockReturnValue(new Promise(() => {}));
    });

    it("has no model to choose until a program is chosen", () => {
      show();
      expect(screen.queryByRole("combobox", { name: "Model" })).not.toBeInTheDocument();
      expect(probeMock).not.toHaveBeenCalled();
    });

    it("has no agent or model to choose on the web, and lists no models", () => {
      available.value = false;
      show();
      expect(screen.queryByRole("combobox", { name: "Agent (optional)" })).not.toBeInTheDocument();
      expect(screen.queryByRole("combobox", { name: "Model" })).not.toBeInTheDocument();
      expect(probeMock).not.toHaveBeenCalled();
    });

    it("waits for the program's models, then preselects the one it starts with", async () => {
      let finish: (value: unknown) => void = () => {};
      probeMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      const user = show();
      await chooseAgent(user);
      const model = screen.getByRole("combobox", { name: "Model" });
      expect(model).toBeDisabled();
      expect(model).toHaveDisplayValue("Loading Claude Code's models…");
      expect(probeMock).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }), null);
      act(() => {
        useAgentProgramsStore.getState().update("p1", { knownModels: models("opus") });
        finish(models("opus"));
      });
      await waitFor(() => expect(screen.getByRole("combobox", { name: "Model" })).toBeEnabled());
      expect(screen.getByRole("combobox", { name: "Model" })).toHaveDisplayValue("Opus");
    });

    it("says why the models could not be listed and tries again", async () => {
      probeMock.mockRejectedValueOnce(new Error("Claude Code did not answer in time."));
      const user = show();
      await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
      await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
      await chooseAgent(user);
      expect(await screen.findByText(/Couldn't list Claude Code's models:/u)).toHaveTextContent(
        "Couldn't list Claude Code's models: Claude Code did not answer in time.",
      );
      expect(screen.queryByRole("combobox", { name: "Model" })).not.toBeInTheDocument();
      // Saving still works, with the agent's own default.
      await user.click(create());
      expect(projects()[0].local.model).toBeNull();
    });

    it("tries again after a failure", async () => {
      probeMock.mockRejectedValueOnce(new Error("No."));
      const user = show();
      await chooseAgent(user);
      await user.click(await screen.findByRole("button", { name: "Try again" }));
      expect(probeMock).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("combobox", { name: "Model" })).toBeDisabled();
    });

    it("shows models it already knows at once, without asking again", async () => {
      useAgentProgramsStore.setState({ profiles: [{ ...PROGRAM, knownModels: models("sonnet") }] });
      const user = show();
      await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
      await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
      await chooseAgent(user);
      const model = screen.getByRole("combobox", { name: "Model" });
      expect(model).toBeEnabled();
      expect(model).toHaveDisplayValue("Sonnet");
      expect(probeMock).not.toHaveBeenCalled();
      await user.selectOptions(model, "Opus");
      await user.click(create());
      expect(projects()[0].local.model).toEqual({ configId: "model", value: "opus" });
    });

    it("names the model the agent's default entry stands for, as a session does", async () => {
      useAgentProgramsStore.setState({
        profiles: [
          {
            ...PROGRAM,
            knownModels: {
              ...models("default"),
              options: [
                { value: "default", name: "Default (recommended)", description: "Opus 4.5" },
                { value: "sonnet", name: "Sonnet", description: "Fast and capable" },
              ],
            },
          },
        ],
      });
      const user = show();
      await chooseAgent(user);
      const model = screen.getByRole("combobox", { name: "Model" });
      expect(model).toHaveDisplayValue("Opus 4.5 · Default");
      expect(screen.getByText("Follows Claude Code's default model.")).toBeVisible();
      await user.selectOptions(model, "Sonnet");
      expect(screen.getByText("Fast and capable")).toBeVisible();
    });

    it("saves the preselected model when the person leaves it alone", async () => {
      useAgentProgramsStore.setState({ profiles: [{ ...PROGRAM, knownModels: models("opus") }] });
      const user = show();
      await user.type(screen.getByRole("textbox", { name: "Name" }), "Relay");
      await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
      await chooseAgent(user);
      await user.click(create());
      expect(projects()[0].local.model).toEqual({ configId: "model", value: "opus" });
    });

    it("preselects the remembered model when the agent reports no current one", async () => {
      useAgentProgramsStore.setState({
        profiles: [
          {
            ...PROGRAM,
            preferredModel: { configId: "model", value: "opus" },
            knownModels: models(null),
          },
        ],
      });
      const user = show();
      await chooseAgent(user);
      expect(screen.getByRole("combobox", { name: "Model" })).toHaveDisplayValue("Opus");
    });

    it("asks again for models older than a day, showing the old ones meanwhile", async () => {
      const old = new Date(Date.now() - 25 * 3_600_000).toISOString();
      useAgentProgramsStore.setState({
        profiles: [{ ...PROGRAM, knownModels: models("sonnet", old) }],
      });
      probeMock.mockReturnValue(new Promise(() => {}));
      const user = show();
      await chooseAgent(user);
      expect(screen.getByRole("combobox", { name: "Model" })).toBeEnabled();
      expect(probeMock).toHaveBeenCalledTimes(1);
    });

    it("goes back to the new agent's preselection when the agent changes", async () => {
      useAgentProgramsStore.setState({
        profiles: [
          { ...PROGRAM, knownModels: models("sonnet") },
          { ...OTHER, knownModels: models("opus") },
        ],
      });
      const user = show();
      await chooseAgent(user);
      await user.selectOptions(screen.getByRole("combobox", { name: "Model" }), "Opus");
      await chooseAgent(user, "Goose");
      expect(screen.getByRole("combobox", { name: "Model" })).toHaveDisplayValue("Opus");
      await chooseAgent(user);
      expect(screen.getByRole("combobox", { name: "Model" })).toHaveDisplayValue("Sonnet");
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
