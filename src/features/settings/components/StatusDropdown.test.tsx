import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { usePresenceStore } from "../../presence/state/usePresenceStore";
import { STATUS_PRESETS } from "./statusPresets";
import { StatusDropdown } from "./StatusDropdown";

const mutate = vi.fn();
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

  it("marks Do not disturb when that preset is chosen", () => {
    open();
    fireEvent.click(screen.getByText("Do not disturb"));
    const dnd = STATUS_PRESETS.find((p) => p.id === "dnd")!;
    expect(localStorage.getItem("rim_status_dnd")).toBe(`${dnd.emoji} ${dnd.text}`);
  });

  it("unmarks it when another preset is chosen", () => {
    localStorage.setItem("rim_status_dnd", "x");
    open();
    fireEvent.click(screen.getByText("In a meeting"));
    expect(localStorage.getItem("rim_status_dnd")).toBeNull();
  });

  it("unmarks it when the status is cleared", () => {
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
});
