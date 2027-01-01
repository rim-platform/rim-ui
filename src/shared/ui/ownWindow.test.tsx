import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InOtherWindow } from "../../test/InOtherWindow";
import { otherWindow, removeOtherWindows } from "../../test/otherWindow";
import { ToastContainer, toast } from "../toast";
import { useToastStore } from "../toast/useToastStore";
import { registerAppWindow, setActiveWindow } from "../utils/appWindows";
import { useContextMenu } from "./contextMenu/useContextMenu";
import { suppressNativeContextMenu } from "./contextMenu/nativeContextMenu";
import { Dialog } from "./Dialog";
import { DropdownMenu } from "./DropdownMenu";
import { isTextEntry } from "./focusNavigation";
import { HoverTooltip } from "./HoverTooltip";
import { hostDialogOpen } from "./hostDialogs";
import { installTextUndoKeys } from "./textUndo";

afterEach(() => {
  removeOtherWindows();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("shared UI in a small window", () => {
  it("opens a dialog there, counted for that window only, and answers its Escape", () => {
    const win = otherWindow();
    const onClose = vi.fn();
    const mainClose = vi.fn();
    const { rerender } = render(
      <>
        <Dialog open title="In main" onClose={mainClose}>
          <button type="button">Main</button>
        </Dialog>
        <InOtherWindow win={win}>
          <Dialog open title="In small" onClose={onClose}>
            <button type="button">Small</button>
          </Dialog>
        </InOtherWindow>
      </>,
    );
    const inSmall = within(win.document.body);
    expect(inSmall.getByRole("dialog", { name: "In small" })).toBeVisible();
    expect(inSmall.queryByRole("dialog", { name: "In main" })).toBeNull();
    expect(win.document.body.style.overflow).toBe("hidden");
    expect([hostDialogOpen(), hostDialogOpen(win)]).toEqual([true, true]);

    fireEvent.keyDown(win.document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mainClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(mainClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <Dialog open title="In main" onClose={mainClose}>
        <button type="button">Main</button>
      </Dialog>,
    );
    expect([hostDialogOpen(), hostDialogOpen(win)]).toEqual([true, false]);
    expect(win.document.body.style.overflow).toBe("");
  });

  it("keeps Tab in the dialog and gives focus back there", () => {
    const win = otherWindow();
    const opener = win.document.createElement("button");
    win.document.body.append(opener);
    opener.focus();
    const draw = (open: boolean) => (
      <InOtherWindow win={win}>
        <Dialog open={open} title="In small" onClose={() => {}}>
          <button type="button" autoFocus>
            Last
          </button>
        </Dialog>
      </InOtherWindow>
    );
    const { rerender } = render(draw(true));
    const last = within(win.document.body).getByRole("button", { name: "Last" });
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(win.document.activeElement).toBe(
      within(win.document.body).getByRole("button", { name: "Close" }),
    );
    rerender(draw(false));
    expect(win.document.activeElement).toBe(opener);
  });

  it("opens a menu there, which closes on a press outside it in that window", () => {
    const win = otherWindow();
    const onClose = vi.fn();
    const onSelect = vi.fn();
    render(
      <InOtherWindow win={win}>
        <DropdownMenu
          label="Things"
          items={[{ id: "a", label: "First", onSelect }]}
          position={{ x: 1, y: 1 }}
          onClose={onClose}
        />
      </InOtherWindow>,
    );
    expect(screen.queryByRole("menu")).toBeNull();
    const menu = within(win.document.body).getByRole("menu", { name: "Things" });
    expect(win.document.activeElement).toBe(menu);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "First" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(menu);
    fireEvent.mouseDown(document.body);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(win.document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("shows a tooltip there", () => {
    vi.useFakeTimers();
    const win = otherWindow();
    render(
      <InOtherWindow win={win}>
        <HoverTooltip content="Help" delay={0}>
          <button type="button">Hover</button>
        </HoverTooltip>
      </InOtherWindow>,
    );
    // The iframe keeps its own timers, which fake ones do not reach.
    vi.spyOn(win, "setTimeout").mockImplementation(((run: () => void) => {
      run();
      return 1;
    }) as typeof win.setTimeout);
    fireEvent.focus(within(win.document.body).getByRole("button", { name: "Hover" }));
    expect(within(win.document.body).getByRole("tooltip")).toHaveTextContent("Help");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens a right-click menu there", () => {
    const win = otherWindow();
    function Row() {
      const { bind, menu } = useContextMenu();
      return (
        <>
          <p {...bind(() => [{ id: "a", label: "Do it", onSelect: () => {} }])}>Row</p>
          {menu}
        </>
      );
    }
    render(
      <InOtherWindow win={win}>
        <Row />
      </InOtherWindow>,
    );
    fireEvent.contextMenu(within(win.document.body).getByText("Row"));
    expect(within(win.document.body).getByRole("menuitem", { name: "Do it" })).toHaveTextContent(
      "Do it",
    );
  });

  it("knows a small window's text field", () => {
    const doc = otherWindow().document;
    expect(isTextEntry(doc.createElement("textarea"))).toBe(true);
    expect(isTextEntry(doc.createElement("input"))).toBe(true);
    expect(isTextEntry(doc.createElement("button"))).toBe(false);
  });

  it("leaves the webview's menu to a small window's text field only", () => {
    const doc = otherWindow().document;
    const ask = (element: Element) => {
      doc.body.append(element);
      const event = new Event("contextmenu", { cancelable: true }) as MouseEvent;
      element.addEventListener("contextmenu", (e) => suppressNativeContextMenu(e as MouseEvent));
      element.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(ask(doc.createElement("textarea"))).toBe(false);
    expect(ask(doc.createElement("p"))).toBe(true);
  });

  it("undoes in a small window's text field", () => {
    const win = otherWindow();
    const remove = installTextUndoKeys();
    const close = registerAppWindow("small-1", win);
    try {
      const exec = vi.fn(() => true);
      win.document.execCommand = exec;
      const field = win.document.createElement("textarea");
      win.document.body.append(field);
      fireEvent.keyDown(field, { key: "z", ctrlKey: true });
      expect(exec).toHaveBeenCalledWith("undo");
    } finally {
      close();
      remove();
    }
  });

  it("shows toasts in the window used last", () => {
    const win = otherWindow();
    const close = registerAppWindow("small-1", win);
    try {
      toast.info("Hello", { persistent: true });
      render(
        <>
          <ToastContainer />
          <InOtherWindow win={win}>
            <ToastContainer />
          </InOtherWindow>
        </>,
      );
      expect(screen.getByText("Hello")).toBeInTheDocument();
      expect(within(win.document.body).queryByText("Hello")).toBeNull();
      fireEvent.focus(win);
      expect(screen.queryByText("Hello")).toBeNull();
      expect(within(win.document.body).getByText("Hello")).toHaveTextContent("Hello");
    } finally {
      close();
      setActiveWindow(null);
      useToastStore.setState({ toasts: [] });
    }
  });
});
