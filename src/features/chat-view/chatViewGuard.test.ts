/**
 * The components of a chat are drawn in the main window and in small ones, so they read the chat
 * from the view they are drawn in, and look for elements in its document. This finds the ones that
 * read the main window's stores, or search the main window's document, instead.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { useShellStore } from "../../shell/state/useShellStore";
import { useMembersPanelStore } from "../conversations/state/useMembersPanelStore";
import { useLensStore } from "../lenses/state/useLensStore";
import { useSearchOverlayStore } from "../messages/state/useSearchOverlayStore";
import { useWorkspaceStore } from "../workspaces/state/useWorkspaceStore";

const SRC = join(process.cwd(), "src");

/** What is drawn in every window that shows a chat. */
const CHAT_SOURCES = [
  "features/messages",
  "features/threads",
  "features/lenses",
  "shell/components/ConversationHeader.tsx",
];

/** The fields of each store that say what the main window's chat shows, and their setters. */
const CHAT_FIELDS: Record<string, readonly string[]> = {
  useShellStore: [
    "selectedConversationId",
    "setSelectedConversationId",
    "selectedRootMessageId",
    "isThreadOpen",
    "lastClosedThreadId",
    "openThreadForMessage",
    "closeThread",
    "focusedSurface",
    "setFocusedSurface",
    "editingMessageId",
    "setEditingMessageId",
    "highlightedMessageId",
    "setHighlightedMessageId",
    "navigationMode",
    "setNavigationMode",
    "pinnedPanelOpen",
    "setPinnedPanelOpen",
    "botsPanelOpen",
    "setBotsPanelOpen",
    "showInviteDialog",
    "setShowInviteDialog",
  ],
  useWorkspaceStore: ["workspaceId", "setWorkspaceId"],
  useMembersPanelStore: ["open", "setOpen", "toggle", "invitingIn", "openInvite", "closeInvite"],
  useLensStore: ["lensPickerOpen", "setLensPickerOpen"],
  useSearchOverlayStore: ["isOpen", "query", "scope", "setQuery", "openWithScope", "close"],
};

/** What may read the main window's chat, as `file: what`, and why. */
const ALLOWED: Record<string, string> = {
  "features/messages/components/Composer.tsx: useShellStore.selectedConversationId":
    "only a composer in the main window asks whether the app moved on from it",
  "features/messages/components/Composer.tsx: useWorkspaceStore.workspaceId":
    "only a composer in the main window asks whether the app moved on from it",
  "features/messages/components/Composer.tsx: useShellStore.setSelectedConversationId":
    "opens the conversation a draft direct message started, which only the main window drafts",
  "features/messages/components/ComposerInput.tsx: useWorkspaceStore.workspaceId":
    "a key does the same in every window, as the workspace open in the main one has it",
  "features/messages/runtime/openMessage.ts: useShellStore.setSelectedConversationId":
    "opens a conversation that no small window shows, in the main window",
  "features/messages/runtime/openMessage.ts: useWorkspaceStore.workspaceId":
    "opens a conversation that no small window shows, in the main window",
  "features/messages/runtime/openMessage.ts: useWorkspaceStore.setWorkspaceId":
    "opens a conversation that no small window shows, in the main window",
  "features/messages/utils/slashCommands.ts: useWorkspaceStore.workspaceId":
    "sends a typed macro with the workspace open in the main window",
};

const FINDERS = new Set(["querySelector", "querySelectorAll", "getElementById"]);

/** The store whose state `node` is, as `useShellStore.getState()` or `useShellStore()`. */
function storeOfState(node: ts.Node): string | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  const callee = node.expression;
  if (ts.isIdentifier(callee) && node.arguments.length === 0) return storeNamed(callee);
  return ts.isPropertyAccessExpression(callee) && callee.name.text === "getState"
    ? storeNamed(callee.expression)
    : undefined;
}

function storeNamed(node: ts.Node): string | undefined {
  return ts.isIdentifier(node) && node.text in CHAT_FIELDS ? node.text : undefined;
}

/** The store `call` hands a function its state: a hook with a selector, or `subscribe`. */
function storeCalled(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  return (
    storeNamed(callee) ??
    (ts.isPropertyAccessExpression(callee) &&
    (callee.name.text === "subscribe" || callee.name.text === "setState")
      ? storeNamed(callee.expression)
      : undefined)
  );
}

/** What `source` reads of the main window's chat: `store.field`, or `document.querySelector`. */
function offencesIn(source: string, fileName = "sample.tsx"): string[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found = new Set<string>();

  function note(store: string, field: string) {
    if (CHAT_FIELDS[store].includes(field)) found.add(`${store}.${field}`);
  }

  /**
   * Notes the fields `name` takes out of the state of `store`, or that it holds that state; a
   * name that holds something else no longer does.
   */
  function bind(holders: Map<string, string>, name: ts.BindingName, store: string | undefined) {
    if (ts.isIdentifier(name)) {
      if (store) holders.set(name.text, store);
      else holders.delete(name.text);
    } else if (store && ts.isObjectBindingPattern(name)) {
      for (const element of name.elements) {
        note(store, (element.propertyName ?? element.name).getText(file));
      }
    }
  }

  /** Looks at `node`, where the names in `outer` hold a store's state. */
  function visit(node: ts.Node, outer: ReadonlyMap<string, string>) {
    const holders = new Map(outer);
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const call = node.parent;
      const store =
        ts.isCallExpression(call) && call.arguments.includes(node) ? storeCalled(call) : undefined;
      for (const parameter of node.parameters) bind(holders, parameter.name, store);
    }
    if (ts.isSourceFile(node) || ts.isBlock(node)) {
      for (const statement of node.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const { name, initializer } of statement.declarationList.declarations) {
          bind(holders, name, initializer && storeOfState(initializer));
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const store = storeCalled(node);
      for (const argument of store ? node.arguments : []) {
        if (ts.isObjectLiteralExpression(argument)) {
          for (const { name } of argument.properties) if (name) note(store!, name.getText(file));
        } else if (ts.isIdentifier(argument)) {
          // A selector written elsewhere: what it reads cannot be told here.
          found.add(`${store}(${argument.text})`);
        }
      }
    }
    if (ts.isPropertyAccessExpression(node)) {
      const { expression, name } = node;
      const store =
        storeOfState(expression) ??
        (ts.isIdentifier(expression) ? holders.get(expression.text) : undefined);
      if (store) note(store, name.text);
      if (
        FINDERS.has(name.text) &&
        /^((window|globalThis)\.)?document$/.test(expression.getText(file))
      ) {
        found.add(`document.${name.text}`);
      }
    }
    ts.forEachChild(node, (child) => visit(child, holders));
  }

  visit(file, new Map());
  return [...found].sort();
}

/** The sources under `path`, without the tests and their fixtures. */
function sourcesUnder(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return entry.name.startsWith("__") ? [] : sourcesUnder(join(path, entry.name));
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [join(path, entry.name)]
      : [];
  });
}

describe("the chat's components", () => {
  const found = CHAT_SOURCES.flatMap((source) => sourcesUnder(join(SRC, source))).flatMap((path) =>
    offencesIn(readFileSync(path, "utf8"), path).map(
      (what) => `${relative(SRC, path).split(sep).join("/")}: ${what}`,
    ),
  );

  it("read the chat from the view they are drawn in", () => {
    expect(found.filter((offence) => !(offence in ALLOWED))).toEqual([]);
  });

  it("need every exception listed", () => {
    expect(Object.keys(ALLOWED).filter((allowed) => !found.includes(allowed))).toEqual([]);
  });

  it("are checked for fields the stores have", () => {
    const stores = {
      useShellStore,
      useWorkspaceStore,
      useMembersPanelStore,
      useLensStore,
      useSearchOverlayStore,
    };
    for (const [name, store] of Object.entries(stores)) {
      expect(Object.keys(store.getState()), name).toEqual(
        expect.arrayContaining([...CHAT_FIELDS[name]]),
      );
    }
  });
});

describe("the check itself", () => {
  it.each([
    ["a selector", "useShellStore((s) => s.navigationMode)", "useShellStore.navigationMode"],
    [
      "a selector with a body",
      "useShellStore((s) => { return s.isThreadOpen ? 1 : 0; })",
      "useShellStore.isThreadOpen",
    ],
    [
      "a selector that takes fields apart",
      "useShellStore(({ closeThread }) => closeThread)",
      "useShellStore.closeThread",
    ],
    [
      "the state read at once",
      'useShellStore.getState().setSelectedConversationId("c")',
      "useShellStore.setSelectedConversationId",
    ],
    [
      "the state kept under a name",
      "const shell = useShellStore.getState(); shell.setNavigationMode(true);",
      "useShellStore.setNavigationMode",
    ],
    [
      "fields taken out of the state",
      "const { selectedConversationId: id } = useShellStore.getState();",
      "useShellStore.selectedConversationId",
    ],
    [
      "a subscription",
      "useShellStore.subscribe((state, prev) => prev.navigationMode)",
      "useShellStore.navigationMode",
    ],
    [
      "a write",
      "useShellStore.setState({ highlightedMessageId: null })",
      "useShellStore.highlightedMessageId",
    ],
    ["a selector from elsewhere", "useShellStore(shown)", "useShellStore(shown)"],
    [
      "the open workspace",
      "useWorkspaceStore((s) => s.workspaceId)",
      "useWorkspaceStore.workspaceId",
    ],
    ["an element", 'document.querySelector<HTMLElement>("[data-x]")', "document.querySelector"],
    ["elements", 'window.document.querySelectorAll("[data-x]")', "document.querySelectorAll"],
  ])("finds %s", (_what, source, offence) => {
    expect(offencesIn(source)).toEqual([offence]);
  });

  it.each([
    ["the view", "useChatView((s) => s.navigationMode)"],
    ["an element of the view's window", 'view.document.querySelector("[data-x]")'],
    ["an app-wide field", "useShellStore((s) => s.displayDensity)"],
    [
      "the view under a name a store's state has elsewhere",
      "useShellStore((s) => s.displayDensity); useChatView((s) => s.navigationMode)",
    ],
    ["a comment", "// useShellStore.getState().navigationMode and document.querySelector()"],
  ])("leaves %s", (_what, source) => {
    expect(offencesIn(source)).toEqual([]);
  });
});
