import { beforeEach, describe, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: tauri.invoke,
}));

import { makeWorkerFolder, workerSlug } from "./workerFolder";

describe("workerSlug", () => {
  const random = () => "abc123";

  it("lowercases, joins runs of other characters with one hyphen and adds the suffix", () => {
    expect(workerSlug("Review the PR!", random)).toBe("review-the-pr-abc123");
  });

  it("uses worker for a name with nothing left", () => {
    expect(workerSlug("   ", random)).toBe("worker-abc123");
  });

  it("turns non-ASCII letters into hyphens", () => {
    expect(workerSlug("Čtení kódu", random)).toBe("ten-k-du-abc123");
    expect(workerSlug("日本語", random)).toBe("worker-abc123");
  });

  it("keeps the whole slug within 48 characters and without a doubled hyphen", () => {
    const slug = workerSlug(`${"a".repeat(40)} ${"b".repeat(20)}`, random);
    expect(slug.length).toBeLessThanOrEqual(48);
    expect(slug).toMatch(/^[a-z0-9]([a-z0-9-]{0,46}[a-z0-9])?$/);
    expect(slug).not.toContain("--");
  });

  it("makes a valid slug with the random suffix", () => {
    expect(workerSlug("Fix it")).toMatch(/^fix-it-[a-z0-9]{6}$/);
  });
});

describe("makeWorkerFolder", () => {
  beforeEach(() => {
    tauri.invoke.mockReset();
  });

  it("calls the command with camelCase arguments and returns the folder", async () => {
    const made = {
      folder: "/w/repo.rim-workers/a",
      worktree: "/w/repo.rim-workers/a",
      branch: "rim/a",
      repos: [],
    };
    tauri.invoke.mockResolvedValue(made);
    await expect(makeWorkerFolder("/w/repo", "a")).resolves.toEqual(made);
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_make_worker_folder", {
      projectFolder: "/w/repo",
      slug: "a",
      repos: null,
    });
  });

  it("sends the repositories when some are named", async () => {
    tauri.invoke.mockResolvedValue({});
    await makeWorkerFolder("/w", "a", ["rim-ui"]);
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_make_worker_folder", {
      projectFolder: "/w",
      slug: "a",
      repos: ["rim-ui"],
    });
  });

  it("rejects with the app's sentence", async () => {
    tauri.invoke.mockRejectedValue("The project's folder doesn't exist.");
    await expect(makeWorkerFolder("/nope", "a")).rejects.toThrow(
      "The project's folder doesn't exist.",
    );
  });
});
