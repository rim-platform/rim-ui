import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { usePresenceStore } from "../../presence/state/usePresenceStore";
import { STATUS_PRESETS } from "./statusPresets";
import { StatusDropdown } from "./StatusDropdown";

const mutate = vi.fn();
/** Answers the next save: with success, or with an error. */
function saveAnswers(ok: boolean) {
  mutate.mockImplementation(
    (_vars: unknown, opts?: { onSuccess?: () => void; onError?: () => void }) =>
      ok ? opts?.onSuccess?.() : opts?.onError?.(),
  );
}
let statusText: string | null = null;

vi.mock("../api/useUpdateProfile", () => ({
  useUpdateProfileMutation: () => ({ mutate, isPending: false }),
}));
vi.mock("../../workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => ({ data: { statusText } }),
}));

function open() {
  render(<StatusDropdown position={{ x: 0, y: 0 }} onClose={() => {}} />);
}

describe("StatusDropdown", () => {
  beforeEach(() => {
    localStorage.clear();
    mutate.mockReset();
    statusText = null;
    usePresenceStore.setState({ presenceMap: {}, selfId: null });
  });

  it("is a dialog, so an Escape is its own", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Set status" })).toBeInTheDocument();
  });

  it("marks Do not disturb when that preset is chosen", () => {
    saveAnswers(true);
    open();
    fireEvent.click(screen.getByText("Do not disturb"));
    const dnd = STATUS_PRESETS.find((p) => p.id === "dnd")!;
    expect(localStorage.getItem("rim_status_dnd")).toBe(`${dnd.emoji} ${dnd.text}`);
  });

  it("unmarks it when another preset is chosen", () => {
    saveAnswers(true);
    localStorage.setItem("rim_status_dnd", "x");
    open();
    fireEvent.click(screen.getByText("In a meeting"));
    expect(localStorage.getItem("rim_status_dnd")).toBeNull();
  });

  it("unmarks it when the status is cleared", () => {
    saveAnswers(true);
    localStorage.setItem("rim_status_dnd", "x");
    statusText = "x";
    open();
    fireEvent.click(screen.getByText("Clear status"));
    expect(localStorage.getItem("rim_status_dnd")).toBeNull();
  });

  it("says what Do not disturb does", () => {
    open();
    expect(screen.getByText("Pauses notifications on this device")).toBeInTheDocument();
  });

  it("shows the person's availability", () => {
    usePresenceStore.setState({ presenceMap: { me: "AWAY" as never }, selfId: "me" });
    open();
    expect(
      screen.getByText(/Availability: Away\. Set automatically: Away when you're idle/),
    ).toBeInTheDocument();
  });

  it("keeps the old mark and expiry and says so when the save fails", () => {
    saveAnswers(false);
    localStorage.setItem("rim_status_dnd", "x");
    localStorage.setItem("rim_status_expires_at", "2030-01-01T00:00:00.000Z");
    open();
    fireEvent.click(screen.getByText("Do not disturb"));
    expect(localStorage.getItem("rim_status_dnd")).toBe("x");
    expect(localStorage.getItem("rim_status_expires_at")).toBe("2030-01-01T00:00:00.000Z");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not save your status");
  });

  it("shows the current status and when it ends at the top", () => {
    statusText = "\u{1F355} Out for lunch";
    localStorage.setItem("rim_status_expires_at", new Date(Date.now() + 60_000).toISOString());
    open();
    expect(screen.getByText(/Now: .*Out for lunch . until/)).toBeInTheDocument();
  });

  it("names preset durations like the custom choices", () => {
    open();
    expect(screen.getByText("30 minutes")).toBeInTheDocument();
    expect(screen.getByText("4 hours")).toBeInTheDocument();
    expect(screen.getByText("Never")).toBeInTheDocument();
  });
});
