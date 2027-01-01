/**
 * The desktop app's command access list: the main window is granted exactly the app commands the
 * page calls, every granted command is one the app registers, and a registered command the page
 * does not call stays ungranted. What each window may ask Tauri itself is pinned here too.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

/** Registered commands the page never calls, so the main window is not granted them. */
const NOT_GRANTED = ["plugin_install", "agent_validate_credentials"];

/** @returns The command names in the app's `generate_handler!` list, in order. */
function registeredCommands(): string[] {
  const lib = readFileSync(join(ROOT, "src-tauri/src/lib.rs"), "utf8");
  const start = lib.indexOf("tauri::generate_handler![");
  const end = lib.indexOf("])", start);
  expect(start).toBeGreaterThan(-1);
  return lib
    .slice(start + "tauri::generate_handler![".length, end)
    .split(",")
    .map((path) => path.trim())
    .filter((path) => path.length > 0)
    .map((path) => path.split("::").pop() ?? path);
}

/** A capability file's windows and permissions. */
interface Capability {
  windows: string[];
  permissions: unknown[];
  remote?: unknown;
}

/** @returns The capability in `src-tauri/capabilities/<name>.json`. */
function capability(name: string): Capability {
  const path = join(ROOT, "src-tauri/capabilities", `${name}.json`);
  return JSON.parse(readFileSync(path, "utf8")) as Capability;
}

/** @returns The commands the `main-window` permission allows. */
function grantedCommands(): string[] {
  const toml = readFileSync(join(ROOT, "src-tauri/permissions/main-window.toml"), "utf8");
  const list = /commands\.allow\s*=\s*\[([^\]]*)\]/.exec(toml);
  expect(list).not.toBeNull();
  return [...(list?.[1] ?? "").matchAll(/"([a-z0-9_]+)"/g)].map((match) => match[1]);
}

/** @returns The text of every non-test TypeScript source under `src`. */
function pageSources(): string[] {
  const texts: string[] = [];
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name !== "test") visit(full);
      } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
        texts.push(readFileSync(full, "utf8"));
      }
    }
  };
  visit(join(ROOT, "src"));
  return texts;
}

describe("the main window's command access list", () => {
  it("is granted to the main window", () => {
    expect(capability("default").windows).toEqual(["main"]);
    expect(capability("default").permissions).toContain("main-window");
  });

  it("grants only commands the app registers, each once", () => {
    const registered = new Set(registeredCommands());
    const granted = grantedCommands();
    expect(new Set(granted).size).toBe(granted.length);
    expect(granted.filter((command) => !registered.has(command))).toEqual([]);
  });

  it("grants every registered command but those the page never calls", () => {
    const granted = new Set(grantedCommands());
    expect(registeredCommands().filter((command) => !granted.has(command))).toEqual(NOT_GRANTED);
  });

  it("grants exactly the app commands the page names", () => {
    const sources = pageSources().join("\n");
    const named = (command: string) => new RegExp(`["'\`]${command}["'\`]`).test(sources);
    expect(grantedCommands().filter((command) => !named(command))).toEqual([]);
    expect(NOT_GRANTED.filter(named)).toEqual([]);
  });
});

describe("the capability files", () => {
  it("are one for the main window and one for the small windows", () => {
    expect(readdirSync(join(ROOT, "src-tauri/capabilities")).sort()).toEqual([
      "default.json",
      "small-windows.json",
    ]);
  });

  it("let the main window act on RIM's windows", () => {
    const { permissions, remote } = capability("default");
    const named = permissions.filter((permission) => typeof permission === "string");
    expect(named.filter((name) => name.startsWith("core:window:"))).toEqual([
      "core:window:allow-minimize",
      "core:window:allow-toggle-maximize",
      "core:window:allow-close",
      "core:window:allow-destroy",
      "core:window:allow-start-dragging",
      "core:window:allow-set-focus",
      "core:window:allow-unminimize",
      "core:window:allow-show",
    ]);
    expect(remote).toBeUndefined();
  });

  it("let a small window only be moved and maximized by its title bar", () => {
    const { windows, permissions, remote } = capability("small-windows");
    expect(windows).toEqual(["small-*"]);
    expect(permissions).toEqual([
      "core:window:allow-start-dragging",
      "core:window:allow-internal-toggle-maximize",
    ]);
    expect(remote).toBeUndefined();
  });
});
