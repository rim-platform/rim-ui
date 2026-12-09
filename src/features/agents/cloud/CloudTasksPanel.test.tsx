import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
const opener = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock("../../../shared/ui/contextMenu/menuActions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../shared/ui/contextMenu/menuActions")>()),
  openExternalUrl: opener.openExternalUrl,
}));
const click = vi.hoisted(() => ({ runCommandFromClick: vi.fn() }));
vi.mock("../../commands/runtime/runFromClick", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../commands/runtime/runFromClick")>()),
  runCommandFromClick: click.runCommandFromClick,
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { AgentSessionsPage } from "../components/sessions/AgentSessionsPage";
import { useCloudTasksStore, type CloudTask, type CloudTaskState } from "./useCloudTasksStore";

function task(id: string, state: CloudTaskState, extra: Partial<CloudTask> = {}): CloudTask {
  return {
    key: `github:${id}`,
    provider: "github",
    agentLabel: "GitHub Copilot",
    owner: "acme",
    repo: "app",
    routineId: null,
    taskId: id,
    link: `https://github.com/acme/app/tasks/${id}`,
    firstLine: `Task ${id}`,
    channel: { workspaceId: "ws-1", conversationId: "c-1", name: "backend" },
    createdAt: `2026-12-09T10:0${id.length % 10}:00Z`,
    updatedAt: new Date().toISOString(),
    state,
    pullRequestOpened: false,
    errorMessage: null,
    ...extra,
  };
}

function cloudTab() {
  useShellStore.getState().setMainSurface({ kind: "agent-sessions", tab: "cloud" });
  return render(<AgentSessionsPage />);
}

beforeEach(() => {
  platform.current = "desktop";
});

afterEach(() => {
  useCloudTasksStore.setState({ tasks: [], targetByChannel: {} });
  useShellStore.getState().reset();
  vi.clearAllMocks();
});

describe("the Cloud tab", () => {
  it("switches tabs with the mouse and the arrow keys, through the page's surface", async () => {
    useCloudTasksStore.getState().upsert(task("1", "queued"));
    useShellStore.getState().setMainSurface({ kind: "agent-sessions" });
    render(<AgentSessionsPage />);
    const local = screen.getByRole("tab", { name: /On this computer/ });
    const cloud = screen.getByRole("tab", { name: /Cloud/ });
    expect(local).toHaveAttribute("aria-selected", "true");
    expect(cloud).toHaveTextContent("1");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Agents RIM started on this computer");

    const u = userEvent.setup();
    await u.click(cloud);
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions", tab: "cloud" });
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Tasks you handed to agents");

    cloud.focus();
    await u.keyboard("{ArrowRight}");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-sessions", tab: "local" });
    expect(screen.getByRole("tab", { name: /On this computer/ })).toHaveFocus();
    await u.keyboard("{End}");
    expect(screen.getByRole("tab", { name: /Cloud/ })).toHaveAttribute("aria-selected", "true");
  });

  it("shows no tabs on the web", () => {
    platform.current = "web";
    render(<AgentSessionsPage />);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("shows each state's pill, the active ones first", () => {
    const store = useCloudTasksStore.getState();
    store.upsert(task("1", "queued"));
    store.upsert(task("22", "in_progress"));
    store.upsert(task("333", "waiting_for_user"));
    store.upsert(task("4444", "completed", { pullRequestOpened: true }));
    store.upsert(task("55555", "completed"));
    store.upsert(task("666666", "idle"));
    store.upsert(task("7777777", "failed", { errorMessage: "Tests failed" }));
    store.upsert(task("88888888", "timed_out"));
    store.upsert(task("999999999", "cancelled"));
    store.upsert(
      task("c", "started", {
        key: "claude:c",
        provider: "claude",
        owner: null,
        repo: null,
        agentLabel: "Claude Code · Triage",
        link: "https://claude.ai/code/c",
      }),
    );
    store.upsert(task("u", "unknown", { key: "github:u" }));
    cloudTab();
    const active = screen.getByRole("region", { name: "Active" });
    expect(within(active).getAllByRole("listitem")).toHaveLength(3);
    expect(active).toHaveTextContent("Working");
    expect(active).toHaveTextContent("Waiting for you");
    const earlier = screen.getByRole("region", { name: "Earlier" });
    for (const label of [
      "Done · PR opened",
      "Idle",
      "Failed",
      "Timed out",
      "Cancelled",
      "Started",
      "Unknown",
    ]) {
      expect(within(earlier).getByText(label)).toBeInTheDocument();
    }
    expect(within(earlier).getByText("Done")).toBeInTheDocument();
    expect(within(earlier).getByText("Tests failed")).toHaveClass("text-rim-danger");
    expect(within(earlier).getByText("Progress is on claude.ai")).toBeInTheDocument();
    expect(within(earlier).getAllByText("acme/app").length).toBeGreaterThan(0);
  });

  it("opens a task at its provider and removes it from the list", async () => {
    const store = useCloudTasksStore.getState();
    store.upsert(task("1", "queued"));
    store.upsert(
      task("c", "started", {
        key: "claude:c",
        provider: "claude",
        owner: null,
        repo: null,
        link: "https://claude.ai/code/c",
        firstLine: "Find the flake",
      }),
    );
    cloudTab();
    const u = userEvent.setup();
    await u.click(screen.getByRole("button", { name: "Open on GitHub ↗" }));
    expect(opener.openExternalUrl).toHaveBeenCalledWith("https://github.com/acme/app/tasks/1");
    await u.click(screen.getByRole("button", { name: "Open on claude.ai ↗" }));
    expect(opener.openExternalUrl).toHaveBeenCalledWith("https://claude.ai/code/c");
    await u.click(screen.getByRole("button", { name: "Remove Find the flake from this list" }));
    expect(useCloudTasksStore.getState().tasks.map((item) => item.key)).toEqual(["github:1"]);
  });

  it("says there are none yet and offers a new task", async () => {
    cloudTab();
    expect(screen.getByText("No cloud tasks yet.")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "New task…" }));
    expect(click.runCommandFromClick).toHaveBeenCalledWith("agents.new_cloud_task");
  });
});
