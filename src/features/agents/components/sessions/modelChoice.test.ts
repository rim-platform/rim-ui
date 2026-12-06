import { describe, expect, it } from "vitest";

import { modelChoiceExplanation, modelChoiceLabel } from "./modelChoice";

const DEFAULT = { value: "default", name: "Default (recommended)", description: "Opus 5.5" };
const OPUS = {
  value: "opus",
  name: "Opus 5.5",
  description: "For complex work and everyday tasks",
};

describe("modelChoiceLabel", () => {
  it("names the model the default entry stands for", () => {
    expect(modelChoiceLabel(DEFAULT)).toBe("Opus 5.5 · Default");
  });

  it("keeps the default entry's own name without a description", () => {
    expect(modelChoiceLabel({ ...DEFAULT, description: null })).toBe("Default (recommended)");
    expect(modelChoiceLabel({ ...DEFAULT, description: "  " })).toBe("Default (recommended)");
  });

  it("keeps another model's name", () => {
    expect(modelChoiceLabel(OPUS)).toBe("Opus 5.5");
  });
});

describe("modelChoiceExplanation", () => {
  it("says the default entry follows the agent's default model", () => {
    expect(modelChoiceExplanation(DEFAULT, "Claude Code")).toBe(
      "Follows Claude Code's default model.",
    );
  });

  it("gives another model's description", () => {
    expect(modelChoiceExplanation(OPUS, "Claude Code")).toBe("For complex work and everyday tasks");
  });

  it("says nothing without a description or a listed model", () => {
    expect(modelChoiceExplanation({ ...OPUS, description: null }, "Claude Code")).toBeNull();
    expect(modelChoiceExplanation(undefined, "Claude Code")).toBeNull();
  });
});
