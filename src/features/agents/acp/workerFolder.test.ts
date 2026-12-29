import { beforeEach, describe, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: tauri.invoke,
}));

import {
  cleanWorker,
  makeWorkerFolder,
  openWorkerFolder,
  projectRepos,
  workerChanges,
  workerSlug,
  type WorkerBase,
} from "./workerFolder";

describe("workerSlug", () => {
  const random = () => "abc123";

  it("lowercases, joins runs of other characters with one hyphen and adds the suffix", () => {
    expect(workerSlug("Review the PR!", random)).toBe("review-the-pr-abc123");
  });

  it("uses worker for a name with nothing left", () => {
    expect(workerSlug("   ", random)).toBe("worker-abc123");
  });

  it("strips accents from letters", () => {
    expect(workerSlug("Příliš", random)).toBe("prilis-abc123");
    expect(workerSlug("Čtení kódu", random)).toBe("cteni-kodu-abc123");
  });

  it("turns other non-ASCII letters into hyphens", () => {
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
      bases: [{ repo: "", repository: "/w/repo", sha: "a".repeat(40), branch: "main" }],
    };
    tauri.invoke.mockResolvedValue(made);
    await expect(makeWorkerFolder("/w/repo", "a")).resolves.toEqual(made);
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_make_worker_folder", {
      projectFolder: "/w/repo",
      slug: "a",
      repos: null,
      from: null,
    });
  });

  it("sends the repositories when some are named", async () => {
    tauri.invoke.mockResolvedValue({});
    await makeWorkerFolder("/w", "a", ["rim-ui"]);
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_make_worker_folder", {
      projectFolder: "/w",
      slug: "a",
      repos: ["rim-ui"],
      from: null,
    });
  });

  it("sends the lead's folder to start from", async () => {
    tauri.invoke.mockResolvedValue({});
    await makeWorkerFolder("/w", "a", undefined, "/w.rim-workers/lead");
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_make_worker_folder", {
      projectFolder: "/w",
      slug: "a",
      repos: null,
      from: "/w.rim-workers/lead",
    });
  });

  it("rejects with the app's sentence", async () => {
    tauri.invoke.mockRejectedValue("The project's folder doesn't exist.");
    await expect(makeWorkerFolder("/nope", "a")).rejects.toThrow(
      "The project's folder doesn't exist.",
    );
  });
});

describe("projectRepos", () => {
  beforeEach(() => {
    tauri.invoke.mockReset();
  });

  it("asks for the repositories of a project's folder", async () => {
    const repos = [{ repo: "", branch: "main", uncommitted: 2 }];
    tauri.invoke.mockResolvedValue(repos);
    await expect(projectRepos("/w/repo")).resolves.toEqual(repos);
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_project_repos", {
      projectFolder: "/w/repo",
    });
  });

  it("rejects with the app's sentence", async () => {
    tauri.invoke.mockRejectedValue("The project's folder doesn't exist.");
    await expect(projectRepos("/nope")).rejects.toThrow("The project's folder doesn't exist.");
  });
});

describe("past worker calls", () => {
  const worktree = "/w/repo.rim-workers/a";
  const bases: WorkerBase[] = [
    { repo: "", repository: "/w/repo", sha: "a".repeat(40), branch: "main" },
  ];

  beforeEach(() => {
    tauri.invoke.mockReset();
  });

  it("asks for a worker's changes with its folder and starts", async () => {
    tauri.invoke.mockResolvedValue([]);
    await expect(workerChanges(worktree, bases)).resolves.toEqual([]);
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_worker_changes", {
      worktree,
      bases,
    });
  });

  it("cleans a worker up with what the person agreed to lose, and says whether the folder stayed", async () => {
    tauri.invoke.mockResolvedValue({ folderKept: true });
    await expect(
      cleanWorker(worktree, bases, {
        keepBranch: true,
        discardUncommitted: false,
        discardIgnored: true,
        discardUnmerged: false,
      }),
    ).resolves.toEqual({ folderKept: true });
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_clean_worker", {
      worktree,
      bases,
      keepBranch: true,
      discardUncommitted: false,
      discardIgnored: true,
      discardUnmerged: false,
    });
  });

  it("rejects a refused clean-up with the app's sentence", async () => {
    tauri.invoke.mockRejectedValue(
      "rim/a has commits that aren't merged. Agree to lose them, or keep the branch.",
    );
    await expect(
      cleanWorker(worktree, bases, {
        keepBranch: false,
        discardUncommitted: false,
        discardIgnored: false,
        discardUnmerged: false,
      }),
    ).rejects.toThrow("rim/a has commits that aren't merged.");
  });

  it("opens a worker's folder", async () => {
    tauri.invoke.mockResolvedValue(null);
    await openWorkerFolder(worktree);
    expect(tauri.invoke).toHaveBeenCalledWith("agent_runner_open_worker_folder", { worktree });
  });
});
