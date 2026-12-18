import { afterEach, describe, expect, it, vi } from "vitest";
import { installTextUndoKeys, undoCommandFor } from "./textUndo";

const press = (key: string, mods: Partial<KeyboardEventInit> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("undoCommandFor", () => {
  it("maps Ctrl+Z to undo, and Ctrl+Shift+Z and Ctrl+Y to redo", () => {
    expect(undoCommandFor(press("z", { ctrlKey: true }))).toBe("undo");
    expect(undoCommandFor(press("Z", { ctrlKey: true, shiftKey: true }))).toBe("redo");
    expect(undoCommandFor(press("y", { ctrlKey: true }))).toBe("redo");
  });

  it("leaves other keys alone", () => {
    expect(undoCommandFor(press("z"))).toBeNull();
    expect(undoCommandFor(press("z", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(undoCommandFor(press("z", { metaKey: true }))).toBeNull();
    expect(undoCommandFor(press("Y", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(undoCommandFor(press("c", { ctrlKey: true }))).toBeNull();
  });
});

describe("installTextUndoKeys", () => {
  let remove: (() => void) | null = null;
  const execCommand = vi.fn(() => true);

  function setUp() {
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    remove = installTextUndoKeys();
  }

  afterEach(() => {
    remove?.();
    remove = null;
    execCommand.mockClear();
    document.body.innerHTML = "";
  });

  function keyIn(element: Element, init: KeyboardEventInit) {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    element.dispatchEvent(event);
    return event;
  }

  it("undoes and redoes in a text field", () => {
    setUp();
    const field = document.body.appendChild(document.createElement("textarea"));
    const undo = keyIn(field, { key: "z", ctrlKey: true });
    expect(execCommand).toHaveBeenLastCalledWith("undo");
    expect(undo.defaultPrevented).toBe(true);
    keyIn(field, { key: "y", ctrlKey: true });
    expect(execCommand).toHaveBeenLastCalledWith("redo");
  });

  it("does nothing outside a text field or when the key was taken", () => {
    setUp();
    const button = document.body.appendChild(document.createElement("button"));
    keyIn(button, { key: "z", ctrlKey: true });
    const field = document.body.appendChild(document.createElement("input"));
    field.addEventListener("keydown", (event) => event.preventDefault());
    keyIn(field, { key: "z", ctrlKey: true });
    expect(execCommand).not.toHaveBeenCalled();
  });
});
