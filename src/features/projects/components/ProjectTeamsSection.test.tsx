import { screen, waitFor, within } from "@testing-library/react";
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
const team = vi.hoisted(() => ({ apply: vi.fn() }));
vi.mock("../runtime/agentTeam", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../runtime/agentTeam")>();
  team.apply.mockImplementation(actual.applyTeamSettings);
  return { ...actual, applyTeamSettings: team.apply };
});

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeChannel, makeProject, serveProjects } from "../__fixtures__/projects";
import { useProjectMenuStore } from "../state/useProjectMenuStore";
import type { AgentTeam, ProjectTeams } from "../state/projectTeam";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { ProjectPage } from "./ProjectPage";
import {
  REPORTS_NEED_READING,
  TEAM_NAME_REFUSED,
  TEAMS_NEED_FOLDER,
  TOO_MANY_TEAMS,
} from "./ProjectTeamsSection";

function program(id: string, name: string, models: [string, string][] | null) {
  const profile: AgentProgramProfile = {
    id,
    name,
    program: `/usr/bin/${id}`,
    resolvedProgram: `/usr/bin/${id}`,
    args: [],
    defaultFolder: null,
    presetId: null,
    agentId: `own-${id}`,
    token: `rimagent_own-${id}`,
    addedAt: "2026-12-10T10:00:00.000Z",
  };
  if (models !== null) {
    profile.knownModels = {
      configId: "model",
      options: models.map(([value, label]) => ({ value, name: label, description: null })),
      current: null,
      seenAt: "2026-12-10T10:00:00.000Z",
    };
  }
  return profile;
}

const CLAUDE = program("p-claude", "Claude Code", [
  ["opus", "Opus"],
  ["sonnet", "Sonnet"],
]);
const CODEX = program("p-codex", "Codex", null);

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

const teams = (): ProjectTeams => useProjectsStore.getState().projects[0].local.teams;
const teamNamed = (name: string) => teams().teams.find((item) => item.name === name);
/** What `applyTeamSettings` was last given. */
const lastApplied = (): ProjectTeams => team.apply.mock.lastCall![1] as ProjectTeams;

function setProject(local: Partial<Project["local"]> = {}) {
  useProjectsStore.setState({
    projects: [
      makeProject(
        "a",
        "Relay",
        { w1: { all: false, channelIds: ["c1", "c2"] } },
        { folder: "/home/a/relay", ...local },
      ),
    ],
    lastOpenedId: "a",
  });
}

function show() {
  renderWithProviders(<ProjectPage id="a" page="settings" />);
  return userEvent.setup();
}

const section = () => screen.getByRole("region", { name: "Agent teams" });
const settingsOf = (name: string) => screen.getByRole("group", { name: `${name} settings` });

describe("ProjectTeamsSection", () => {
  beforeEach(() => {
    team.apply.mockClear();
    requestMock.mockReset();
    serveProjects(requestMock, {
      channels: { w1: [makeChannel("w1", "c1", "docs"), makeChannel("w1", "c2", "dev")] },
    });
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useAgentProgramsStore.setState({ profiles: [CLAUDE, CODEX] });
    setProject();
    useShellStore.getState().reset();
    useShellStore.getState().setMainSurface({ kind: "project", id: "a", page: "settings" });
    useProjectMenuStore.setState({ open: false });
  });

  it("turns agent teams on with a warning, and off again", async () => {
    const user = show();
    const on = within(section()).getByRole("checkbox", {
      name: "Let leads start and direct workers in this project",
    });
    expect(on).not.toBeChecked();
    expect(screen.queryByText(/RIM doesn't sandbox them/)).not.toBeInTheDocument();
    await user.click(on);
    expect(teams().on).toBe(true);
    expect(lastApplied()).toEqual({ on: true, teams: [] });
    expect(screen.getByText(/RIM doesn't sandbox them/)).toBeInTheDocument();
    expect(screen.getByText("0 of 10")).toBeInTheDocument();
    await user.click(on);
    expect(teams().on).toBe(false);
    expect(screen.queryByRole("textbox", { name: "New team's name" })).not.toBeInTheDocument();
  });

  it("can't be turned on without the project's folder, and says why", () => {
    setProject({ folder: null });
    show();
    expect(
      within(section()).getByRole("checkbox", {
        name: "Let leads start and direct workers in this project",
      }),
    ).toBeDisabled();
    expect(screen.getByText(TEAMS_NEED_FOLDER)).toBeInTheDocument();
  });

  it("keeps teams that are on without a folder switchable off", async () => {
    setProject({ folder: null, teams: { on: true, teams: [] } });
    const user = show();
    const on = within(section()).getByRole("checkbox", {
      name: "Let leads start and direct workers in this project",
    });
    expect(on).toBeEnabled();
    await user.click(on);
    expect(teams().on).toBe(false);
  });

  describe("adding a team", () => {
    beforeEach(() => setProject({ teams: { on: true, teams: [makeTeam("t1", "Backend")] } }));

    it("adds a team by Enter, open, and refuses a taken or too long name", async () => {
      const user = show();
      const input = screen.getByRole("textbox", { name: "New team's name" });
      await user.type(input, "  Frontend {Enter}");
      expect(teams().teams.map((item) => item.name)).toEqual(["Backend", "Frontend"]);
      expect(input).toHaveValue("");
      expect(screen.getByRole("button", { name: "Frontend" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(screen.getByRole("button", { name: /^Backend/ })).toHaveAttribute(
        "aria-expanded",
        "false",
      );

      await user.type(input, "backend");
      await user.click(screen.getByRole("button", { name: "Add team" }));
      expect(screen.getByRole("alert")).toHaveTextContent(TEAM_NAME_REFUSED);
      await user.clear(input);
      await user.type(input, "x".repeat(41));
      await user.click(screen.getByRole("button", { name: "Add team" }));
      expect(screen.getByRole("alert")).toHaveTextContent(TEAM_NAME_REFUSED);
      expect(teams().teams).toHaveLength(2);
    });

    it("refuses an 11th team", async () => {
      setProject({
        teams: {
          on: true,
          teams: Array.from({ length: 10 }, (_, index) => makeTeam(`t${index}`, `Team ${index}`)),
        },
      });
      const user = show();
      expect(screen.getByText("10 of 10")).toBeInTheDocument();
      await user.type(screen.getByRole("textbox", { name: "New team's name" }), "Extra{Enter}");
      expect(screen.getByRole("alert")).toHaveTextContent(TOO_MANY_TEAMS);
      expect(teams().teams).toHaveLength(10);
    });
  });

  describe("a team's settings", () => {
    beforeEach(() =>
      setProject({
        teams: { on: true, teams: [makeTeam("t1", "Backend"), makeTeam("t2", "Docs")] },
      }),
    );

    /** Shows the settings and opens the card of Backend. */
    async function openBackend() {
      const user = show();
      await user.click(screen.getByRole("button", { name: /^Backend/ }));
      return user;
    }

    it("folds to a summary line", () => {
      setProject({
        teams: {
          on: true,
          teams: [
            makeTeam("t1", "Backend", {
              programs: { "p-claude": { models: "any", defaultModel: null } },
              maxWorkers: 2,
              reportChannel: { workspaceId: "w1", channelId: "c2" },
            }),
            makeTeam("t2", "Docs"),
          ],
        },
      });
      show();
      expect(screen.getByRole("button", { name: /^Docs/ })).toHaveTextContent(
        "Nothing allowed yet · 3 workers per lead · reports kept in RIM",
      );
      return waitFor(() =>
        expect(screen.getByRole("button", { name: /^Backend/ })).toHaveTextContent(
          "Claude Code · 2 workers per lead · reports to #dev",
        ),
      );
    });

    it("renames on blur and Enter, and keeps the old name when it is refused", async () => {
      const user = await openBackend();
      const name = within(settingsOf("Backend")).getByRole("textbox", { name: "Name" });
      await user.clear(name);
      await user.type(name, "Server{Enter}");
      expect(teams().teams[0].name).toBe("Server");

      await user.clear(name);
      await user.type(name, "DOCS");
      await user.tab();
      expect(teams().teams[0].name).toBe("Server");
      expect(name).toHaveValue("Server");
      expect(within(settingsOf("Server")).getByRole("alert")).toHaveTextContent(TEAM_NAME_REFUSED);

      await user.clear(name);
      await user.type(name, `${"y".repeat(41)}{Enter}`);
      expect(teams().teams[0].name).toBe("Server");
    });

    it("allows a program with any model or only the ones chosen", async () => {
      const user = await openBackend();
      const claude = within(settingsOf("Backend")).getByRole("group", { name: "Claude Code" });
      await user.click(within(claude).getByRole("checkbox", { name: "Claude Code" }));
      expect(teamNamed("Backend")?.programs).toEqual({
        "p-claude": { models: "any", defaultModel: null },
      });
      const models = within(claude).getByRole("combobox", { name: "Models of Claude Code" });
      expect(models).toHaveDisplayValue("Any model it offers");
      const first = within(claude).getByRole("combobox", { name: "When the lead names none" });
      expect(
        within(first)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Opus", "Sonnet", "Claude Code's own default"]);
      await user.selectOptions(first, "sonnet");
      expect(teamNamed("Backend")?.programs["p-claude"]).toEqual({
        models: "any",
        defaultModel: "sonnet",
      });

      await user.selectOptions(models, "only");
      expect(teamNamed("Backend")?.programs["p-claude"]).toEqual({
        models: ["sonnet"],
        defaultModel: "sonnet",
      });
      await user.click(within(claude).getByRole("checkbox", { name: "Opus" }));
      expect(teamNamed("Backend")?.programs["p-claude"].models).toEqual(["sonnet", "opus"]);
      await user.click(within(claude).getByRole("checkbox", { name: "Sonnet" }));
      expect(teamNamed("Backend")?.programs["p-claude"]).toEqual({
        models: ["opus"],
        defaultModel: null,
      });
      expect(
        within(within(claude).getByRole("combobox", { name: "When the lead names none" }))
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Opus", "Claude Code's own default"]);

      await user.click(within(claude).getByRole("checkbox", { name: "Claude Code" }));
      expect(teamNamed("Backend")?.programs).toEqual({});
    });

    it("offers only any model for a program that hasn't listed its models", async () => {
      const user = await openBackend();
      const codex = within(settingsOf("Backend")).getByRole("group", { name: "Codex" });
      await user.click(within(codex).getByRole("checkbox", { name: "Codex" }));
      expect(within(codex).getByText("Hasn't listed its models yet.")).toBeInTheDocument();
      expect(
        within(within(codex).getByRole("combobox", { name: "Models of Codex" }))
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Any model it offers"]);
      expect(
        within(within(codex).getByRole("combobox", { name: "When the lead names none" }))
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Codex's own default"]);
    });

    it("sets how many workers each lead runs at once", async () => {
      const user = await openBackend();
      const workers = within(settingsOf("Backend")).getByRole("combobox", {
        name: "Workers per lead",
      });
      expect(within(workers).getAllByRole("option")).toHaveLength(5);
      await user.selectOptions(workers, "5");
      expect(teamNamed("Backend")?.maxWorkers).toBe(5);
    });

    it("lets reports go to a channel, and warns while reading is off", async () => {
      const user = await openBackend();
      const settings = settingsOf("Backend");
      const toChannel = within(settings).getByRole("radio", {
        name: "Let the lead ask to post them to",
      });
      await waitFor(() => expect(toChannel).toBeEnabled());
      await waitFor(() =>
        expect(within(settings).getByRole("option", { name: "#dev in Alpha" })).toBeInTheDocument(),
      );
      await user.click(toChannel);
      expect(teamNamed("Backend")?.reportChannel).toEqual({ workspaceId: "w1", channelId: "c1" });
      expect(within(settings).getByText(REPORTS_NEED_READING)).toBeInTheDocument();
      await user.selectOptions(
        within(settings).getByRole("combobox", { name: "Report channel" }),
        "#dev in Alpha",
      );
      expect(teamNamed("Backend")?.reportChannel).toEqual({ workspaceId: "w1", channelId: "c2" });

      await user.click(
        within(settings).getByRole("radio", { name: "Keep them in RIM, on this project's page" }),
      );
      expect(teamNamed("Backend")?.reportChannel).toBeNull();
      expect(within(settings).queryByText(REPORTS_NEED_READING)).not.toBeInTheDocument();
    });

    it("says whether RIM asks before a report", async () => {
      const reportChannel = { workspaceId: "w1", channelId: "c1" };
      const teams = { on: true, teams: [makeTeam("t1", "Backend", { reportChannel })] };
      setProject({ agentsRead: true, teams });
      const user = show();
      await user.click(screen.getByRole("button", { name: /^Backend/ }));
      const settings = settingsOf("Backend");
      expect(within(settings).getByText("RIM asks you before each report.")).toBeInTheDocument();
      setProject({
        agentsRead: true,
        teams,
        posting: { kind: "chosen", channels: { w1: ["c1"] } },
      });
      expect(
        await within(settings).findByText("Reports are posted there without asking."),
      ).toBeInTheDocument();
    });

    it("says nothing about reading when the project's agents may read", async () => {
      setProject({
        agentsRead: true,
        teams: {
          on: true,
          teams: [
            makeTeam("t1", "Backend", { reportChannel: { workspaceId: "w1", channelId: "c1" } }),
          ],
        },
      });
      const user = show();
      await user.click(screen.getByRole("button", { name: /^Backend/ }));
      expect(screen.queryByText(REPORTS_NEED_READING)).not.toBeInTheDocument();
    });

    it("keeps both instructions on blur, up to 4000 characters", async () => {
      const user = await openBackend();
      const settings = settingsOf("Backend");
      const lead = within(settings).getByRole("textbox", { name: "Instructions for its leads" });
      const workers = within(settings).getByRole("textbox", {
        name: "Instructions for its workers",
      });
      expect(lead).toHaveAttribute("maxLength", "4000");
      expect(workers).toHaveAttribute("maxLength", "4000");
      await user.type(lead, "Plan first.");
      expect(teamNamed("Backend")?.leadInstructions).toBe("");
      expect(within(settings).getByText("11/4000")).toBeInTheDocument();
      await user.click(workers);
      expect(teamNamed("Backend")?.leadInstructions).toBe("Plan first.");
      await user.type(workers, "Run the tests.");
      await user.tab();
      expect(teamNamed("Backend")?.workerInstructions).toBe("Run the tests.");
    });

    it("removes a team after a confirmation", async () => {
      const user = await openBackend();
      await user.click(within(settingsOf("Backend")).getByRole("button", { name: "Remove team…" }));
      const dialog = screen.getByRole("dialog", { name: "Remove the Backend team?" });
      expect(dialog).toHaveTextContent(
        "Its lead and workers stop. Their folders and branches stay.",
      );
      team.apply.mockClear();
      await user.click(within(dialog).getByRole("button", { name: "Remove team" }));
      expect(team.apply).toHaveBeenCalledTimes(1);
      expect(lastApplied().teams.map((item) => item.id)).toEqual(["t2"]);
      expect(teams().teams.map((item) => item.name)).toEqual(["Docs"]);
    });
  });
});
