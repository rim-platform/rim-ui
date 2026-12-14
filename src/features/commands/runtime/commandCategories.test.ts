import { describe, expect, it } from "vitest";

import {
  COMMAND_CATEGORIES,
  commandCategoryLabel,
  compareCommandCategories,
} from "./commandCategories";
import { AGENT_COMMANDS } from "./appCommands/agents";
import { withClientLabel } from "./localCommands";

describe("compareCommandCategories", () => {
  it("puts the built-in categories in their fixed order, then the others alphabetically", () => {
    const names = ["Kubernetes Pods", "State", "Chat", "Navigation", "Admin", "Workspace", "App"];
    expect([...names].sort(compareCommandCategories)).toEqual([
      "Navigation",
      "Workspace",
      "App",
      "State",
      "Admin",
      "Chat",
      "Kubernetes Pods",
    ]);
  });

  it("keeps the fixed list in its own order", () => {
    expect([...COMMAND_CATEGORIES].reverse().sort(compareCommandCategories)).toEqual([
      ...COMMAND_CATEGORIES,
    ]);
  });
});

describe("Assistant and Agents categories", () => {
  it("lists them as two categories, the Assistant first", () => {
    expect(COMMAND_CATEGORIES.indexOf("Assistant")).toBe(COMMAND_CATEGORIES.indexOf("Agents") - 1);
    expect(commandCategoryLabel("Agents")).toBe("Agents");
    expect(commandCategoryLabel("Assistant")).toBe("Assistant");
  });

  it("files Open Assistant under Assistant and the runs list under Agents", () => {
    const open = { id: "workspace.open_agent", title: "x", description: "y", category: "Agents" };
    const runs = AGENT_COMMANDS.find((c) => c.id === "agents.open_runs");
    expect(withClientLabel(open).category).toBe("Assistant");
    expect(runs?.category).toBe("Agents");
  });
});
