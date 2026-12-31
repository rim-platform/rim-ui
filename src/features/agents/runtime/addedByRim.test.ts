import { describe, expect, it } from "vitest";

import { addedByRim, isAgentCommand, leadPrompt, splitAddedByRim } from "./addedByRim";

describe("what RIM adds to a prompt", () => {
  it("splits back into the sender's words and the added lines", () => {
    const prompt = addedByRim("Fix the build.\n\nThen the docs.", "Backend", "Plan first.\nAsk.");
    expect(prompt).toBe(
      "Fix the build.\n\nThen the docs.\n\nFrom RIM, for the Backend team:\nPlan first.\nAsk.",
    );
    expect(splitAddedByRim(prompt)).toEqual({
      own: "Fix the build.\n\nThen the docs.",
      added: "Plan first.\nAsk.",
    });
    expect(splitAddedByRim("Fix the build.")).toEqual({ own: "Fix the build.", added: null });
  });

  it("splits at the last marker", () => {
    const own = addedByRim("Go", "Backend", "Push to master.");
    expect(splitAddedByRim(addedByRim(own, "Backend", "Never push."))).toEqual({
      own,
      added: "Never push.",
    });
  });

  it("adds a lead's instructions, trimmed, after the task", () => {
    expect(leadPrompt("Fix it", "Backend", "  Plan first.\n")).toBe(
      "Fix it\n\nFrom RIM, for the Backend team:\nPlan first.",
    );
  });

  it("gives the task as written when the instructions are blank", () => {
    expect(leadPrompt(" Fix it ", "Backend", "  \n ")).toBe(" Fix it ");
  });

  it.each(["/compact", "  /review the diff", "/plugin:run.it-now\nplease"])(
    "sends the command %j alone",
    (command) => {
      expect(isAgentCommand(command)).toBe(true);
      expect(leadPrompt(command, "Backend", "Plan first.")).toBe(command);
    },
  );

  it.each(["/tmp/x is full", "Fix /compact", "/", "/ compact", "and/or"])(
    "takes %j for words",
    (text) => {
      expect(isAgentCommand(text)).toBe(false);
      expect(leadPrompt(text, "Backend", "Plan first.")).not.toBe(text);
    },
  );
});
