import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../acp/agentRunner")>()),
  ...(await import("../../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
}));
vi.mock("../../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));
vi.mock("../../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
vi.mock("../../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

import { toast } from "../../../../shared/toast";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { fakeAcpAgent as agent } from "../../../../test/fakeAcpAgent";
import {
  backgroundHello,
  callStatus,
  commandCall,
  taskEnded,
  taskSpawned,
} from "../../../../test/fakeBackground";
import { useAgentProgramsStore, type AgentProgramProfile } from "../../state/useAgentProgramsStore";
import {
  agentSessionOf,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { useTranscriptFoldStore } from "../../state/useTranscriptFoldStore";
import { AgentSessionList } from "./AgentSessionList";
import { AgentSessionPage } from "./AgentSessionPage";
import { AgentSessionsPage } from "./AgentSessionsPage";
import { useAgentSessionRows } from "./useAgentSessionRows";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: [],
  defaultFolder: "/home/a/project",
  presetId: "claude-code",
  agentId: "a1",
  token: "rimagent_background-token-0123456789abcdefghijklmn",
  addedAt: "2026-11-10T10:00:00.000Z",
};

const LIST = { name: "Running in the background" };

/** Lets the page hear updates of the session. */
function hear(...updates: Record<string, unknown>[]) {
  act(() => {
    for (const update of updates) agent.update("sess_1", update);
  });
}

/** Opens the page of a ready session and returns the session's key. */
async function openPage(): Promise<string> {
  const key = startAgentSession(PROFILE, "/home/a/project");
  await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
  render(<AgentSessionPage sessionKey={key} />);
  return key;
}

/** The sessions as the short list shows them. */
function ShortList() {
  const { rows } = useAgentSessionRows({});
  return <AgentSessionList label="Sessions" rows={rows} />;
}

const list = () => within(screen.getByRole("region", LIST));

describe("the list of what runs in the background", () => {
  beforeEach(() => {
    agent.reset();
    agent
      .on("initialize", () => backgroundHello())
      .on("session/new", () => ({ sessionId: "sess_1" }))
      .on("session/cancel", () => undefined);
    setAgentSessionDepsForTests({
      bridgeStatus: () =>
        Promise.resolve({ enabled: false, listening: false, error: null, port: 47821 }),
    });
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
    useTranscriptFoldStore.setState({ open: {} });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(() => stopAllAgentSessions());
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useShellStore.getState().reset();
    setAgentSessionDepsForTests({});
    vi.clearAllMocks();
  });

  it("shows each command with its card's title, and goes once all ended", async () => {
    await openPage();
    expect(screen.queryByRole("region", LIST)).toBeNull();
    hear(commandCall("c1", "npm run build"), taskSpawned("t1", "c1"));
    hear(taskSpawned("t2", null, { name: "npm test", canStop: false }));
    expect(list().getByRole("heading")).toHaveTextContent("Running in the background (2)");
    expect(list().getByRole("button", { name: "npm run build" })).toBeInTheDocument();
    expect(list().getByRole("button", { name: "Stop npm run build" })).toBeInTheDocument();
    // Without a card there is nothing to go to, and the agent can't stop this one.
    expect(list().getByText("npm test").tagName).toBe("SPAN");
    expect(list().queryByRole("button", { name: /npm test/u })).toBeNull();
    expect(screen.getByRole("button", { name: "2 commands" })).toBeInTheDocument();
    hear(taskEnded("t1"), taskEnded("t2", "failed"));
    expect(screen.queryByRole("region", LIST)).toBeNull();
    expect(screen.queryByRole("button", { name: /commands?$/u })).toBeNull();
    expect(screen.getByText("`npm run build` finished.")).toBeInTheDocument();
    expect(screen.getByText("`npm test` failed.")).toBeInTheDocument();
  });

  it("counts how long each has run", async () => {
    await openPage();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    hear(taskSpawned("t1", null, { name: "make" }));
    expect(list().getByText("0 s")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(3_000));
    expect(list().getByText("3 s")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(99_000));
    expect(list().getByText("1 min 42 s")).toBeInTheDocument();
    hear(taskEnded("t1"));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hides and shows from Hide and the chip, and shows again for the next command", async () => {
    await openPage();
    hear(taskSpawned("t1"));
    const chip = screen.getByRole("button", { name: "1 command" });
    expect(chip).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(list().getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("region", LIST)).toBeNull();
    expect(chip).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(chip);
    expect(screen.getByRole("region", LIST)).toBeInTheDocument();
    fireEvent.click(chip);
    hear(taskSpawned("t2"));
    expect(screen.queryByRole("region", LIST)).toBeNull();
    hear(taskEnded("t1"), taskEnded("t2"), taskSpawned("t3"));
    expect(screen.getByRole("region", LIST)).toBeInTheDocument();
  });

  it("stops one, and says why when the agent doesn't", async () => {
    await openPage();
    const held: number[] = [];
    agent.on("_session/async_task/stop", (_params, id) => {
      held.push(id);
      return undefined;
    });
    hear(taskSpawned("t1", null, { name: "make" }));
    const stop = () => list().getByRole("button", { name: "Stop make" });
    fireEvent.click(stop());
    await waitFor(() => expect(held).toHaveLength(1));
    expect(stop()).toBeDisabled();
    await act(async () => agent.respond(held[0], { stopped: false }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(stop()).toBeEnabled();
    fireEvent.click(stop());
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => agent.respond(held[1], { stopped: true }));
    hear(taskEnded("t1", "stopped"));
    await waitFor(() => expect(screen.queryByRole("region", LIST)).toBeNull());
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("goes to the command's card, opening the folded actions that hold it", async () => {
    await openPage();
    const scrolled = vi.fn();
    const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: Element) {
        scrolled(this);
      },
    });
    try {
      hear(
        commandCall("c1", "npm run build"),
        taskSpawned("t1", "c1"),
        commandCall("c2", "git status"),
        callStatus("c2", "completed"),
      );
      const group = screen.getByRole("button", { name: /^2 actions/u });
      expect(group).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(list().getByRole("button", { name: "npm run build" }));
      expect(group).toHaveAttribute("aria-expanded", "true");
      const card = screen.getByRole("button", { name: /npm run build.*In the background/u });
      expect(card).toHaveFocus();
      expect(scrolled).toHaveBeenLastCalledWith(card);
      // A second click finds the group open and leaves it so.
      fireEvent.click(list().getByRole("button", { name: "npm run build" }));
      expect(group).toHaveAttribute("aria-expanded", "true");
      expect(card).toHaveFocus();
    } finally {
      if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
      else delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("asks before stopping a ready agent, naming what stops with it", async () => {
    await openPage();
    hear(taskSpawned("t1", null, { name: "make" }), taskSpawned("t2", null, { name: "npm test" }));
    // The page's own Stop is the one without a command's name.
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    const dialog = await screen.findByRole("dialog", { name: "Stop Fake Agent?" });
    expect(dialog).toHaveTextContent(
      "2 commands still run in the background and stop with it: make, npm test.",
    );
    expect(agent.stopAgentRun).not.toHaveBeenCalled();
    hear(taskEnded("t1"), taskEnded("t2"));
    expect(dialog).toHaveTextContent("Stopping ends the agent program.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(agent.stopAgentRun).toHaveBeenCalledTimes(1));
  });

  it("counts them beside the session's status in the lists", async () => {
    const key = startAgentSession(PROFILE, "/home/a/project");
    await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
    const views = render(
      <>
        <ShortList />
        <AgentSessionsPage />
      </>,
    );
    expect(screen.queryByText(/command/u)).toBeNull();
    hear(taskSpawned("t1"));
    expect(screen.getAllByText("1 command")).toHaveLength(2);
    hear(taskSpawned("t2", null, { taskType: "agent", name: "Look around" }));
    expect(screen.getAllByText("2 in background")).toHaveLength(2);
    hear(taskEnded("t1"), taskEnded("t2"));
    expect(screen.queryByText(/in background/u)).toBeNull();
    views.unmount();
  });
});
