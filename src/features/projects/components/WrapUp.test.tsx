import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../agents/acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
}));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { toast } from "../../../shared/toast";
import { renderWithProviders } from "../../../test/utils";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { AgentSessionPage } from "../../agents/components/sessions/AgentSessionPage";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import {
  agentSessionOf,
  setAgentSessionDepsForTests,
  startAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import { AGENT_HANDLERS } from "../../commands/runtime/appCommands/agents";
import { WRAP_UP_PROJECT } from "../../commands/runtime/appCommands/agentCommandIds";
import { makeNote, makeProject } from "../__fixtures__/projects";
import { WRAP_UP_PROMPT } from "../state/handoffNote";
import { useProjectsStore } from "../state/useProjectsStore";
import { useWrapUpStore } from "../state/useWrapUpStore";

const PROFILE: AgentProgramProfile = {
  id: "p1",
  name: "Fake Agent",
  program: "fake-agent",
  resolvedProgram: "/usr/bin/fake-agent",
  args: ["acp"],
  defaultFolder: "/home/a/relay",
  presetId: null,
  agentId: "a1",
  token: "rimagent_wrap-up-0123456789abcdefghijklmnopqrstuvwx",
  addedAt: "2026-11-10T10:00:00.000Z",
};

const OLD_NOTE = makeNote("old", "2026-12-01T10:00:00.000Z", { next: "The old plan" });

/** Answers every prompt with `text` and then `stopReason`. */
function answer(text: string, stopReason = "end_turn") {
  agent.on("session/prompt", (_params, id) => {
    queueMicrotask(() => {
      if (text !== "") {
        agent.update("sess_1", {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text },
        });
      }
      agent.respond(id, { stopReason });
    });
    return undefined;
  });
}

/** Sends a prompt request's id to `held`, leaving the turn open. */
function holdPrompt(held: { id: number }) {
  agent.on("session/prompt", (_params, id) => {
    held.id = id;
    return undefined;
  });
}

/** The text of every prompt the agent was sent. */
function promptTexts(): string[] {
  return agent
    .requests("session/prompt")
    .map((request) => (request.params as { prompt: { text: string }[] }).prompt[0].text);
}

/** Starts a session, in the project `a` unless told otherwise, and shows its page once ready. */
async function openSession(projectId: string | null = "a") {
  const key = startAgentSession(PROFILE, "/home/a/relay", projectId);
  useShellStore.getState().setMainSurface({ kind: "agent-session", key });
  renderWithProviders(<AgentSessionPage sessionKey={key} />);
  const composer = await screen.findByRole("textbox", { name: "Prompt for Fake Agent" });
  await waitFor(() => expect(composer).toBeEnabled());
  return { key, composer, user: userEvent.setup() };
}

const panel = () => screen.getByRole("region", { name: "Handoff note" });
const field = (name: string) => within(panel()).getByRole("textbox", { name });
const notes = () => useProjectsStore.getState().projects[0].local.notes;

describe("Wrap up in a project session", () => {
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
    useAgentProgramsStore.setState({ profiles: [PROFILE] });
    useProjectsStore.setState({
      projects: [makeProject("a", "Relay", {}, { notes: [OLD_NOTE] })],
      lastOpenedId: null,
    });
    useShellStore.getState().reset();
    useShellStore.getState().setShellWidth("wide");
    vi.spyOn(toast, "success");
  });

  afterEach(async () => {
    await act(() => stopAllAgentSessions());
    useWrapUpStore.setState({ wrapUps: {} });
    useAgentSessionsStore.setState({ recent: [] });
    useAgentProgramsStore.setState({ profiles: [] });
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
    useShellStore.getState().reset();
    useShellStore.getState().setShellWidth("wide");
    setAgentSessionDepsForTests({});
    vi.restoreAllMocks();
  });

  it("sends the request and fills the draft from a labelled answer", async () => {
    answer("Here it is.\n**Done:** Fixed the race.\n**Open:** #384\n**Next:** Reproduce it.");
    const { user } = await openSession();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    await waitFor(() => expect(field("Done")).toHaveValue("Fixed the race."));
    expect(field("Open")).toHaveValue("#384");
    expect(field("Next")).toHaveValue("Reproduce it.");
    expect(promptTexts()).toEqual([WRAP_UP_PROMPT]);
    expect(within(panel()).getByRole("heading", { name: "Handoff note" })).toBeInTheDocument();
    expect(within(panel()).getByText("Kept on this device. Only you can see it.")).toBeVisible();
    expect(
      within(panel()).getByRole("checkbox", { name: "Stop the session after saving" }),
    ).toBeChecked();
    expect(notes()).toEqual([OLD_NOTE]);
  });

  it("puts an unlabelled answer whole in Done", async () => {
    answer("I fixed the race and left #384 open.");
    const { user } = await openSession();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    await waitFor(() => expect(field("Done")).toHaveValue("I fixed the race and left #384 open."));
    expect(field("Open")).toHaveValue("");
    expect(field("Next")).toHaveValue("");
  });

  it("waits for the agent with the fields off, and says when it gave no answer", async () => {
    const held = { id: -1 };
    holdPrompt(held);
    const { user } = await openSession();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    expect(await within(panel()).findByText("Waiting for Fake Agent…")).toBeInTheDocument();
    expect(field("Done")).toBeDisabled();
    expect(within(panel()).getByRole("button", { name: "Save note" })).toBeDisabled();
    const wrapUp = screen.getByRole("button", { name: "Wrap up" });
    expect(wrapUp).toBeDisabled();
    expect(wrapUp).toHaveAttribute("title", "Wait until Fake Agent is done");
    act(() => agent.fail(held.id, -32603, "model overloaded"));
    expect(
      await within(panel()).findByText(
        "Fake Agent didn't answer. Write the note yourself, or try Wrap up again.",
      ),
    ).toBeInTheDocument();
    expect(field("Done")).toBeEnabled();
    expect(field("Done")).toHaveValue("");
  });

  it("saves the note and stops the session", async () => {
    answer("Done: Fixed it\nNext: Ship it");
    const { key, user } = await openSession();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    await waitFor(() => expect(field("Done")).toHaveValue("Fixed it"));
    await user.type(field("Open"), "Docs");
    await user.click(within(panel()).getByRole("button", { name: "Save note" }));
    expect(notes()).toHaveLength(2);
    expect(notes()[0]).toMatchObject({
      done: "Fixed it",
      open: "Docs",
      next: "Ship it",
      sessionKey: key,
    });
    expect(toast.success).toHaveBeenCalledWith("Note saved to Relay");
    expect(screen.queryByRole("region", { name: "Handoff note" })).toBeNull();
    await waitFor(() => expect(agentSessionOf(key)?.status).toBe("ended"));
    expect(agent.stopAgentRun).toHaveBeenCalled();
  });

  it("saves the note and keeps the session running when the box is cleared", async () => {
    answer("Done: Fixed it");
    const { key, user } = await openSession();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    await waitFor(() => expect(field("Done")).toHaveValue("Fixed it"));
    await user.click(
      within(panel()).getByRole("checkbox", { name: "Stop the session after saving" }),
    );
    await user.click(within(panel()).getByRole("button", { name: "Save note" }));
    expect(notes()[0].done).toBe("Fixed it");
    expect(agentSessionOf(key)?.status).toBe("ready");
    expect(agent.stopAgentRun).not.toHaveBeenCalled();
  });

  it("saves nothing on Discard, the previous note staying", async () => {
    answer("Done: Fixed it");
    const { key, user } = await openSession();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    await waitFor(() => expect(field("Done")).toHaveValue("Fixed it"));
    await user.click(within(panel()).getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("region", { name: "Handoff note" })).toBeNull();
    expect(notes()).toEqual([OLD_NOTE]);
    expect(agentSessionOf(key)?.status).toBe("ready");
  });

  it("offers no Wrap up in a session outside projects", async () => {
    await openSession(null);
    expect(screen.queryByRole("button", { name: "Wrap up" })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });

  it("opens over the transcript in a narrower window, and Wrap up opens a closed draft again", async () => {
    answer("Done: Fixed it");
    act(() => useShellStore.getState().setShellWidth("medium"));
    const { user } = await openSession();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    await waitFor(() => expect(field("Done")).toHaveValue("Fixed it"));
    expect(panel()).toHaveClass("absolute");
    await user.type(field("Open"), "Docs");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Handoff note" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Wrap up" }));
    expect(field("Open")).toHaveValue("Docs");
    expect(promptTexts()).toHaveLength(1);
  });

  describe("agents.wrap_up_project", () => {
    it("fills the composer and sends nothing; sending it unchanged opens the draft", async () => {
      answer("Done: From the command");
      const { composer, user } = await openSession();
      await act(() => AGENT_HANDLERS[WRAP_UP_PROJECT](undefined, undefined));
      expect(composer).toHaveValue(WRAP_UP_PROMPT);
      expect(composer).toHaveFocus();
      expect(promptTexts()).toEqual([]);
      expect(useRunningAgentSessionsStore.getState().fillComposer).toEqual({});
      await user.type(composer, "{Enter}");
      await waitFor(() => expect(field("Done")).toHaveValue("From the command"));
      expect(promptTexts()).toEqual([WRAP_UP_PROMPT]);
    });

    it("sends a changed request as an ordinary prompt", async () => {
      answer("Done: Not a note");
      const { composer, user } = await openSession();
      await act(() => AGENT_HANDLERS[WRAP_UP_PROJECT](undefined, undefined));
      await user.type(composer, " Thanks.{Enter}");
      await waitFor(() => expect(promptTexts()).toHaveLength(1));
      await waitFor(() => expect(composer).toBeEnabled());
      expect(screen.queryByRole("region", { name: "Handoff note" })).toBeNull();
    });
  });
});
