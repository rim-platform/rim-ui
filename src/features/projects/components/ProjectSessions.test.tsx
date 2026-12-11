import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const runner = vi.hoisted(() => ({ findAgentPrograms: vi.fn(), pickAgentFolder: vi.fn() }));
vi.mock("../../agents/acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  findAgentPrograms: runner.findAgentPrograms,
  pickAgentFolder: runner.pickAgentFolder,
}));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { AgentSessionPage } from "../../agents/components/sessions/AgentSessionPage";
import { AgentSessionsPage } from "../../agents/components/sessions/AgentSessionsPage";
import { StartAgentSessionDialogHost } from "../../agents/components/sessions/StartAgentSessionDialog";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import {
  renameAgentSession,
  setAgentSessionDepsForTests,
  stopAllAgentSessions,
  useAgentSessionsStore,
  type RecentAgentSession,
} from "../../agents/state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../agents/state/useStartAgentSessionStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { makeProject, serveProjects } from "../__fixtures__/projects";
import { useProjectsStore } from "../state/useProjectsStore";
import { ProjectPage } from "./ProjectPage";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: ["acp"],
  defaultFolder: "/home/a/default",
  presetId: null,
  agentId: "a1",
  token: "rimagent_project-sessions-0123456789abcdefghijklmnopqr",
  addedAt: "2026-11-10T10:00:00.000Z",
};
const OTHER: AgentProgramProfile = { ...PROFILE, id: "p2", name: "Other Agent" };

function recent(key: string, projectId: string | null, title: string): RecentAgentSession {
  return {
    key,
    profileId: "p1",
    agentName: "Fake Agent",
    cwd: "/home/a/default",
    acpSessionId: `acp-${key}`,
    title,
    startedAt: "2026-12-01T10:00:00.000Z",
    lastActivityAt: "2026-12-01T11:00:00.000Z",
    canReopen: true,
    projectId,
  };
}

/** The main surface as the app shell shows it, with the start dialog. */
function Shell() {
  const surface = useShellStore((s) => s.mainSurface);
  return (
    <>
      {surface.kind === "project" && <ProjectPage id={surface.id} page={surface.page} />}
      {surface.kind === "agent-sessions" && <AgentSessionsPage />}
      {surface.kind === "agent-session" && (
        <AgentSessionPage key={surface.key} sessionKey={surface.key} />
      )}
      <StartAgentSessionDialogHost />
    </>
  );
}

const PROJECT = makeProject("a", "Relay", {}, { folder: "/home/a/relay", profileId: "p2" });

describe("sessions in a project", () => {
  beforeEach(() => {
    agent.reset();
    agent
      .on("initialize", () => helloAnswer())
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/cancel", () => undefined);
    setAgentSessionDepsForTests({
      bridgeStatus: () =>
        Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
    });
    runner.findAgentPrograms.mockImplementation((names: string[]) =>
      Promise.resolve(names.map(() => "/usr/bin/fake-agent")),
    );
    serveProjects(requestMock);
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useWorkspaceStore.setState({ workspaceId: "w1" });
    useAgentProgramsStore.setState({ profiles: [PROFILE, OTHER] });
    useProjectsStore.setState({
      projects: [PROJECT, makeProject("b", "Site", {})],
      lastOpenedId: null,
    });
    useShellStore.getState().reset();
  });

  afterEach(async () => {
    await act(() => stopAllAgentSessions());
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    useStartAgentSessionStore.getState().close();
    useShellStore.getState().reset();
    setAgentSessionDepsForTests({});
    vi.clearAllMocks();
  });

  describe("the start dialog", () => {
    it("opens for a project with its program and folder chosen, both changeable", async () => {
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      act(() =>
        useStartAgentSessionStore
          .getState()
          .showFor({ projectId: "a", profileId: "p2", folder: "/home/a/relay" }),
      );
      const dialog = await screen.findByRole("dialog", { name: "Start a session in Relay" });
      expect(within(dialog).getByRole("radio", { name: /Other Agent/u })).toBeChecked();
      const folder = within(dialog).getByRole("textbox", { name: "Folder" });
      expect(folder).toHaveValue("/home/a/relay");
      await user.click(within(dialog).getByRole("radio", { name: /Fake Agent/u }));
      expect(folder).toHaveValue("/home/a/default");
      await user.clear(folder);
      await user.type(folder, "/home/a/elsewhere");
      expect(folder).toHaveValue("/home/a/elsewhere");
    });

    it("starts the session in the project", async () => {
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      act(() =>
        useStartAgentSessionStore
          .getState()
          .showFor({ projectId: "a", profileId: null, folder: null }),
      );
      const dialog = await screen.findByRole("dialog", { name: "Start a session in Relay" });
      await user.click(within(dialog).getByRole("button", { name: "Start" }));
      await waitFor(() => expect(useAgentSessionsStore.getState().recent).toHaveLength(1));
      expect(useAgentSessionsStore.getState().recent[0].projectId).toBe("a");
    });

    it("lets a session started anywhere choose a project, which brings its agent and folder", async () => {
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      act(() => useStartAgentSessionStore.getState().show());
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      const project = within(dialog).getByRole("combobox", { name: "Project" });
      expect(project).toHaveDisplayValue("No project");
      expect(
        within(project)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["No project", "Relay", "Site"]);
      await user.selectOptions(project, "Relay");
      expect(
        await screen.findByRole("dialog", { name: "Start a session in Relay" }),
      ).toBeInTheDocument();
      expect(within(dialog).getByRole("radio", { name: /Other Agent/u })).toBeChecked();
      expect(within(dialog).getByRole("textbox", { name: "Folder" })).toHaveValue("/home/a/relay");
      expect(
        within(dialog).getByText("The session reads in RIM only what Relay allows."),
      ).toBeVisible();
      await user.click(within(dialog).getByRole("button", { name: "Start" }));
      await waitFor(() => expect(useAgentSessionsStore.getState().recent).toHaveLength(1));
      expect(useAgentSessionsStore.getState().recent[0].projectId).toBe("a");
    });

    it("names the session as written in the dialog, until the person renames it", async () => {
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      act(() => useStartAgentSessionStore.getState().show());
      const dialog = await screen.findByRole("dialog", { name: "Start an agent session" });
      await user.type(
        within(dialog).getByRole("textbox", { name: "Name (optional)" }),
        "  Fix login  ",
      );
      await user.click(within(dialog).getByRole("button", { name: "Start" }));
      await waitFor(() => expect(useAgentSessionsStore.getState().recent).toHaveLength(1));
      const [entry] = useAgentSessionsStore.getState().recent;
      expect(entry.customTitle).toBe("Fix login");
      act(() => renameAgentSession(entry.key, ""));
      agent.update("sess_1", { sessionUpdate: "session_info_update", title: "Agent's title" });
      expect(useAgentSessionsStore.getState().recent[0]).toMatchObject({
        customTitle: null,
        title: "Agent's title",
      });
    });

    it("starts outside any project when No project is chosen", async () => {
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      act(() =>
        useStartAgentSessionStore
          .getState()
          .showFor({ projectId: "a", profileId: "p2", folder: "/home/a/relay" }),
      );
      const dialog = await screen.findByRole("dialog", { name: "Start a session in Relay" });
      await user.selectOptions(
        within(dialog).getByRole("combobox", { name: "Project" }),
        "No project",
      );
      expect(screen.getByRole("dialog", { name: "Start an agent session" })).toBeInTheDocument();
      expect(within(dialog).getByRole("textbox", { name: "Folder" })).toHaveValue("/home/a/relay");
      await user.click(within(dialog).getByRole("button", { name: "Start" }));
      await waitFor(() => expect(useAgentSessionsStore.getState().recent).toHaveLength(1));
      expect(useAgentSessionsStore.getState().recent[0].projectId).toBeNull();
    });

    it("says the plain title for a project that is gone and starts none without one", async () => {
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      act(() =>
        useStartAgentSessionStore
          .getState()
          .showFor({ projectId: "gone", profileId: null, folder: null }),
      );
      expect(
        await screen.findByRole("dialog", { name: "Start an agent session" }),
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      act(() => useStartAgentSessionStore.getState().show());
      await screen.findByRole("dialog", { name: "Start an agent session" });
      await user.click(screen.getByRole("button", { name: "Start" }));
      await waitFor(() => expect(useAgentSessionsStore.getState().recent).toHaveLength(1));
      expect(useAgentSessionsStore.getState().recent[0].projectId).toBeNull();
    });
  });

  describe("the project page", () => {
    beforeEach(() => {
      useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
    });

    it("opens the start dialog for the project from New session", async () => {
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      await user.click(screen.getAllByRole("button", { name: "New session" })[0]);
      expect(useStartAgentSessionStore.getState().start).toEqual({
        projectId: "a",
        profileId: "p2",
        folder: "/home/a/relay",
      });
      expect(
        await screen.findByRole("dialog", { name: "Start a session in Relay" }),
      ).toBeInTheDocument();
    });

    it("lists only the project's sessions", () => {
      const store = useAgentSessionsStore.getState();
      store.upsert(recent("s1", "a", "In the relay"));
      store.upsert(recent("s2", "b", "In the site"));
      store.upsert(recent("s3", null, "Outside"));
      renderWithProviders(<Shell />);
      const sessions = screen.getByRole("region", { name: "Sessions" });
      expect(within(sessions).getByText("In the relay")).toBeInTheDocument();
      expect(within(sessions).queryByText("In the site")).toBeNull();
      expect(within(sessions).queryByText("Outside")).toBeNull();
      expect(within(sessions).getByRole("button", { name: "All sessions" })).toBeInTheDocument();
    });

    it("says when the project has no session, and offers New session", async () => {
      useAgentSessionsStore.getState().upsert(recent("s2", "b", "In the site"));
      renderWithProviders(<Shell />);
      const sessions = screen.getByRole("region", { name: "Sessions" });
      expect(within(sessions).getByText("No sessions in this project yet.")).toBeInTheDocument();
      await userEvent.setup().click(within(sessions).getByRole("button", { name: "New session" }));
      expect(useStartAgentSessionStore.getState().start?.projectId).toBe("a");
    });
  });

  describe("the Agent sessions page", () => {
    it("names the project on its sessions and opens it", async () => {
      useAgentSessionsStore.getState().upsert(recent("s1", "a", "In the relay"));
      useAgentSessionsStore.getState().upsert(recent("s3", null, "Outside"));
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      expect(screen.getAllByRole("button", { name: /^Open project / })).toHaveLength(1);
      await user.click(screen.getByRole("button", { name: "Open project Relay" }));
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "a" });
    });

    it("shows no name for a deleted project, and the session still opens", async () => {
      useAgentSessionsStore.getState().upsert(recent("s1", "gone", "Orphan"));
      useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      expect(screen.queryByRole("button", { name: /^Open project / })).toBeNull();
      await user.click(screen.getByRole("button", { name: /^Reopen Fake Agent: Orphan/u }));
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "s1" });
      expect(screen.getByRole("button", { name: "Back to agent sessions" })).toBeInTheDocument();
    });
  });

  describe("a session's page", () => {
    it("goes back to its project and names it before its own name", async () => {
      useAgentSessionsStore.getState().upsert(recent("s1", "a", "In the relay"));
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      const heading = screen.getByRole("heading", { level: 1 });
      expect(heading).toHaveTextContent("Relay/Fake Agent");
      await user.click(screen.getByRole("button", { name: "Back to Relay" }));
      expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "a" });
    });

    it("starts a new session in its project when it can't be reopened", async () => {
      useAgentSessionsStore.getState().upsert({
        ...recent("s1", "a", "In the relay"),
        canReopen: false,
        cwd: "/home/a/elsewhere",
      });
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
      const user = userEvent.setup();
      renderWithProviders(<Shell />);
      await user.click(screen.getByRole("button", { name: "Start a session" }));
      expect(useStartAgentSessionStore.getState().start).toEqual({
        projectId: "a",
        profileId: "p1",
        folder: "/home/a/elsewhere",
      });
    });

    it("goes back to Agent sessions when it has no project", () => {
      useAgentSessionsStore.getState().upsert(recent("s3", null, "Outside"));
      useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s3" });
      renderWithProviders(<Shell />);
      expect(screen.getByRole("button", { name: "Back to agent sessions" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Fake Agent");
    });
  });
});
