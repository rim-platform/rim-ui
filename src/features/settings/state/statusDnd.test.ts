import { describe, it, expect, beforeEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";

import { queryKeys } from "../../../core/query/keys";
import { agentNoticesQuiet } from "../../agents/runtime/agentSessionNotifications";
import { queryClient } from "../../../core/query/queryClient";
import { useNotificationSettingsStore } from "../../notifications/state/useNotificationSettingsStore";
import { clearStatusDnd, currentStatusText, isStatusDndActive, markStatusDnd } from "./statusDnd";
import { saveStatusExpiry } from "./statusExpiry";

const TEXT = "\u{1F507} Do not disturb";

describe("statusDnd", () => {
  beforeEach(() => localStorage.clear());

  it("is active when marked and the status text matches", () => {
    markStatusDnd(TEXT);
    expect(isStatusDndActive(TEXT)).toBe(true);
  });

  it("is not active when nothing was marked", () => {
    expect(isStatusDndActive(TEXT)).toBe(false);
  });

  it("is not active when the status text differs", () => {
    markStatusDnd(TEXT);
    expect(isStatusDndActive("In a meeting")).toBe(false);
    expect(isStatusDndActive(null)).toBe(false);
  });

  it("is not active after the expiry", () => {
    markStatusDnd(TEXT);
    saveStatusExpiry(new Date(1_000).toISOString());
    expect(isStatusDndActive(TEXT, 999)).toBe(true);
    expect(isStatusDndActive(TEXT, 1_001)).toBe(false);
  });

  it("is not active after clearStatusDnd", () => {
    markStatusDnd(TEXT);
    clearStatusDnd();
    expect(isStatusDndActive(TEXT)).toBe(false);
  });

  it("reads the status text from the cached profile", () => {
    const qc = new QueryClient();
    expect(currentStatusText(qc)).toBeNull();
    qc.setQueryData(queryKeys.me, { statusText: TEXT });
    expect(currentStatusText(qc)).toBe(TEXT);
  });

  describe("agent session notices", () => {
    beforeEach(() => {
      useNotificationSettingsStore.setState({ enabled: true });
      queryClient.setQueryData(queryKeys.me, { statusText: TEXT });
    });

    it("are held back while it is active and back after it is cleared", () => {
      markStatusDnd(TEXT);
      expect(agentNoticesQuiet()).toBe(true);
      clearStatusDnd();
      expect(agentNoticesQuiet()).toBe(false);
    });

    it("are back once the expiry has passed", () => {
      markStatusDnd(TEXT);
      saveStatusExpiry(new Date(Date.now() - 1000).toISOString());
      expect(agentNoticesQuiet()).toBe(false);
    });
  });
});
