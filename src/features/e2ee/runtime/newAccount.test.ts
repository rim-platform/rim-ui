import { beforeEach, describe, expect, it, vi } from "vitest";

const sessions = vi.hoisted(() => ({ newAccountSession: vi.fn() }));
const groups = vi.hoisted(() => ({ refreshKeyPackages: vi.fn() }));
const log = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("./session", () => sessions);
vi.mock("./groups", () => groups);
vi.mock("../../../core/logger", () => ({ logger: log }));

import { setUpNewAccount } from "./newAccount";

const session = {
  account: { endpoint: "http://x/api", userId: "u-me" },
  userId: "u-me",
  principalId: "rimp1_me",
  deviceId: "dev-me",
};

describe("setUpNewAccount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessions.newAccountSession.mockResolvedValue(session);
    groups.refreshKeyPackages.mockResolvedValue(undefined);
  });

  it("uploads key packages for the new account's session", async () => {
    await setUpNewAccount("u-me");
    expect(sessions.newAccountSession).toHaveBeenCalledWith("u-me");
    expect(groups.refreshKeyPackages).toHaveBeenCalledWith(session);
  });

  it("does nothing without a session", async () => {
    sessions.newAccountSession.mockResolvedValue(null);
    await setUpNewAccount("u-me");
    expect(groups.refreshKeyPackages).not.toHaveBeenCalled();
  });

  it("logs a failed upload instead of rejecting", async () => {
    groups.refreshKeyPackages.mockRejectedValue(new Error("offline"));
    await expect(setUpNewAccount("u-me")).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("[RIM:e2ee]"), expect.any(Error));
  });
});
