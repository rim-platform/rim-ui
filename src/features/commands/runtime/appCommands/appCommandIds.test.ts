import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { LOCAL_COMMANDS } from "../localCommands";

/** Ids of rim-server's app commands, one per line; lines starting with `#` are comments. */
const SERVER_IDS = new Set(
  readFileSync(join(__dirname, "serverAppCommandIds.txt"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#")),
);

/** Keybind-capable local commands the server does not list yet, each with why. */
const NOT_ON_SERVER_YET: Record<string, string> = {};

describe("app command ids", () => {
  it("lists the ids of the server's app commands", () => {
    expect(SERVER_IDS.size).toBeGreaterThan(100);
    expect(SERVER_IDS.has("workspace.edit_home")).toBe(true);
  });

  it("has every keybind-capable local command on the server's list, unless exempted", () => {
    const missing = LOCAL_COMMANDS.filter(
      (command) => command.keybindCapable && !SERVER_IDS.has(command.id),
    )
      .map((command) => command.id)
      .filter((id) => !(id in NOT_ON_SERVER_YET));
    expect(missing).toEqual([]);
  });

  it("keeps an exemption only while the server still lacks the id", () => {
    const stale = Object.keys(NOT_ON_SERVER_YET).filter((id) => SERVER_IDS.has(id));
    expect(stale).toEqual([]);
  });
});
