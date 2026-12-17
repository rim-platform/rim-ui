import { describe, expect, it } from "vitest";

import { DEFAULT_MAX_WORKERS, MAX_WORKERS_LIMIT, defaultTeam, readTeam } from "./projectTeam";

describe("project team settings", () => {
  it("starts off, with nothing allowed", () => {
    expect(defaultTeam()).toEqual({
      on: false,
      programs: {},
      maxWorkers: DEFAULT_MAX_WORKERS,
      reportChannel: null,
    });
  });

  it("reads anything that is not an object as the defaults", () => {
    for (const value of [undefined, null, 7, "on", [], true]) {
      expect(readTeam(value)).toEqual(defaultTeam());
    }
  });

  it("is on only when stored as true", () => {
    expect(readTeam({ on: true }).on).toBe(true);
    expect(readTeam({ on: "true" }).on).toBe(false);
    expect(readTeam({ on: 1 }).on).toBe(false);
  });

  it("keeps programs whose models are any or a list, and drops the rest", () => {
    const team = readTeam({
      programs: {
        "p-claude": { models: "any" },
        "p-codex": { models: ["gpt-5", "o3"] },
        "p-none": { models: [] },
        "p-all": { models: "all" },
        "p-missing": {},
        "p-null": null,
        "": { models: "any" },
      },
    });
    expect(team.programs).toEqual({
      "p-claude": { models: "any" },
      "p-codex": { models: ["gpt-5", "o3"] },
      "p-none": { models: [] },
    });
  });

  it("reads programs only from an object", () => {
    expect(readTeam({ programs: [{ models: "any" }] }).programs).toEqual({});
    expect(readTeam({ programs: "p-claude" }).programs).toEqual({});
  });

  it("keeps only non-empty string models, without repeats, at most 50", () => {
    const many = Array.from({ length: 60 }, (_, index) => `m${index}`);
    const team = readTeam({
      programs: {
        a: { models: ["opus", "", 7, null, "opus", "sonnet"] },
        b: { models: many },
      },
    });
    expect(team.programs.a).toEqual({ models: ["opus", "sonnet"] });
    expect(team.programs.b).toEqual({ models: many.slice(0, 50) });
  });

  it("clamps a whole number of workers into 1 to 5, and reads anything else as 3", () => {
    expect(readTeam({ maxWorkers: 2 }).maxWorkers).toBe(2);
    expect(readTeam({ maxWorkers: 0 }).maxWorkers).toBe(1);
    expect(readTeam({ maxWorkers: -4 }).maxWorkers).toBe(1);
    expect(readTeam({ maxWorkers: 9 }).maxWorkers).toBe(MAX_WORKERS_LIMIT);
    expect(readTeam({ maxWorkers: 2.5 }).maxWorkers).toBe(DEFAULT_MAX_WORKERS);
    expect(readTeam({ maxWorkers: "4" }).maxWorkers).toBe(DEFAULT_MAX_WORKERS);
    expect(readTeam({ maxWorkers: Number.NaN }).maxWorkers).toBe(DEFAULT_MAX_WORKERS);
  });

  it("keeps a report channel only with both ids", () => {
    expect(
      readTeam({ reportChannel: { workspaceId: "w1", channelId: "c1" } }).reportChannel,
    ).toEqual({ workspaceId: "w1", channelId: "c1" });
    expect(
      readTeam({ reportChannel: { workspaceId: "w1", channelId: "" } }).reportChannel,
    ).toBeNull();
    expect(readTeam({ reportChannel: { workspaceId: "w1" } }).reportChannel).toBeNull();
    expect(
      readTeam({ reportChannel: { workspaceId: 1, channelId: "c1" } }).reportChannel,
    ).toBeNull();
    expect(readTeam({ reportChannel: "w1/c1" }).reportChannel).toBeNull();
  });

  it("drops fields it does not know", () => {
    expect(
      readTeam({ on: true, extra: "x", reportChannel: { workspaceId: "w", channelId: "c", x: 1 } }),
    ).toEqual({
      on: true,
      programs: {},
      maxWorkers: DEFAULT_MAX_WORKERS,
      reportChannel: { workspaceId: "w", channelId: "c" },
    });
  });
});
