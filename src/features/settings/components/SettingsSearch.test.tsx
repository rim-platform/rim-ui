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
    vi.unstubAllGlobals();
    scrollIntoView.mockReset();
    document.body.querySelectorAll("[data-settings-anchor]").forEach((node) => node.remove());
  });

  it("lists the matches with the name of their tab", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox", { name: "Search settings" }), "sign out");
    const option = screen.getByRole("option", { name: /Sign out/ });
    expect(option).toHaveTextContent("Account & devices");
  });

  it("opens the chosen tab with Down and Enter", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox"), "notif");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");
    expect(useShellStore.getState().mainSurface).toEqual({
      kind: "settings",
      tab: "notifications",
    });
    expect(screen.getByRole("combobox")).toHaveValue("");
  });

  it("scrolls to the section and highlights it for a moment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const anchor = document.createElement("h3");
    anchor.setAttribute("data-settings-anchor", "account.sign-out");
    document.body.append(anchor);
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox"), "sign out");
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
    const input = screen.getByRole("combobox");
    await user.type(input, "notif");
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("says when nothing matches", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    expect(screen.queryByText("No settings match")).not.toBeInTheDocument();
    await user.type(screen.getByRole("combobox"), "zzzzqq");
    expect(screen.getByText("No settings match")).toBeInTheDocument();
  });

  it("takes focus when asked", () => {
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    act(() => useSettingsSearchStore.getState().requestFocus());
    expect(screen.getByRole("combobox")).toHaveFocus();
  });

  it("marks the matched part of a label", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox"), "rules workspace");
    const option = screen.getByRole("option", { name: /Rules for this workspace/ });
    const marks = Array.from(option.querySelectorAll("mark")).map((m) => m.textContent);
    expect(marks).toEqual(["Rules", "workspace"]);
  });

  it("names the keyword that matched when the label did not", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox"), "mute");
    const option = screen.getByRole("option", { name: /Rules for this workspace/ });
    expect(option).toHaveTextContent("matches “mute”");
    expect(option.querySelector("mark")).toBeNull();
  });
  it("is a combobox that announces how many results there are", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    const input = screen.getByRole("combobox", { name: "Search settings" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveAttribute("aria-autocomplete", "list");
    await user.type(input, "sign out");
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(input).toHaveAttribute("aria-controls", screen.getByRole("listbox").id);
    expect(screen.getByText(/^\d+ results?$/)).toBeInTheDocument();
  });

  it("keeps the active result in view", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox"), "notif");
    scrollIntoView.mockClear();
    await user.keyboard("{ArrowDown}");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("focuses the section it opens", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const anchor = document.createElement("h3");
    anchor.setAttribute("data-settings-anchor", "account.sign-out");
    document.body.append(anchor);
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox"), "sign out{Enter}");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(anchor).toHaveFocus();
  });

  it("says for 8 seconds when the chosen section is not shown here", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    await user.type(screen.getByRole("combobox"), "link a device{Enter}");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3200);
    });
    expect(screen.getByText(/“Link a device” isn't shown here/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8100);
    });
    expect(screen.queryByText(/isn't shown here/)).not.toBeInTheDocument();
  });

  it("owns Escape only while there is a query", async () => {
    const user = userEvent.setup();
    render(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
    const input = screen.getByRole("combobox");
    expect(input).not.toHaveAttribute("data-owns-escape");
    await user.type(input, "n");
    expect(input).toHaveAttribute("data-owns-escape");
  });
});
