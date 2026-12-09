// Reads and drives the front window of one process through System Events' accessibility
// scripting, for the macOS end-to-end check. Run with
// `osascript -l JavaScript ax.js <command> <pid> [arguments]`:
//
//   dump                     every element of the window, one per line: role, name, description,
//                            value and, for text fields, the placeholder
//   press <role> <text>      presses the first element with that role whose text matches
//   focus <role> <text>      focuses that element, as before typing into it
//   value <role> <text>      prints that element's value
//   front                    brings the process to the front
//   type <text>              types the text into the front process
//   menu-quit                chooses the Quit item of the app's menu, printing its name
//   key-quit                 presses Command-Q in the front process
//
// <text> matches an element's name, description, value or placeholder: `=text` (or plain text)
// exactly, `^text` as a prefix, `~text` anywhere. <role> is an AX role such as AXButton, or `*`.

/* global Application, delay */
/* eslint-disable @typescript-eslint/no-unused-vars -- osascript calls run() */

const MAX_DEPTH = 60;
const MAX_ELEMENTS = 5000;

/** The value of `get()`, or `fallback` when System Events refuses it. */
function safe(get, fallback) {
  try {
    const value = get();
    return value === undefined ? fallback : value;
  } catch (_err) {
    return fallback;
  }
}

/** A value as one line of text; `""` for none. */
function text(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

/**
 * Visits every element under `root` depth first. `visit` gets the element and its properties and
 * returns `true` to stop the walk.
 */
function walk(root, visit) {
  let seen = 0;
  function level(parent, depth) {
    if (depth > MAX_DEPTH) return false;
    const kids = parent.uiElements;
    const roles = safe(() => kids.role(), []);
    if (roles.length === 0) return false;
    const none = roles.map(() => null);
    const names = safe(() => kids.name(), none);
    const descriptions = safe(() => kids.description(), none);
    const values = safe(() => kids.value(), null);
    for (let i = 0; i < roles.length; i++) {
      seen += 1;
      if (seen > MAX_ELEMENTS) return true;
      const element = kids[i];
      const value = values ? values[i] : safe(() => element.value(), null);
      const node = {
        element,
        depth,
        role: text(roles[i]),
        name: text(names[i]),
        description: text(descriptions[i]),
        value: text(value),
        placeholder: "",
      };
      if (node.role === "AXTextField" || node.role === "AXTextArea") {
        node.placeholder = text(
          safe(() => element.attributes.byName("AXPlaceholderValue").value(), null),
        );
      }
      if (visit(node)) return true;
      if (level(element, depth + 1)) return true;
    }
    return false;
  }
  level(root, 0);
}

/** Whether `node` matches the pattern: `=exact` (the default), `^prefix` or `~anywhere`. */
function matches(node, pattern) {
  let mode = "=";
  let wanted = pattern;
  if (pattern.startsWith("=") || pattern.startsWith("^") || pattern.startsWith("~")) {
    mode = pattern[0];
    wanted = pattern.slice(1);
  }
  return [node.name, node.description, node.value, node.placeholder].some((field) => {
    if (field === "") return false;
    if (mode === "^") return field.startsWith(wanted);
    if (mode === "~") return field.includes(wanted);
    return field === wanted;
  });
}

/** The first element with `role` (`*` for any) matching `pattern`; throws when there is none. */
function find(window, role, pattern) {
  let found = null;
  walk(window, (node) => {
    if ((role === "*" || node.role === role) && matches(node, pattern)) {
      found = node;
      return true;
    }
    return false;
  });
  if (!found) throw new Error(`no ${role} matching ${pattern}`);
  return found;
}

function run(argv) {
  const [command, pidText, ...rest] = argv;
  const se = Application("System Events");
  const processes = se.processes.whose({ unixId: Number(pidText) })();
  if (processes.length === 0) throw new Error(`no process with pid ${pidText}`);
  const proc = processes[0];

  if (command === "front") {
    proc.frontmost = true;
    return "front";
  }
  if (command === "type") {
    proc.frontmost = true;
    delay(0.2);
    se.keystroke(rest[0]);
    return "typed";
  }
  if (command === "menu-quit") {
    proc.frontmost = true;
    delay(0.2);
    for (const item of proc.menuBars[0].menuBarItems()) {
      const quit = safe(
        () => item.menus[0].menuItems.whose({ name: { _beginsWith: "Quit" } })(),
        [],
      );
      if (quit.length > 0) {
        const name = quit[0].name();
        quit[0].click();
        return name;
      }
    }
    throw new Error("no Quit item in the app's menus");
  }
  if (command === "key-quit") {
    proc.frontmost = true;
    delay(0.2);
    se.keystroke("q", { using: "command down" });
    return "Command-Q";
  }

  const windows = proc.windows();
  if (windows.length === 0) throw new Error("the process has no window");
  const window = windows[0];

  if (command === "dump") {
    const lines = [];
    walk(window, (node) => {
      const parts = [node.role];
      if (node.name) parts.push(`name=${node.name}`);
      if (node.description) parts.push(`desc=${node.description}`);
      if (node.value) parts.push(`value=${node.value}`);
      if (node.placeholder) parts.push(`placeholder=${node.placeholder}`);
      lines.push("  ".repeat(node.depth) + parts.join(" | "));
      return false;
    });
    return lines.join("\n");
  }

  const [role, pattern] = rest;
  const node = find(window, role, pattern);
  if (command === "value") return node.value;
  if (command === "focus") {
    proc.frontmost = true;
    node.element.focused = true;
    return "focused";
  }
  if (command === "press") {
    try {
      node.element.actions.byName("AXPress").perform();
    } catch (_err) {
      se.click(node.element);
    }
    return "pressed";
  }
  throw new Error(`unknown command ${command}`);
}
