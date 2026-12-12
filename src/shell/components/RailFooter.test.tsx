import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

import { usePresenceStore } from "../../features/presence/state/usePresenceStore";
import { formatTimeOfDay } from "../../shared/utils/formatTime";
import { RailFooter } from "./RailFooter";

let user: Record<string, unknown> | null = null;

vi.mock("../../features/workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => ({ data: user }),
}));
vi.mock("../../features/commands/hooks/useKeybindLabel", () => ({
  useKeybindLabel: () => "",
}));
vi.mock("../../features/commands/runtime/runFromClick", () => ({
  runCommandFromClick: vi.fn(),
}));

function button() {
  return screen.getByRole("button", { name: /alice/ });
}

describe("RailFooter avatar", () => {
  beforeEach(() => {
    localStorage.clear();
    user = { id: "me", username: "alice", displayName: "Alice", avatarUrl: null, statusText: null };
    usePresenceStore.setState({ presenceMap: { me: "ONLINE" as never }, selfId: "me" });
  });

  it("shows the presence dot and the bare name without a status", () => {
    render(<RailFooter auditLog={false} />);
    expect(button()).toHaveAttribute("title", "alice");
    expect(button().querySelector(".bg-rim-success")).not.toBeNull();
  });

  it("shows the status emoji in a badge", () => {
    user = { ...user, statusText: "\u{1F355} Out for lunch" };
    render(<RailFooter auditLog={false} />);
    const badge = button().querySelector("span[aria-hidden='true'].ring-2");
    expect(badge?.textContent).toBe("\u{1F355}");
  });

  it("has no badge when the status starts with a letter", () => {
    user = { ...user, statusText: "Busy" };
    render(<RailFooter auditLog={false} />);
    expect(button().querySelector("span[aria-hidden='true'].ring-2")).toBeNull();
    expect(button()).toHaveAttribute("title", "alice · Busy");
  });

  it("names the status and when it ends today", () => {
    user = { ...user, statusText: "\u{1F355} Out for lunch" };
    const end = new Date();
    end.setHours(23, 0, 0, 0);
    localStorage.setItem("rim_status_expires_at", end.toISOString());
    render(<RailFooter auditLog={false} />);
    expect(button()).toHaveAttribute(
      "title",
      `alice · \u{1F355} Out for lunch · until ${formatTimeOfDay(end)}`,
    );
  });
});
