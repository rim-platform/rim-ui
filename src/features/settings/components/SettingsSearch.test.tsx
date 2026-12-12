import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useShellStore } from "../../../shell/state/useShellStore";
import { useSettingsSearchStore } from "../state/useSettingsSearchStore";
import { SETTINGS_TABS } from "../settingsTabs";
import { SettingsSearch } from "./SettingsSearch";

const scrollIntoView = vi.fn();

describe("SettingsSearch", () => {
  beforeEach(() => {
    useShellStore.getState().reset();
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    vi.useRealTimers();
    scrollIntoView.mockReset();
    document.body.querySelectorAll("[data-settings-anchor]").forEach((node) => node.remove());
  });

  it("lists the matches with the name of their tab", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("searchbox", { name: "Search settings" }), "sign out");
    const option = screen.getByRole("option", { name: /Sign out/ });
    expect(option).toHaveTextContent("Account & devices");
  });

  it("opens the chosen tab with Down and Enter", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("searchbox"), "notif");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "settings",
      tab: "notifications",
    });
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("scrolls to the section and highlights it for a moment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const anchor = document.createElement("h3");
    anchor.setAttribute("data-settings-anchor", "account.sign-out");
    document.body.append(anchor);
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("searchbox"), "sign out");
    await user.click(screen.getByRole("option", { name: /Sign out/ }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "account" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(anchor).toHaveAttribute("data-settings-highlight");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(anchor).not.toHaveAttribute("data-settings-highlight");
  });

  it("clears the query with Escape", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    const input = screen.getByRole("searchbox");
    await user.type(input, "notif");
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("says when nothing matches", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    expect(screen.queryByText("No settings match")).not.toBeInTheDocument();
    await user.type(screen.getByRole("searchbox"), "zzzzqq");
    expect(screen.getByText("No settings match")).toBeInTheDocument();
  });

  it("takes focus when asked", () => {
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    act(() => useSettingsSearchStore.getState().requestFocus());
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it("marks the matched part of a label", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("searchbox"), "rules workspace");
    const option = screen.getByRole("option", { name: /Rules for this workspace/ });
    const marks = Array.from(option.querySelectorAll("mark")).map((m) => m.textContent);
    expect(marks).toEqual(["Rules", "workspace"]);
  });

  it("names the keyword that matched when the label did not", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("searchbox"), "mute");
    const option = screen.getByRole("option", { name: /Rules for this workspace/ });
    expect(option).toHaveTextContent("matches “mute”");
    expect(option.querySelector("mark")).toBeNull();
  });
});
