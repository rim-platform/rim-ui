import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeEventModule,
);
vi.mock("../../windows/components/ChatWindow", () => ({
  ChatWindow: ({
    workspaceId,
    conversationId,
  }: {
    workspaceId: string;
    conversationId: string;
  }) => (
    <LeadStrip workspaceId={workspaceId} conversationId={conversationId} rootMessageId={null} />
  ),
}));
vi.mock("../components/sessions/AgentSessionWindow", () => ({ AgentSessionWindow: () => null }));
const shell = vi.hoisted(() => ({ show: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../../desktop-shell/api/desktopShell", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../desktop-shell/api/desktopShell")>()),
  desktopShowWindow: shell.show,
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));

import { lockVault, unlockVault } from "../../../core/accountVault/accountVault";
import { useShellStore } from "../../../shell/state/useShellStore";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "../../../core/query/queryClient";
import { activeWindowId } from "../../../shared/utils/appWindows";
import { asked } from "../../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  goToWindow,
  openedSmallWindow,
  resetSmallWindows,
} from "../../../test/fakeSmallWindows";
import { SmallWindowsHost } from "../../windows/components/SmallWindowsHost";
import { openSmallWindow } from "../../windows/runtime/smallWindows";
import { useSmallWindowsStore } from "../../windows/state/useSmallWindowsStore";
import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import {
  agentSessionOf,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { makeProfile, makeTeam } from "./__fixtures__/leadBox";
import { LeadStrip } from "./LeadStrip";
import { setLeadOrigin, useLeadOriginsStore } from "./useLeadOriginsStore";

const ALICE = { endpoint: "http://localhost:8080/api", principalId: "rimp1_alice" };
const PERMISSION = {
  toolCall: { toolCallId: "t", title: "rm -rf secrets" },
  options: [{ optionId: "ok", name: "Allow", kind: "allow_once" }],
};
let prompts: number[] = [];
let sessions = 0;
/** The run of the fake agent each lead talks to, by session key. */
let runs: Record<string, string> = {};

/** Starts a lead named `title` from the channel, or from a thread of it. */
async function start(title: string, rootMessageId: string | null = null, channel = "conv-1") {
  const key = startAgentSession(makeProfile("p1", "Fake"), "/home/a/relay", "relay", title, {
    team: { role: "lead", teamId: "t1", folder: null },
  });
  setLeadOrigin(key, { workspaceId: "ws-1", conversationId: channel, rootMessageId });
  await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
  runs[key] = agent.runId;
  return key;
}

/** Gives the lead a prompt whose turn goes on, and returns what ends that turn. */
async function work(key: string) {
  const before = prompts.length;
  act(() => void agentSessionOf(key)!.prompt("Go"));
  await vi.waitFor(() => expect(prompts).toHaveLength(before + 1));
  const id = prompts[before];
  return () => act(async () => agent.respond(id, { stopReason: "end_turn" }, runs[key]));
}

/** Makes the working lead ask for a permission. */
async function ask(key: string, id = 90) {
  const { sessionId } = agentSessionOf(key)!.getSnapshot();
  await act(async () =>
    agent.emit(
      {
        jsonrpc: "2.0",
        id,
        method: "session/request_permission",
        params: { sessionId, ...PERMISSION },
      },
      runs[key],
    ),
  );
  expect(agentSessionOf(key)?.status).toBe("waiting");
}

/** Gives the person's answer to what the lead asks. */
function allow(key: string) {
  const session = agentSessionOf(key)!;
  const [{ requestId }] = session.getSnapshot().pendingPermissions;
  act(() => session.answerPermission(requestId, { outcome: "selected", optionId: "ok" }));
}

const strip = (rootMessageId: string | null = null, conversationId = "conv-1") => (
  <LeadStrip workspaceId="ws-1" conversationId={conversationId} rootMessageId={rootMessageId} />
);
const group = () => screen.queryByRole("group", { name: "Leads from here" });
const row = (title: string) => screen.getByTitle(title).closest("li")!;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  lockVault();
  await unlockVault(ALICE, new Uint8Array(32).fill(1));
  prompts = [];
  sessions = 0;
  runs = {};
  agent.reset();
  agent.separateRuns = true;
  agent
    .on("initialize", () => helloAnswer())
    .on("session/new", () => ({ sessionId: `sess_${(sessions += 1)}` }))
    .on("session/prompt", (_params, id) => void prompts.push(id));
  setAgentSessionDepsForTests({
    bridgeStatus: () =>
      Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
  });
  useProjectsStore.setState({
    projects: [
      makeProject(
        "relay",
        "Relay",
        {},
        { teams: { on: true, teams: [makeTeam("t1", "Backend")] } },
      ),
    ],
  });
});

afterEach(async () => {
  await act(async () => {
    await stopAllAgentSessions();
    useAgentSessionsStore.setState({ recent: [] });
    useProjectsStore.setState({ projects: [] });
    useShellStore.getState().reset();
  });
  setAgentSessionDepsForTests({});
});

describe("the strip of leads", () => {
  it("lists a channel's leads with its threads', and a thread's alone", async () => {
    await start("Sync");
    await start("Oauth", "root-1");
    await start("Elsewhere", null, "conv-2");
    const { rerender } = render(strip());
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(row("Sync")).toHaveTextContent("SyncBackendReadyOpen");
    rerender(strip("root-1"));
    expect(screen.getAllByRole("listitem")).toEqual([row("Oauth")]);
    rerender(strip("root-2"));
    expect(group()).toBeNull();
  });

  it("says what each lead does and opens it", async () => {
    const key = await start("Sync");
    render(strip());
    const finish = await work(key);
    expect(row("Sync")).toHaveTextContent("Working");
    await ask(key);
    expect(row("Sync")).toHaveTextContent("Waits for you");
    expect(group()).not.toHaveTextContent("rm -rf");
    await userEvent.setup().click(screen.getByRole("button", { name: "Answer Sync" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key });
    allow(key);
    await finish();
    expect(row("Sync")).toHaveTextContent("Done");
    expect(screen.getByRole("button", { name: "Open Sync" })).toBeInTheDocument();
  });

  it("leads from a chat's own window to the session's place", async () => {
    const key = await start("Sync");
    allowSmallWindows();
    render(
      <QueryClientProvider client={queryClient}>
        <SmallWindowsHost />
      </QueryClientProvider>,
    );
    const session = { kind: "agent-session", key } as const;
    act(
      () => void openSmallWindow({ kind: "chat", workspaceId: "ws-1", conversationId: "conv-1" }),
    );
    const chat = await openedSmallWindow();
    const open = () => {
      goToWindow(chat.win);
      const { body } = chat.win.document;
      fireEvent.click(within(body).getByRole("button", { name: "Open Sync" }));
    };
    open();
    expect(useShellStore.getState().mainSurface).toEqual(session);
    expect(activeWindowId()).toBeNull();
    expect(shell.show).toHaveBeenCalledTimes(1);

    act(() => void openSmallWindow(session));
    const { id } = useSmallWindowsStore.getState().windows[1];
    await vi.waitFor(() => expect(asked).toContain(`${id} setFocus`));
    asked.length = 0;
    open();
    await vi.waitFor(() => expect(asked).toContain(`${id} setFocus`));
    expect(shell.show).toHaveBeenCalledTimes(1);
    resetSmallWindows();
    vi.mocked(window.open).mockRestore();
  });

  it("says once that a lead began to wait, in a channel and its thread shown together", async () => {
    const key = await start("Sync", "root-1");
    render(
      <>
        {strip()}
        {strip("root-1")}
      </>,
    );
    const said = () => screen.getAllByRole("status").map((region) => region.textContent);
    expect(said()).toEqual(["", ""]);
    const finish = await work(key);
    await ask(key);
    expect(said().filter((text) => text !== "")).toEqual(["Sync waits for you."]);
    allow(key);
    expect(said()).toEqual(["", ""]);
    await ask(key, 91);
    expect(said().filter((text) => text !== "")).toEqual(["Sync waits for you."]);
    allow(key);
    await finish();
  });

  it("does not say that a lead waits which waited before it was shown", async () => {
    const key = await start("Sync");
    await work(key);
    await ask(key);
    render(strip());
    expect(screen.getByRole("status")).toHaveTextContent("");
    expect(row("Sync")).toHaveTextContent("Waits for you");
  });

  it("folds more than two into one line", async () => {
    const key = await start("Sync");
    await start("Oauth");
    await start("Docs");
    await work(key);
    await ask(key);
    render(strip());
    const fold = screen.getByRole("button", { name: "3 leads from here, 1 waits for you" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).toBeNull();
    await userEvent.setup().click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "true");
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(3);
  });

  it("goes when the lead ends, and keeps a failed one until it is dismissed", async () => {
    const ended = await start("Sync");
    const failed = await start("Oauth");
    render(strip());
    await act(() => stopAgentSession(ended));
    expect(screen.queryByTitle("Sync")).toBeNull();
    await act(async () => agent.exit({ code: 1 }, runs[failed]));
    expect(row("Oauth")).toHaveTextContent("Failed");
    await userEvent.setup().click(screen.getByRole("button", { name: "Dismiss Oauth" }));
    expect(group()).toBeNull();
    expect(Object.keys(useLeadOriginsStore.getState().origins)).toEqual([ended]);
  });

  it("is gone once the account locks", async () => {
    await start("Sync");
    render(strip());
    expect(group()).toBeInTheDocument();
    await act(async () => lockVault());
    expect(group()).toBeNull();
    expect(useLeadOriginsStore.getState().origins).toEqual({});
  });
});
