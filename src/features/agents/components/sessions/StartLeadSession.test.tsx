import { act, cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../acp/agentRunner")>()),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
vi.mock("../../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
const lead = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("../../../projects/runtime/agentTeam", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../projects/runtime/agentTeam")>()),
  startLeadSession: lead.start,
}));
const sessions = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("../../state/useAgentSessionsStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/useAgentSessionsStore")>()),
  startAgentSession: sessions.start,
}));

import { toast } from "../../../../shared/toast";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../../test/utils";
import { makeProject } from "../../../projects/__fixtures__/projects";
import type { AgentTeam } from "../../../projects/state/projectTeam";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { AgentSession } from "../../acp/agentSession";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import { useRunningAgentSessionsStore } from "../../state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../state/useStartAgentSessionStore";
import { StartAgentSessionDialogHost } from "./StartAgentSessionDialog";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "/usr/bin/fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: [],
  defaultFolder: "/home/a/default",
  presetId: null,
  agentId: "a1",
  token: "rimagent_lead-dialog-0123456789abcdefghijklmnopqr",
  addedAt: "2026-11-10T10:00:00.000Z",
};
const REVIEWER: AgentProgramProfile = { ...PROFILE, id: "p2", name: "Reviewer", agentId: "a2" };

function makeTeam(id: string, name: string, fields: Partial<AgentTeam> = {}): AgentTeam {
  return {
    id,
    name,
    programs: {},
    maxWorkers: 3,
    reportChannel: null,
    leadInstructions: "",
    workerInstructions: "",
    ...fields,
  };
}

const BACKEND = makeTeam("t1", "Backend", {
  programs: {
    p1: { models: "any", defaultModel: null },
    p2: { models: "any", defaultModel: null },
  },
  maxWorkers: 2,
});
const DOCS = makeTeam("t2", "Docs");

function setProject(on: boolean, teams: AgentTeam[]) {
  useProjectsStore.setState({
    projects: [makeProject("a", "Relay", {}, { folder: "/home/a/relay", teams: { on, teams } })],
  });
}

/** A live lead session of the team `teamId` in the project. */
function runningLead(key: string, teamId: string) {
  const session = new AgentSession();
  vi.spyOn(session, "status", "get").mockReturnValue("ready");
  useRunningAgentSessionsStore.setState((state) => ({
    sessions: { ...state.sessions, [key]: session },
    teams: { ...state.teams, [key]: { role: "lead", teamId, folder: null } },
    projectIds: { ...state.projectIds, [key]: "a" },
  }));
}

function show(teamId: string | null = null) {
  useStartAgentSessionStore
    .getState()
    .showFor({ projectId: "a", profileId: null, folder: "/home/a/relay", teamId });
  renderWithProviders(<StartAgentSessionDialogHost />);
  return userEvent.setup();
}

const leadBox = () => screen.queryByRole("checkbox", { name: "Lead a team" });
const teamSelect = () => screen.getByRole("combobox", { name: "Team" });

describe("starting a lead from the start dialog", () => {
  beforeEach(() => {
    useAgentProgramsStore.setState({ profiles: [PROFILE, REVIEWER] });
    useShellStore.getState().reset();
    lead.start.mockReset();
    sessions.start.mockReset();
  });

  afterEach(() => {
    useStartAgentSessionStore.getState().close();
    useRunningAgentSessionsStore.setState({ sessions: {}, teams: {}, projectIds: {} });
    vi.mocked(toast.error).mockClear();
  });

  it("offers Lead a team only in a project with teams on and at least one team", () => {
    setProject(false, [BACKEND]);
    show();
    expect(leadBox()).not.toBeInTheDocument();
    cleanup();
    useStartAgentSessionStore.getState().close();
    setProject(true, []);
    show();
    expect(leadBox()).not.toBeInTheDocument();
  });

  it("starts unticked, and ticked with the team the dialog opened for", async () => {
    setProject(true, [BACKEND, DOCS]);
    const user = show();
    expect(leadBox()).not.toBeChecked();
    expect(screen.queryByRole("combobox", { name: "Team" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    await user.click(leadBox()!);
    expect(teamSelect()).toHaveDisplayValue("Backend");
    expect(screen.getByRole("button", { name: "Start lead" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Folder/ })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "This session can start Fake Agent, Reviewer as Backend's workers, up to 2 at once, and give them tasks. You answer what they ask.",
      ),
    ).toBeInTheDocument();
    cleanup();
    useStartAgentSessionStore.getState().close();

    show("t2");
    expect(leadBox()).toBeChecked();
    expect(teamSelect()).toHaveDisplayValue("Docs");
    expect(screen.getByText(/can start no programs yet as Docs's workers, up to 3/)).toBeVisible();
  });

  it("keeps Lead a team ticked for the project picked when opened to lead", async () => {
    useProjectsStore.setState({
      projects: [
        makeProject("a", "Relay", {}, { teams: { on: true, teams: [BACKEND] } }),
        makeProject("b", "Site", {}, { teams: { on: true, teams: [DOCS] } }),
        makeProject("c", "Notes", {}),
      ],
    });
    useStartAgentSessionStore
      .getState()
      .showFor({ projectId: null, profileId: null, folder: null, teamId: null, lead: true });
    renderWithProviders(<StartAgentSessionDialogHost />);
    const user = userEvent.setup();
    expect(screen.getByText("Pick a project to lead one of its agent teams.")).toBeVisible();
    const project = screen.getByRole("combobox", { name: "Project" });
    await user.selectOptions(project, "Site");
    expect(leadBox()).toBeChecked();
    expect(teamSelect()).toHaveDisplayValue("Docs");
    await user.selectOptions(project, "Notes");
    expect(screen.getByText("Notes has no agent teams. Add one in its settings.")).toBeVisible();
  });

  it("offers every team, also one whose lead runs", async () => {
    setProject(true, [BACKEND, DOCS]);
    runningLead("k1", "t1");
    runningLead("k2", "t2");
    const user = show("t1");
    expect(leadBox()).toBeChecked();
    expect(leadBox()).toBeEnabled();
    expect(teamSelect()).toHaveDisplayValue("Backend");
    const options = within(teamSelect()).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Backend", "Docs"]);
    for (const option of options) expect(option).toBeEnabled();
    lead.start.mockResolvedValue({ ok: true, value: "k3" });
    await user.click(screen.getByRole("button", { name: "Start lead" }));
    expect(lead.start).toHaveBeenCalledTimes(1);
  });

  it("starts the lead of the chosen team and opens its session", async () => {
    setProject(true, [BACKEND, DOCS]);
    lead.start.mockResolvedValue({ ok: true, value: "lead-key" });
    const onStarted = vi.fn();
    useStartAgentSessionStore
      .getState()
      .showFor({ projectId: "a", profileId: "p2", folder: null, teamId: null }, onStarted);
    renderWithProviders(<StartAgentSessionDialogHost />);
    const user = userEvent.setup();
    await user.click(leadBox()!);
    await user.selectOptions(teamSelect(), "Docs");
    await user.type(screen.getByRole("textbox", { name: "Name (optional)" }), "Docs lead");
    await user.click(screen.getByRole("button", { name: "Start lead" }));
    expect(lead.start).toHaveBeenCalledWith(REVIEWER, {
      projectId: "a",
      teamId: "t2",
      name: "Docs lead",
      slug: expect.stringMatching(/^docs-docs-lead-[a-z0-9]{6}$/),
    });
    expect(sessions.start).not.toHaveBeenCalled();
    expect(useStartAgentSessionStore.getState().open).toBe(false);
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "agent-session",
      key: "lead-key",
    });
    expect(onStarted).toHaveBeenCalledWith("lead-key");
  });

  it("is busy while the lead's worktree is made, and starts one lead for two clicks", async () => {
    setProject(true, [BACKEND]);
    let made: (result: unknown) => void = () => {};
    lead.start.mockReturnValue(new Promise((resolve) => (made = resolve)));
    const user = show("t1");
    await user.dblClick(screen.getByRole("button", { name: "Start lead" }));
    expect(lead.start).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Start lead/ })).toBeDisabled();
    expect(useStartAgentSessionStore.getState().open).toBe(true);
    await act(async () => made({ ok: true, value: "lead-key" }));
    expect(useStartAgentSessionStore.getState().open).toBe(false);
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "agent-session",
      key: "lead-key",
    });
  });

  it("shows a refusal, keeps the dialog open and names another folder for the next try", async () => {
    setProject(true, [BACKEND]);
    lead.start.mockResolvedValue({ ok: false, message: "The project's folder has no commits." });
    const user = show("t1");
    await user.type(screen.getByRole("textbox", { name: "Name (optional)" }), "Search");
    await user.click(screen.getByRole("button", { name: "Start lead" }));
    expect(toast.error).toHaveBeenCalledWith("The project's folder has no commits.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name (optional)" })).toHaveValue("Search");
    await user.click(screen.getByRole("button", { name: "Start lead" }));
    const [first, second] = lead.start.mock.calls.map(([, input]) => input.slug as string);
    expect(first).toMatch(/^backend-search-[a-z0-9]{6}$/);
    expect(second).toMatch(/^backend-search-[a-z0-9]{6}$/);
    expect(second).not.toBe(first);
  });

  it("opens nothing for a lead that starts after the dialog was closed", async () => {
    setProject(true, [BACKEND]);
    let made: (result: unknown) => void = () => {};
    lead.start.mockReturnValue(new Promise((resolve) => (made = resolve)));
    const user = show("t1");
    const before = useShellStore.getState().mainSurface;
    await user.click(screen.getByRole("button", { name: "Start lead" }));
    act(() => useStartAgentSessionStore.getState().close());
    await act(async () => made({ ok: true, value: "lead-key" }));
    expect(useShellStore.getState().mainSurface).toEqual(before);
  });
});
