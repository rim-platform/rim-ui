import "../../test/mocks/tauri";
import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TitleBar } from "./TitleBar";
import { RuntimeProvider } from "../../core/runtime/RuntimeProvider";

/** Renders the title bar in the desktop app on the system `userAgent` names. */
function renderOnDesktop(userAgent: string) {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  return render(
    <RuntimeProvider>
      <TitleBar />
    </RuntimeProvider>,
  );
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
});
