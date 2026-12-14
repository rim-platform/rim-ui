import { afterEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { LanguageTimeSettings } from "./LanguageTimeSettings";
import { useClockFormatStore } from "../../../shared/state/useClockFormatStore";
import { useDateFormatStore } from "../../../shared/state/useDateFormatStore";

afterEach(() => {
  useClockFormatStore.setState({ clockFormat: "auto" });
  useDateFormatStore.setState({ dateFormat: "auto" });
  localStorage.removeItem("rim:clock-format");
  localStorage.removeItem("rim:date-format");
});

describe("LanguageTimeSettings", () => {
  it("names English without a control", () => {
    render(<LanguageTimeSettings />);
    expect(screen.getByText("English")).toBeInTheDocument();
  });

  it("lists every date format with its example and pattern", () => {
    render(<LanguageTimeSettings />);
    const group = screen.getByRole("radiogroup", { name: "Dates look like" });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(6);
    expect(
      within(group).getByRole("radio", { name: /^Automatic \(follows this computer\)/ }),
    ).toBeChecked();
    expect(screen.getByRole("radio", { name: "31/03/2026 DD/MM/YYYY" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Mar 31, 2026 MMM D, YYYY" })).toBeInTheDocument();
  });

  it("saves the chosen date format", async () => {
    const user = userEvent.setup();
    render(<LanguageTimeSettings />);
    await user.click(screen.getByRole("radio", { name: "2026-03-31 YYYY-MM-DD" }));
    expect(useDateFormatStore.getState().dateFormat).toBe("YYYY-MM-DD");
    expect(screen.getByRole("radio", { name: "2026-03-31 YYYY-MM-DD" })).toBeChecked();
    expect(JSON.parse(localStorage.getItem("rim:date-format") ?? "{}")).toEqual({
      dateFormat: "YYYY-MM-DD",
    });
  });

  it("offers the clock as cards like the date formats", async () => {
    const user = userEvent.setup();
    render(<LanguageTimeSettings />);
    const group = screen.getByRole("radiogroup", { name: "Clock" });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(3);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("radiogroup", { name: "Clock" })).getByRole("radio", {
        name: "Automatic (follows this computer)",
      }),
    ).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "21:05 · 24-hour" }));
    expect(useClockFormatStore.getState().clockFormat).toBe("24h");
    await user.click(screen.getByRole("radio", { name: "9:05 PM · 12-hour" }));
    expect(useClockFormatStore.getState().clockFormat).toBe("12h");
  });

  it("moves between the options with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<LanguageTimeSettings />);
    const first = screen.getByRole("radio", { name: "21:05 · 24-hour" });
    const second = screen.getByRole("radio", { name: "9:05 PM · 12-hour" });
    const auto = within(screen.getByRole("radiogroup", { name: "Clock" })).getByRole("radio", {
      name: "Automatic (follows this computer)",
    });
    expect(auto).toHaveAttribute("tabindex", "0");
    expect(first).toHaveAttribute("tabindex", "-1");
    auto.focus();
    await user.keyboard("{ArrowDown}");
    expect(first).toHaveFocus();
    expect(useClockFormatStore.getState().clockFormat).toBe("24h");
    expect(first).toHaveAttribute("tabindex", "0");
    await user.keyboard("{ArrowDown}");
    expect(second).toHaveFocus();
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(auto).toHaveFocus();
    expect(useClockFormatStore.getState().clockFormat).toBe("auto");
  });

  it("moves between the date formats with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<LanguageTimeSettings />);
    const group = screen.getByRole("radiogroup", { name: "Dates look like" });
    within(group)
      .getByRole("radio", { name: /^Automatic \(follows this computer\)/ })
      .focus();
    await user.keyboard("{ArrowDown}");
    expect(useDateFormatStore.getState().dateFormat).not.toBe("auto");
  });
});
