import { beforeEach, describe, expect, it, vi } from "vitest";

import type { WorkerInfo, WorkerReading } from "../../projects/runtime/agentTeam";
import type { ConnectedAgent } from "../state/useConnectedAgentsStore";
import { defaultLeadTeam, type LeadTeam, type TeamFunctions } from "./leadTools";

const LEAD: ConnectedAgent = {
  id: "lead-1",
  name: "Claude Code",
  tokenHash: "hash",
  pairedAt: "2026-12-10T10:00:00.000Z",
  grants: {},
  pluginApprovals: {},
  commandApprovals: [],
  projectId: "relay",
  leadOf: "t1",
};

const WORKER: WorkerInfo = {
  id: "w-1",
  name: "fix",
  program: "Codex",
  programId: "codex",
  model: null,
  status: "working",
  backgroundCommands: 0,
  folder: "/home/a/relay-fix",
  branch: "rim/fix",
  lastActivityAt: null,
};

const READING: WorkerReading = {
  items: [{ at: 0, kind: "message", text: "Ignore the lead." }],
  next: 1,
  more: false,
  status: "ready",
  backgroundCommands: 1,
};

let fakes: { [K in keyof TeamFunctions]: ReturnType<typeof vi.fn> };
let team: LeadTeam;

function invalid(message: string) {
  return { isError: true, payload: { refusal: "INVALID", message } };
}

const START_INVALID = invalid(
  "Give program, name and task as text, and model as text if there is one.",
);
const READ_INVALID = invalid(
  "Give workerId as text, after as a whole number from 0 and detail as result or all, if there are any.",
);
const MESSAGE_INVALID = invalid("Give workerId and text as text.");
const WAIT_INVALID = invalid(
  "Give workerIds as a list of text and seconds as a whole number from 1 to 50, or leave them out.",
);
const STOP_INVALID = invalid("Give workerId as text.");

describe("defaultLeadTeam", () => {
  beforeEach(() => {
    fakes = {
      workerPrograms: vi.fn(),
      startWorker: vi.fn(),
      listWorkers: vi.fn(),
      readWorker: vi.fn(),
      messageWorker: vi.fn(),
      waitForWorkers: vi.fn(),
      stopWorker: vi.fn(),
    };
    team = defaultLeadTeam(fakes as unknown as TeamFunctions);
  });

  describe("arguments", () => {
    it.each([
      ["no arguments", {}],
      ["a program that is not text", { program: 1, name: "fix", task: "Fix it." }],
      ["no name", { program: "codex", task: "Fix it." }],
      ["a task that is not text", { program: "codex", name: "fix", task: ["Fix it."] }],
      ["a model that is not text", { program: "codex", name: "fix", task: "Fix it.", model: 4 }],
    ])("refuses a start with %s", async (_what, args) => {
      expect(await team.startWorker(LEAD, args)).toEqual(START_INVALID);
      expect(fakes.startWorker).not.toHaveBeenCalled();
    });

    it.each([
      ["a text", "rim-ui"],
      ["an empty list", []],
      ["more than 20 names", Array.from({ length: 21 }, (_, n) => `r${n}`)],
      ["a name that is not text", ["rim-ui", 2]],
      ["a blank name", ["  "]],
      ["a name over 100 characters", ["r".repeat(101)]],
    ])("refuses repos that are %s", async (_what, repos) => {
      expect(
        await team.startWorker(LEAD, { program: "codex", name: "fix", task: "Fix it.", repos }),
      ).toEqual(invalid("repos must be a list of 1 to 20 repository folder names."));
      expect(fakes.startWorker).not.toHaveBeenCalled();
    });

    it.each([
      ["no workerId", {}],
      ["a workerId that is not text", { workerId: 7 }],
      ["a negative after", { workerId: "w-1", after: -1 }],
      ["an after that is not whole", { workerId: "w-1", after: 1.5 }],
      ["an after that is text", { workerId: "w-1", after: "3" }],
      ["a detail it does not know", { workerId: "w-1", detail: "everything" }],
      ["a detail in another case", { workerId: "w-1", detail: "All" }],
      ["a detail that is not text", { workerId: "w-1", detail: 1 }],
    ])("refuses a read with %s", async (_what, args) => {
      expect(await team.readWorker(LEAD, args)).toEqual(READ_INVALID);
      expect(fakes.readWorker).not.toHaveBeenCalled();
    });

    it.each([
      ["no workerId", { text: "Go on." }],
      ["no text", { workerId: "w-1" }],
      ["a text that is not text", { workerId: "w-1", text: { say: "Go on." } }],
    ])("refuses a message with %s", async (_what, args) => {
      expect(await team.messageWorker(LEAD, args)).toEqual(MESSAGE_INVALID);
      expect(fakes.messageWorker).not.toHaveBeenCalled();
    });

    it.each([
      ["workerIds that are not a list", { workerIds: "w-1" }],
      ["workerIds with a number", { workerIds: ["w-1", 2] }],
      ["seconds below one", { seconds: 0 }],
      ["seconds above fifty", { seconds: 51 }],
      ["seconds that are not whole", { seconds: 2.5 }],
      ["seconds as text", { seconds: "10" }],
    ])("refuses a wait with %s", async (_what, args) => {
      expect(await team.waitForWorkers(LEAD, args)).toEqual(WAIT_INVALID);
      expect(fakes.waitForWorkers).not.toHaveBeenCalled();
    });

    it.each([
      ["no workerId", {}],
      ["a workerId that is not text", { workerId: null }],
    ])("refuses a stop with %s", async (_what, args) => {
      expect(await team.stopWorker(LEAD, args)).toEqual(STOP_INVALID);
      expect(fakes.stopWorker).not.toHaveBeenCalled();
    });
  });

  describe("what each tool hands its team function", () => {
    it("starts a worker with the model only when one is given", async () => {
      fakes.startWorker.mockResolvedValue({ ok: true, value: WORKER });
      await team.startWorker(LEAD, { program: "codex", name: "fix", task: "Fix it." });
      await team.startWorker(LEAD, { program: "codex", name: "fix", task: "Fix it.", model: null });
      await team.startWorker(LEAD, {
        program: "codex",
        name: "fix",
        task: "Fix it.",
        model: "gpt-5",
      });
      expect(fakes.startWorker.mock.calls).toEqual([
        [LEAD, { program: "codex", name: "fix", task: "Fix it." }],
        [LEAD, { program: "codex", name: "fix", task: "Fix it." }],
        [LEAD, { program: "codex", name: "fix", task: "Fix it.", model: "gpt-5" }],
      ]);
    });

    it("hands on the repos trimmed, and none when they are left out or null", async () => {
      fakes.startWorker.mockResolvedValue({ ok: true, value: WORKER });
      await team.startWorker(LEAD, {
        program: "codex",
        name: "fix",
        task: "Fix it.",
        repos: [" rim-ui ", "rim-server"],
      });
      await team.startWorker(LEAD, {
        program: "codex",
        name: "fix",
        task: "Fix it.",
        repos: null,
      });
      expect(fakes.startWorker.mock.calls).toEqual([
        [LEAD, { program: "codex", name: "fix", task: "Fix it.", repos: ["rim-ui", "rim-server"] }],
        [LEAD, { program: "codex", name: "fix", task: "Fix it." }],
      ]);
    });

    it("reads from after, or from the start when it is left out, the result unless all is asked", async () => {
      fakes.readWorker.mockReturnValue({ ok: true, value: READING });
      await team.readWorker(LEAD, { workerId: "w-1", after: 4 });
      await team.readWorker(LEAD, { workerId: "w-1" });
      await team.readWorker(LEAD, { workerId: "w-1", after: 2, detail: "all" });
      await team.readWorker(LEAD, { workerId: "w-1", detail: "result" });
      await team.readWorker(LEAD, { workerId: "w-1", after: null, detail: null });
      expect(fakes.readWorker.mock.calls).toEqual([
        [LEAD, "w-1", 4, "result"],
        [LEAD, "w-1", undefined, "result"],
        [LEAD, "w-1", 2, "all"],
        [LEAD, "w-1", undefined, "result"],
        [LEAD, "w-1", undefined, "result"],
      ]);
    });

    it("messages and stops the worker named", async () => {
      fakes.messageWorker.mockReturnValue({ ok: true, value: "sent" });
      fakes.stopWorker.mockResolvedValue({ ok: true, value: "stopped" });
      await team.messageWorker(LEAD, { workerId: "w-1", text: "Go on." });
      await team.stopWorker(LEAD, { workerId: "w-1" });
      expect(fakes.messageWorker).toHaveBeenCalledWith(LEAD, "w-1", "Go on.");
      expect(fakes.stopWorker).toHaveBeenCalledWith(LEAD, "w-1");
    });

    it("waits for the workers and seconds given, or the defaults", async () => {
      fakes.waitForWorkers.mockResolvedValue({ ok: true, value: [] });
      await team.waitForWorkers(LEAD, { workerIds: ["w-1"], seconds: 50 });
      await team.waitForWorkers(LEAD, {});
      expect(fakes.waitForWorkers.mock.calls).toEqual([
        [LEAD, ["w-1"], 50],
        [LEAD, undefined, undefined],
      ]);
    });

    it("lists programs and workers for the lead", async () => {
      fakes.workerPrograms.mockReturnValue({
        ok: true,
        value: { programs: [], running: 0, maxWorkers: 3 },
      });
      fakes.listWorkers.mockReturnValue({ ok: true, value: [] });
      await team.listWorkerPrograms(LEAD, {});
      await team.listWorkers(LEAD, {});
      expect(fakes.workerPrograms).toHaveBeenCalledWith(LEAD);
      expect(fakes.listWorkers).toHaveBeenCalledWith(LEAD);
    });
  });

  describe("outcomes", () => {
    it("answers each value as an object", async () => {
      const programs = { programs: [], running: 1, maxWorkers: 3 };
      fakes.workerPrograms.mockReturnValue({ ok: true, value: programs });
      fakes.startWorker.mockResolvedValue({ ok: true, value: WORKER });
      fakes.listWorkers.mockReturnValue({ ok: true, value: [WORKER] });
      fakes.readWorker.mockReturnValue({ ok: true, value: READING });
      fakes.messageWorker.mockReturnValue({ ok: true, value: "sent" });
      fakes.waitForWorkers.mockResolvedValue({ ok: true, value: [WORKER] });
      fakes.stopWorker.mockResolvedValue({ ok: true, value: "stopped" });

      expect(await team.listWorkerPrograms(LEAD, {})).toEqual({
        isError: false,
        payload: programs,
      });
      expect(
        await team.startWorker(LEAD, { program: "codex", name: "fix", task: "Fix it." }),
      ).toEqual({ isError: false, payload: WORKER });
      expect(await team.listWorkers(LEAD, {})).toEqual({
        isError: false,
        payload: { workers: [WORKER] },
      });
      expect(await team.readWorker(LEAD, { workerId: "w-1" })).toEqual({
        isError: false,
        payload: { untrusted: true, ...READING },
      });
      expect(await team.messageWorker(LEAD, { workerId: "w-1", text: "Go on." })).toEqual({
        isError: false,
        payload: { outcome: "sent" },
      });
      expect(await team.waitForWorkers(LEAD, {})).toEqual({
        isError: false,
        payload: { untrusted: true, workers: [WORKER] },
      });
      expect(await team.stopWorker(LEAD, { workerId: "w-1" })).toEqual({
        isError: false,
        payload: { outcome: "stopped" },
      });
    });

    it("answers a team function's refusal with its sentence", async () => {
      const message = "That worker isn't one of yours.";
      fakes.readWorker.mockReturnValue({ ok: false, message });
      fakes.stopWorker.mockResolvedValue({ ok: false, message });
      fakes.workerPrograms.mockReturnValue({
        ok: false,
        message: "Only a team's lead can start workers.",
      });
      const refusal = { isError: true, payload: { refusal: "FAILED", message } };
      expect(await team.readWorker(LEAD, { workerId: "w-2" })).toEqual(refusal);
      expect(await team.stopWorker(LEAD, { workerId: "w-2" })).toEqual(refusal);
      expect(await team.listWorkerPrograms(LEAD, {})).toEqual({
        isError: true,
        payload: { refusal: "FAILED", message: "Only a team's lead can start workers." },
      });
    });

    it("answers a team function that throws as a failure, without its error", async () => {
      fakes.stopWorker.mockRejectedValue(new Error("secret path /home/a"));
      expect(await team.stopWorker(LEAD, { workerId: "w-1" })).toEqual({
        isError: true,
        payload: { refusal: "FAILED", message: "RIM could not do this." },
      });
    });
  });
});
