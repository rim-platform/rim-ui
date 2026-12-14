import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const available = vi.hoisted(() => ({ agent: true }));
vi.mock("../../../agent/agentAvailability", () => ({ agentAvailable: () => available.agent }));
vi.mock("../../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));

import { useShellStore } from "../../../../shell/state/useShellStore";
import { makeProject } from "../../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import {
  requestRenameAgentSession,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
} from "../../state/useAgentSessionsStore";
import { AgentSessionList } from "./AgentSessionList";
import { AgentSessionPage } from "./AgentSessionPage";
import { AgentSessionsPage } from "./AgentSessionsPage";
import { useAgentSessionRows } from "./useAgentSessionRows";

function recent(key: string, fields: Partial<RecentAgentSession> = {}): RecentAgentSession {
  return {
    key,
    profileId: "p1",
    agentName: "Claude",
    cwd: "/home/a/project",
    acpSessionId: `acp-${key}`,
    title: `Agent title ${key}`,
    customTitle: null,
    startedAt: "2026-12-01T10:00:00.000Z",
    lastActivityAt: "2026-12-01T11:00:00.000Z",
    canReopen: false,
    projectId: null,
    ...fields,
  };
}

/** The short list as the top bar and Home show it, or as a project's page does with `project`. */
function ShortList({ project }: { project?: { id: string } }) {
  const { rows } = useAgentSessionRows(project ? { projectId: project.id } : {});
  return (
    <AgentSessionList
      rows={rows}
      project={project ? { id: project.id, profileId: null, folder: null } : undefined}
    />
  );
}

function labels(): string[] {
  return within(screen.getByRole("list"))
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? "");
}

describe("session names and project labels", () => {
  beforeEach(() => {
    available.agent = true;
    useShellStore.getState().reset();
    useProjectsStore.setState({
      projects: [makeProject("a", "Relay", {})],
      lastOpenedId: null,
    });
    useAgentSessionsStore.setState({
      recent: [
        recent("in", { projectId: "a", lastActivityAt: "2026-12-01T12:00:00.000Z" }),
        recent("out"),
        recent("gone", { projectId: "deleted", lastActivityAt: "2026-12-01T10:00:00.000Z" }),
      ],
    });
  });

  afterEach(() => {
    useRunningAgentSessionsStore.setState({ sessions: {}, unseen: {}, renameKey: null });
    useAgentSessionsStore.setState({ recent: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    useShellStore.getState().reset();
  });

  describe("the project label in the short lists", () => {
    it("shows the project of a session that has one, and says so in its label", () => {
      render(<ShortList />);
      expect(labels()).toEqual([
        "Open Claude in Relay: Agent title in",
        "Open Claude: Agent title out",
        "Open Claude: Agent title gone",
      ]);
      const rows = within(screen.getByRole("list")).getAllByRole("listitem");
      expect(within(rows[0]).getByText("Relay")).toBeInTheDocument();
      expect(within(rows[1]).queryByText("Relay")).toBeNull();
      expect(rows[2]).not.toHaveTextContent("deleted");
      expect(within(rows[0]).getAllByRole("button")).toHaveLength(1);
    });

    it("leaves the label out of a project's own list", () => {
      render(<ShortList project={{ id: "a" }} />);
      expect(labels()).toEqual(["Open Claude: Agent title in"]);
      expect(screen.queryByText("Relay")).toBeNull();
    });
  });

  describe("renaming", () => {
    it("shows the person's name in the short list, in place of the agent's title", () => {
      useAgentSessionsStore.setState({ recent: [recent("a", { customTitle: "Mine" })] });
      render(<ShortList />);
      expect(labels()).toEqual(["Open Claude: Mine"]);
    });

    it("renames on the session page: Enter saves, Escape cancels, an empty name restores", async () => {
      useAgentSessionsStore.setState({ recent: [recent("a")] });
      const user = userEvent.setup();
      render(<AgentSessionPage sessionKey="a" />);
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Claude/Agent title a");

      await user.click(screen.getByRole("button", { name: "Rename session" }));
      const field = screen.getByRole("textbox", { name: "Session name" });
      expect(field).toHaveFocus();
      expect(field).toHaveValue("Agent title a");
      expect((field as HTMLInputElement).selectionStart).toBe(0);
      expect((field as HTMLInputElement).selectionEnd).toBe("Agent title a".length);
      await user.keyboard("My name{Enter}");
      expect(useAgentSessionsStore.getState().recent[0].customTitle).toBe("My name");
      expect(screen.queryByRole("textbox", { name: "Session name" })).toBeNull();
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Claude/My name");

      await user.click(screen.getByRole("button", { name: "Rename session" }));
      await user.keyboard("Other{Escape}");
      expect(useAgentSessionsStore.getState().recent[0].customTitle).toBe("My name");
      expect(screen.queryByRole("textbox", { name: "Session name" })).toBeNull();

      await user.click(screen.getByRole("button", { name: "Rename session" }));
      await user.clear(screen.getByRole("textbox", { name: "Session name" }));
      await user.keyboard("{Enter}");
      expect(useAgentSessionsStore.getState().recent[0].customTitle).toBeNull();
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Claude/Agent title a");
    });

    it("saves when the field loses focus", async () => {
      useAgentSessionsStore.setState({ recent: [recent("a")] });
      const user = userEvent.setup();
      render(<AgentSessionPage sessionKey="a" />);
      await user.click(screen.getByRole("button", { name: "Rename session" }));
      await user.keyboard("By blur");
      await user.tab();
      expect(useAgentSessionsStore.getState().recent[0].customTitle).toBe("By blur");
    });

    it("does not save when the field loses focus with the text unchanged", async () => {
      useAgentSessionsStore.setState({ recent: [recent("a")] });
      const user = userEvent.setup();
      render(<AgentSessionPage sessionKey="a" />);
      await user.click(screen.getByRole("button", { name: "Rename session" }));
      await user.tab();
      expect(screen.queryByRole("textbox", { name: "Session name" })).toBeNull();
      expect(useAgentSessionsStore.getState().recent[0].customTitle).toBeNull();
    });

    it("returns focus to the Rename button on the session page after saving or cancelling", async () => {
      useAgentSessionsStore.setState({ recent: [recent("a")] });
      const user = userEvent.setup();
      render(<AgentSessionPage sessionKey="a" />);
      await user.click(screen.getByRole("button", { name: "Rename session" }));
      await user.keyboard("Named{Enter}");
      expect(screen.getByRole("button", { name: "Rename session" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Rename session" }));
      await user.keyboard("{Escape}");
      expect(screen.getByRole("button", { name: "Rename session" })).toHaveFocus();
    });

    it("returns focus to the Rename button in the list after saving or cancelling", async () => {
      useAgentSessionsStore.setState({ recent: [recent("a")] });
      const user = userEvent.setup();
      render(<AgentSessionsPage />);
      await user.click(screen.getByRole("button", { name: "Rename Claude: Agent title a" }));
      await user.keyboard("Named{Enter}");
      expect(screen.getByRole("button", { name: "Rename Claude: Named" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Rename Claude: Named" }));
      await user.keyboard("{Escape}");
      expect(screen.getByRole("button", { name: "Rename Claude: Named" })).toHaveFocus();
    });

    it("opens the field when the command asks for it", async () => {
      useAgentSessionsStore.setState({ recent: [recent("a")] });
      render(<AgentSessionPage sessionKey="a" />);
      act(() => requestRenameAgentSession("a"));
      expect(await screen.findByRole("textbox", { name: "Session name" })).toHaveFocus();
      expect(useRunningAgentSessionsStore.getState().renameKey).toBe("a");
      await userEvent.setup().keyboard("{Escape}");
      expect(useRunningAgentSessionsStore.getState().renameKey).toBeNull();
    });

    it("renames on the All sessions page, in place of the title", async () => {
      useAgentSessionsStore.setState({ recent: [recent("a"), recent("b")] });
      const user = userEvent.setup();
      render(<AgentSessionsPage />);
      await user.click(screen.getByRole("button", { name: "Rename Claude: Agent title a" }));
      const field = screen.getByRole("textbox", { name: "Session name" });
      expect(field).toHaveValue("Agent title a");
      await user.keyboard("Renamed{Enter}");
      expect(
        useAgentSessionsStore.getState().recent.find((item) => item.key === "a")?.customTitle,
      ).toBe("Renamed");
      expect(screen.getByRole("button", { name: "Open Claude: Renamed" })).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Rename Claude: Agent title b" }));
      await user.keyboard("Dropped{Escape}");
      expect(
        screen.getByRole("button", { name: "Open Claude: Agent title b" }),
      ).toBeInTheDocument();
      expect(
        useAgentSessionsStore.getState().recent.find((item) => item.key === "b")?.customTitle,
      ).toBeNull();
    });
  });
});
