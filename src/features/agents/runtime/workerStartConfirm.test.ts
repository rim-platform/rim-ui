import { afterEach, describe, expect, it, vi } from "vitest";

const askPerson = vi.hoisted(() => vi.fn());
vi.mock("./appAgentChanges", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./appAgentChanges")>()),
  askPerson,
}));
const startWorker = vi.hoisted(() => vi.fn());
vi.mock("../../projects/runtime/agentTeam", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../projects/runtime/agentTeam")>()),
  startWorker,
}));

import { CommandSensitivity } from "../../../core/graphql/generated/schema-types";
import {
  useConfirmationModalStore,
  type ConfirmationRequest,
} from "../../agent/state/confirmationModalStore";
import type { WorkerStartConfirmation } from "../../projects/runtime/agentTeam";
import type { ConnectedAgent } from "../state/useConnectedAgentsStore";
import { bridgeLeadTeam } from "./useAgentBridge";
import { confirmWorkerStart, WORKER_CONFIRM_MS } from "./workerStartConfirm";

const REQUEST: WorkerStartConfirmation = {
  projectId: "relay",
  teamName: "Frontend",
  leadName: "Claude Code, Frontend lead in Relay",
  leadTitle: "Message search",
  running: 3,
  maxWorkers: 3,
  programName: "Gemini",
  model: null,
  task: "Make the build pass.\nThen run the tests.",
  name: "Fix build",
  branch: "rim/frontend-fix-build-abc123",
  repos: null,
  from: null,
};

const NOW = Date.parse("2026-12-17T10:00:00.000Z");

/** A signal of a start that is not cancelled. */
const OPEN = new AbortController().signal;

describe("confirming a worker start", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("asks the person with the team, program, model, branch, folder and whole task", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    askPerson.mockResolvedValue("approved");
    await confirmWorkerStart(REQUEST, OPEN);
    expect(askPerson).toHaveBeenCalledTimes(1);
    const asked = askPerson.mock.calls[0][0];
    expect(asked).toEqual({
      initiator: "agent",
      commandId: "rim_start_worker",
      toolName: "start a worker",
      args: {},
      sensitivity: CommandSensitivity.MUTATING,
      verb: null,
      description: "Start a worker outside the team's allowance",
      token: expect.any(String),
      argsHash: "",
      expiresAt: new Date(NOW + WORKER_CONFIRM_MS).toISOString(),
      outsideAgent: {
        name: "Claude Code, Frontend lead in Relay",
        target: [
          { label: "Team", value: "Frontend" },
          { label: "Lead", value: "Message search" },
          { label: "Running now", value: "3 of 3 workers of this lead" },
          { label: "Program", value: "Gemini" },
          { label: "Model", value: "Gemini's own default" },
          { label: "Branch", value: "rim/frontend-fix-build-abc123" },
          {
            label: "Folder",
            value: "A new git worktree next to the project's folder, from the last commit",
          },
        ],
        text: "Make the build pass.\nThen run the tests.",
      },
    });
    expect(asked.token).not.toBe("");
  });

  it("names the repositories the lead chose, and the folder as worktrees of them", async () => {
    askPerson.mockResolvedValue("approved");
    await confirmWorkerStart({ ...REQUEST, repos: ["rim-ui", "rim-server"] }, OPEN);
    expect(askPerson.mock.calls[0][0].outsideAgent.target.slice(5)).toEqual([
      { label: "Branch", value: "rim/frontend-fix-build-abc123" },
      { label: "Repositories", value: "rim-ui, rim-server" },
      {
        label: "Folder",
        value:
          "New git worktrees of the named repositories, next to the project's folder, from the last commit",
      },
    ]);
  });

  it("names the lead's branch the worker starts from", async () => {
    askPerson.mockResolvedValue("approved");
    const from = "rim/frontend-message-search-k3f9ab";
    await confirmWorkerStart({ ...REQUEST, from }, OPEN);
    await confirmWorkerStart({ ...REQUEST, from, repos: ["rim-ui"] }, OPEN);
    const folders = askPerson.mock.calls.map(
      ([asked]) =>
        asked.outsideAgent.target.find((row: { label: string }) => row.label === "Folder").value,
    );
    expect(folders).toEqual([
      `A new git worktree next to the project's folder, from the last commit on ${from}`,
      `New git worktrees of the named repositories, next to the project's folder, from the last commit on ${from}`,
    ]);
  });

  it("names the model when the lead chose one", async () => {
    askPerson.mockResolvedValue("approved");
    await confirmWorkerStart({ ...REQUEST, model: "gemini-2.5-pro" }, OPEN);
    expect(askPerson.mock.calls[0][0].outsideAgent.target[4]).toEqual({
      label: "Model",
      value: "gemini-2.5-pro",
    });
  });

  it("answers approved, busy and discarded as the person did", async () => {
    askPerson.mockResolvedValueOnce("approved");
    expect(await confirmWorkerStart(REQUEST, OPEN)).toBe("approved");
    askPerson.mockResolvedValueOnce("busy");
    expect(await confirmWorkerStart(REQUEST, OPEN)).toBe("busy");
    askPerson.mockResolvedValueOnce("discarded");
    expect(await confirmWorkerStart(REQUEST, OPEN)).toBe("discarded");
  });

  it("answers expired when the dialog ended after the time ran out", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    askPerson.mockImplementation(() => {
      vi.setSystemTime(NOW + WORKER_CONFIRM_MS);
      return Promise.resolve("discarded");
    });
    expect(await confirmWorkerStart(REQUEST, OPEN)).toBe("expired");
  });

  it("closes the open dialog as discarded when the start is cancelled", async () => {
    askPerson.mockImplementation(async (request: ConfirmationRequest) => {
      const decision = useConfirmationModalStore.getState().openIfFree(request);
      if (decision === null) return "busy";
      return (await decision).approved ? "approved" : "discarded";
    });
    const controller = new AbortController();
    const answer = confirmWorkerStart(REQUEST, controller.signal);
    expect(useConfirmationModalStore.getState().request?.commandId).toBe("rim_start_worker");
    controller.abort();
    expect(await answer).toBe("discarded");
    expect(useConfirmationModalStore.getState().request).toBeNull();
  });

  it("answers discarded without asking when the start was already cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await confirmWorkerStart(REQUEST, controller.signal)).toBe("discarded");
    expect(askPerson).not.toHaveBeenCalled();
  });

  it("is what the bridge's lead tools start workers with", async () => {
    startWorker.mockResolvedValue({ ok: false, message: "No." });
    const lead = { id: "lead", leadOf: "t-front", projectId: "relay" } as ConnectedAgent;
    await bridgeLeadTeam().startWorker(lead, {
      program: "p-gemini",
      name: "Fix build",
      task: "Make the build pass.",
    });
    expect(startWorker).toHaveBeenCalledWith(
      lead,
      { program: "p-gemini", name: "Fix build", task: "Make the build pass." },
      { confirm: confirmWorkerStart },
    );
  });
});
