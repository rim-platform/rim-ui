import { describe, expect, it } from "vitest";

import type { TranscriptItem } from "./agentSession";
import {
  backgroundCount,
  backgroundStopText,
  backgroundTaskText,
  endedCommandsPrompt,
  isEndedCommandsPrompt,
  type BackgroundTask,
} from "./backgroundTasks";

function task(id: string, patch: Partial<BackgroundTask> = {}): BackgroundTask {
  return {
    id,
    name: `name ${id}`,
    isCommand: true,
    toolCallId: null,
    startedAt: 0,
    canStop: true,
    stopping: false,
    ...patch,
  };
}

function call(toolCallId: string, title: string): TranscriptItem {
  return {
    kind: "tool_call",
    id: toolCallId,
    call: {
      toolCallId,
      title,
      kind: "execute",
      status: "in_progress",
      content: [],
      locations: [],
    },
  };
}

describe("backgroundTaskText", () => {
  it("shows a command by its tool call's title, and by its name without the call", () => {
    const transcript = [call("c1", "./build.sh --all")];
    expect(backgroundTaskText(task("a", { toolCallId: "c1" }), transcript)).toBe(
      "./build.sh --all",
    );
    expect(backgroundTaskText(task("a", { toolCallId: "gone" }), transcript)).toBe("name a");
    expect(backgroundTaskText(task("a", { toolCallId: "c1" }), [call("c1", " ")])).toBe("name a");
  });

  it("shows other work by its name, and work without one all the same", () => {
    const other = { isCommand: false, toolCallId: "c1" };
    expect(backgroundTaskText(task("a", other), [call("c1", "Task")])).toBe("name a");
    expect(backgroundTaskText(task("a", { name: "" }), [])).toBe("Background work");
  });

  it("joins lines into one, cut to 200 whole characters", () => {
    expect(backgroundTaskText(task("a", { name: "\n  set -e\n\n  make\n" }), [])).toBe(
      "set -e make",
    );
    const long = backgroundTaskText(task("a", { name: "🚀".repeat(300) }), []);
    expect(long).toBe(`${"🚀".repeat(199)}…`);
    const exact = "🚀".repeat(200);
    expect(backgroundTaskText(task("a", { name: exact }), [])).toBe(exact);
  });
});

describe("the prompt about ended commands", () => {
  const start = "A message from RIM, the app you run in, not from the person: ";

  it("names one command without its backticks", () => {
    expect(endedCommandsPrompt([{ command: "echo `date`", failed: false }])).toBe(
      `${start}the command \`echo date\` you started in the background has finished. Go on with its result if you were waiting for it; otherwise answer in one short sentence.`,
    );
    expect(endedCommandsPrompt([{ command: "make", failed: true }])).toContain(
      "the command `make` you started in the background has failed.",
    );
  });

  it("lists several in one sentence", () => {
    const text = endedCommandsPrompt([
      { command: "make", failed: false },
      { command: "npm test", failed: true },
    ]);
    expect(text).toBe(
      `${start}commands you started in the background have ended: \`make\` has finished, \`npm test\` has failed. Go on with their results if you were waiting for them; otherwise answer in one short sentence.`,
    );
    expect(isEndedCommandsPrompt(text)).toBe(true);
    expect(isEndedCommandsPrompt("A message from RIM")).toBe(false);
  });
});

describe("what a session shows of its background", () => {
  it("counts commands as such, and other work with them together", () => {
    expect(backgroundCount([task("a")])).toBe("1 command");
    expect(backgroundCount([task("a"), task("b")])).toBe("2 commands");
    expect(backgroundCount([task("a"), task("b", { isCommand: false })])).toBe("2 in background");
  });

  it("names at most three in the question before stopping", () => {
    expect(backgroundStopText([], [])).toBeNull();
    expect(backgroundStopText([task("a")], [])).toBe(
      "1 command still runs in the background and stops with it: name a.",
    );
    expect(
      backgroundStopText(
        ["a", "b", "c", "d", "e"].map((id) => task(id)),
        [],
      ),
    ).toBe(
      "5 commands still run in the background and stop with it: name a, name b, name c and 2 more.",
    );
  });
});
