import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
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
    expect(screen.getByRole("radio", { name: /^Automatic — follows your computer/ })).toBeChecked();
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

  it("sets the clock to 24-hour", async () => {
    const user = userEvent.setup();
    render(<LanguageTimeSettings />);
    const select = screen.getByRole("combobox", { name: "Clock" });
    expect(select).toHaveValue("auto");
    await user.selectOptions(select, "24h");
    expect(useClockFormatStore.getState().clockFormat).toBe("24h");
  });
});
