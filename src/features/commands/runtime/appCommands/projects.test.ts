import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../core/runtime/runtime")>()),
  detectPlatform: vi.fn(() => "desktop"),
}));

import { detectPlatform } from "../../../../core/runtime/runtime";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { commandOfferedHere } from "../../../agent/agentAvailability";
import { useProjectMenuStore } from "../../../projects/state/useProjectMenuStore";
import { useNewProjectStore } from "../../../projects/state/useNewProjectStore";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { dispatchCommand, hasLocalHandler } from "../commandDispatcher";
import { LOCAL_COMMANDS } from "../localCommands";
import { BRIEF_PROJECT, WRAP_UP_PROJECT } from "./agentCommandIds";
import { PROJECT_COMMAND_IDS } from "./projectCommandIds";
import { PROJECT_COMMANDS } from "./projects";

const executeBackend = vi.fn();

function run(id: string) {
  const command = LOCAL_COMMANDS.find((c) => c.id === id)!;
  return dispatchCommand(command, executeBackend, { commandContext: {} });
}

describe("project commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(detectPlatform).mockReturnValue("desktop");
    useShellStore.getState().reset();
    useNewProjectStore.setState({ open: false });
    useProjectMenuStore.setState({ open: false });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
  });

  it("are in Projects, run on this device, keybindable, with a handler", () => {
    expect(PROJECT_COMMANDS.map((c) => c.id)).toEqual(PROJECT_COMMAND_IDS);
    for (const command of PROJECT_COMMANDS) {
      expect(LOCAL_COMMANDS).toContain(command);
      expect(command).toMatchObject({
        category: "Projects",
        executionTarget: "DESKTOP_LOCAL",
        keybindCapable: true,
      });
      expect(hasLocalHandler(command.id), command.id).toBe(true);
    }
  });

  it("are offered in the desktop app and on the web", () => {
    for (const id of PROJECT_COMMAND_IDS) expect(commandOfferedHere(id), id).toBe(true);
    vi.mocked(detectPlatform).mockReturnValue("web");
    for (const id of PROJECT_COMMAND_IDS) expect(commandOfferedHere(id), id).toBe(true);
  });

  it("leave Wrap up and Brief me to the desktop app", () => {
    vi.mocked(detectPlatform).mockReturnValue("web");
    for (const id of [WRAP_UP_PROJECT, BRIEF_PROJECT]) {
      expect(commandOfferedHere(id), id).toBe(false);
    }
  });

  it("open the project opened last, else the list", async () => {
    await run("workspace.open_projects");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "projects" });
    useProjectsStore.setState({ lastOpenedId: "a" });
    await run("workspace.open_projects");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "a" });
  });

  it("open the New project dialog", async () => {
    await run("workspace.new_project");
    expect(useNewProjectStore.getState().open).toBe(true);
  });

  it("open the menu that switches projects, and close it when run again", async () => {
    await run("workspace.switch_project");
    const state = useProjectMenuStore.getState();
    expect(state.open && state.anchor === null).toBe(true);
    await run("workspace.switch_project");
    expect(useProjectMenuStore.getState().open).toBe(false);
  });

  it("hang the menu under the name button on a project's page", async () => {
    const button = document.createElement("button");
    button.setAttribute("data-project-menu-trigger", "");
    document.body.append(button);
    useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
    await run("workspace.switch_project");
    const state = useProjectMenuStore.getState();
    expect(state.open && state.anchor === button).toBe(true);
    button.remove();
  });

  it("run on the web", async () => {
    vi.mocked(detectPlatform).mockReturnValue("web");
    await run("workspace.new_project");
    expect(useNewProjectStore.getState().open).toBe(true);
    await run("workspace.open_projects");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "projects" });
    await run("workspace.switch_project");
    expect(useProjectMenuStore.getState().open).toBe(true);
  });
});
