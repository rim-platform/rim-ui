import "../../test/mocks/tauri";
import { afterEach, describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Window } from "@tauri-apps/api/window";
import { TitleBar } from "./TitleBar";
import { RuntimeProvider } from "../../core/runtime/RuntimeProvider";

/** Renders a title bar in the desktop app on the system `userAgent` names. */
function renderOnDesktop(userAgent: string, bar = <TitleBar />) {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  return render(<RuntimeProvider>{bar}</RuntimeProvider>);
}

const inset = () => screen.queryByTestId("window-buttons-inset");

describe("TitleBar", () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it("drags the window", () => {
    const { container } = renderOnDesktop("Mozilla/5.0 (X11; Linux x86_64)");
    expect(container.firstElementChild).toHaveAttribute("data-tauri-drag-region");
  });

  it.each([
    ["Linux", "Mozilla/5.0 (X11; Linux x86_64)"],
    ["Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"],
  ])("draws the window controls on %s, 32 px high", (_os, userAgent) => {
    const { container } = renderOnDesktop(userAgent);
    expect(screen.getByLabelText("Minimize")).toBeInTheDocument();
    expect(screen.getByLabelText("Maximize")).toBeInTheDocument();
    expect(screen.getByLabelText("Close")).toBeInTheDocument();
    expect(inset()).not.toBeInTheDocument();
    expect(container.firstElementChild?.className).toContain("h-8");
  });

  it("leaves its left end to the macOS window buttons, level with the top bar", () => {
    const { container } = renderOnDesktop("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
    expect(screen.queryByLabelText("Close")).not.toBeInTheDocument();
    expect(inset()).toHaveAttribute("data-tauri-drag-region");
    expect(inset()?.className).toContain("w-[78px]");
    expect(container.firstElementChild?.className).toContain("h-12");
  });

  it("names what a small window shows, and its buttons act on that window", async () => {
    const close = vi.fn(() => Promise.resolve());
    vi.mocked(Window.getByLabel).mockResolvedValue({ close } as never);
    const { container } = renderOnDesktop(
      "Mozilla/5.0 (X11; Linux x86_64)",
      <TitleBar label="small-1" title="Fix the build" detail="Claude Code · Ready" />,
    );
    expect(container.firstElementChild?.className).toContain("h-12");
    const title = screen.getByRole("heading", { name: "Fix the build" });
    expect(title.parentElement).toHaveAttribute("data-tauri-drag-region", "deep");
    expect(screen.getByText("Claude Code · Ready")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Close"));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(Window.getByLabel).toHaveBeenCalledWith("small-1");
  });

  it("keeps the macOS window buttons clear of the title", () => {
    renderOnDesktop(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      <TitleBar label="small-1" title="Fix the build" />,
    );
    expect(inset()?.nextElementSibling).toHaveTextContent("Fix the build");
  });
});
