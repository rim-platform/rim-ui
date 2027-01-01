import { useEffect, useRef, type ReactNode } from "react";
import { useRuntime } from "../../../core/runtime/RuntimeProvider";
import { detectOs } from "../../../core/runtime/runtime";
import { logger } from "../../../core/logger";
import { useShellStore } from "../../../shell/state/useShellStore";
import { hasPanelToClose, pageInFront } from "../../../shell/state/closeTopPanel";
import { activeSessionKey } from "../../agents/runtime/activeSession";
import {
  escapeJustCancelled,
  noteEscapeCancel,
  shownRunningTurn,
} from "../../agents/runtime/sessionTurn";
import { sessionWindowOf } from "../../agents/runtime/sessionWindow";
import { showWrapUp, useWrapUpStore } from "../../projects/state/useWrapUpStore";
import { activeChatView } from "../../chat-view/chatView";
import { continueInMainWindow } from "../../windows/runtime/showMainWindow";
import { useSmallWindowsStore } from "../../windows/state/useSmallWindowsStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { useCommands, useExecuteCommandMutation } from "../api/useCommands";
import { useCommandsWithMacros } from "../../macros/api/useMacroCommands";
import {
  isKeystrokeRecorder,
  parseKeystroke,
  matchKeybind,
  surfaceToContext,
} from "./keybindEngine";
import { dispatchCommand } from "./commandDispatcher";
import { showCommandOutcome } from "./commandOutcome";
import { showCommandRefusal } from "./refusal";
import { currentCommandContext } from "./commandContext";
import { goToCommandWindow } from "./commandWindow";
import { useCommandStore } from "../state/useCommandStore";
import { useCommandResultStore } from "../state/useCommandResultStore";
import { useSearchOverlayStore } from "../../messages/state/useSearchOverlayStore";
import { useAgentStore } from "../../agent/state/useAgentStore";
import { isTextEntry } from "../../../shared/ui/focusNavigation";
import { hostDialogOpen } from "../../../shared/ui/hostDialogs";
import { activeWindowId, onAppWindow, type AppWindow } from "../../../shared/utils/appWindows";
import { isElement } from "../../../shared/utils/realm";
import { useEffectiveKeybinds } from "./effectiveKeybinds";
import { vimModeEnabled } from "../state/useKeybindProfileStore";
import { toast } from "../../../shared/toast";
import { keybindCommand, keybindCommandTitle } from "./keybindCommand";
import { installVimLayer } from "./vimLayer";
import { CommandInitiator } from "../../../core/graphql/generated/schema-types";
import { keybindAnswersWaitingAgent } from "./appCommands/agents";
import {
  CANCEL_AGENT_TURN,
  ONCE_PER_PRESS_COMMAND_IDS,
  SMALL_WINDOW_COMMAND_IDS,
} from "./appCommands/agentCommandIds";

interface KeybindProviderProps {
  children: ReactNode;
}

/**
 * Text-editing chords that keep their editing meaning inside a text field, even when a global
 * keybind uses them: word jumps, word deletes, select all, clipboard, undo and redo.
 */
const TEXT_EDITING_KEYSTROKES = new Set([
  "Ctrl+ArrowLeft",
  "Ctrl+ArrowRight",
  "Ctrl+Shift+ArrowLeft",
  "Ctrl+Shift+ArrowRight",
  "Ctrl+Backspace",
  "Ctrl+Delete",
  "Ctrl+A",
  "Ctrl+C",
  "Ctrl+V",
  "Ctrl+X",
  "Ctrl+Z",
  "Ctrl+Shift+Z",
  "Ctrl+Y",
]);

/** Option+Arrow word jumps on macOS, kept by a text field there. */
const MAC_TEXT_EDITING_KEYSTROKES = new Set([
  "Alt+ArrowLeft",
  "Alt+ArrowRight",
  "Shift+Alt+ArrowLeft",
  "Shift+Alt+ArrowRight",
]);

/** Whether a dialog or menu of the host is open in a window; Escape then belongs to it. */
function hostOverlayOpen(win: Window): boolean {
  return win.document.querySelector('[role="dialog"], [aria-modal="true"], [role="menu"]') !== null;
}

/**
 * What an Escape does with an agent session's page in front: `leave` it to what has focus, `eat`
 * it, `cancel` the running turn, or close the `page`.
 *
 * @param inText - Whether it was pressed in a text field.
 */
function escapeOnSession(event: KeyboardEvent, inText: boolean) {
  const running = shownRunningTurn() !== null;
  // The Escape stays with an input method composing, and with Vim's leaving of a field.
  if (running && (event.isComposing || (vimModeEnabled() && inText))) return "leave";
  const now = Date.now();
  // A held key, or a second press right after a cancel, must not also leave the page.
  if (event.repeat || escapeJustCancelled(now)) return "eat";
  if (!running) return "page";
  noteEscapeCancel(now);
  return "cancel";
}

/**
 * What the key that closes panels does in a small window: closes the session's handoff note, else
 * as {@link escapeOnSession} says, but there is no page to leave.
 *
 * @param inText - Whether it was pressed in a text field.
 */
function escapeInSmallWindow(event: KeyboardEvent, win: Window, inText: boolean) {
  if (event.key !== "Escape" || hostOverlayOpen(win)) return "leave";
  const key = activeSessionKey();
  if (key !== null && useWrapUpStore.getState().wrapUps[key]?.shown) {
    showWrapUp(key, false);
    return "eat";
  }
  const does = escapeOnSession(event, inText);
  return does === "page" ? "leave" : does;
}

/**
 * Runs the keybinds pressed in any RIM window while the main one has a workspace open or a small
 * window is open. `children` stay mounted whether or not the keybinds run.
 */
export function KeybindProvider({ children }: KeybindProviderProps) {
  const workspaceOpen = useWorkspaceStore((s) => s.workspaceId !== null);
  const smallWindowOpen = useSmallWindowsStore((s) => s.windows.length > 0);
  return (
    <>
      {children}
      {(workspaceOpen || smallWindowOpen) && <Keybinds workspaceOpen={workspaceOpen} />}
    </>
  );
}

/**
 * The key listeners of every RIM window.
 *
 * @param workspaceOpen - Whether the main window has a workspace open. Without one its keys run
 *   nothing, nor do those of a small window that act on the main one.
 */
function Keybinds({ workspaceOpen }: { workspaceOpen: boolean }) {
  const { capabilities } = useRuntime();
  const focusedSurface = useShellStore((s) => s.focusedSurface);

  const resolvedKeybinds = useEffectiveKeybinds(true);
  const { data: keybindCommands } = useCommandsWithMacros("KEYBIND_PICKER");
  const { data: paletteCommands } = useCommands("PALETTE");
  const executeCommandMutation = useExecuteCommandMutation();
  const executeMutationRef = useRef(executeCommandMutation);
  executeMutationRef.current = executeCommandMutation;

  const handleKeyDownRef = useRef<(event: KeyboardEvent, appWindow: AppWindow) => void>(() => {});
  handleKeyDownRef.current = (event, { id: windowId, win }) => {
    const inSmallWindow = windowId !== null;
    if (!workspaceOpen && !inSmallWindow) return;
    if (isKeystrokeRecorder(event.target)) return;
    // A host dialog owns the keyboard: no keybind runs, the palette's included, until it closes,
    // except one answering the agent request or connection the dialog asks about.
    const dialogOpen = hostDialogOpen(win);
    const isTextInput = isTextEntry(event.target as Element);

    const keystroke = parseKeystroke(event);
    if (!keystroke) return;

    // The chat of a small window, or `null` in the main window and where a session is shown.
    const chat = inSmallWindow ? activeChatView() : null;
    const inChatWindow = chat !== null && chat.windowId !== null;
    const inSessionWindow = inSmallWindow && !inChatWindow;
    const surface = inChatWindow ? chat.getState().focusedSurface : focusedSurface;
    const context = inSessionWindow ? "GLOBAL" : surfaceToContext(surface);

    // In a text field, a key that types a character and the text-editing chords stay with the
    // field: only a binding made for that very context can take one. Other keys match the
    // context's bindings and the global ones.
    const typesCharacter =
      event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    const keepInField =
      isTextInput &&
      (typesCharacter ||
        TEXT_EDITING_KEYSTROKES.has(keystroke) ||
        (MAC_TEXT_EDITING_KEYSTROKES.has(keystroke) && detectOs() === "macos"));
    const match = keepInField
      ? context === "GLOBAL"
        ? null
        : matchKeybind(
            keystroke,
            context,
            resolvedKeybinds.filter((kb) => kb.context === context),
          )
      : matchKeybind(keystroke, context, resolvedKeybinds);

    if (!match) return;
    if (dialogOpen && !keybindAnswersWaitingAgent(match.commandId)) return;

    // A held key runs these once, and the repeats reach nothing else.
    if (event.repeat && ONCE_PER_PRESS_COMMAND_IDS.has(match.commandId)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    // What the key runs: an Escape on an agent session's page may cancel its turn instead.
    let commandId = match.commandId;
    let presetArgs = (match.presetArgs ?? undefined) as Record<string, unknown> | undefined;

    // If an overlay/dialog is open, let it handle Escape instead of dispatching close_panel
    if (match.commandId === "workspace.close_panel") {
      // A composer's open suggestion list, or an inline prompt that answers Escape, takes it first.
      if (
        isElement(event.target) &&
        event.target.closest("[data-suggestions-open], [data-owns-escape]")
      )
        return;
      if (inSessionWindow) {
        const does = escapeInSmallWindow(event, win, isTextInput);
        if (does === "leave") return;
        if (does === "eat") {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        commandId = CANCEL_AGENT_TURN;
        presetArgs = undefined;
      }
    }
    // Escape closes the panel in front in a chat's window, never the window; its search closes
    // itself, as an overlay does.
    if (commandId === "workspace.close_panel" && inChatWindow) {
      if (hostOverlayOpen(win) || chat.getState().searchOpen || !hasPanelToClose(chat)) return;
    }
    if (commandId === "workspace.close_panel" && !inSmallWindow) {
      const shell = useShellStore.getState();
      const overlayOpen =
        useCommandStore.getState().isCommandPaletteOpen ||
        useSearchOverlayStore.getState().isOpen ||
        useCommandResultStore.getState().view !== null ||
        useAgentStore.getState().isOpen ||
        shell.showNewChannelDialog ||
        shell.showNewMessagePicker ||
        shell.showInviteDialog ||
        hostOverlayOpen(win);
      if (overlayOpen) {
        return;
      }
      // When nothing needs closing, let the event fall through completely so the
      // ComposerInput's own Escape handler (or message list handler) can
      // process it naturally.
      if (!hasPanelToClose()) {
        return;
      }
      // The note in place of a session that is in a window of its own closes as any page does.
      const surface = shell.mainSurface;
      if (
        event.key === "Escape" &&
        pageInFront() &&
        surface.kind === "agent-session" &&
        sessionWindowOf(surface.key) === null
      ) {
        const does = escapeOnSession(event, isTextInput);
        if (does === "leave") return;
        if (does === "eat") {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (does === "cancel") {
          commandId = CANCEL_AGENT_TURN;
          presetArgs = undefined;
        }
      }
    }

    logger.debug(`[RIM:Keybind] Matched: ${keystroke} → ${commandId}`);

    event.preventDefault();
    event.stopPropagation();

    // The command acts where the key was pressed, also when it goes on in another window, as what
    // a small window does not answer does in the main one. A retry runs there too, wherever the
    // person is by then.
    const commandContext = currentCommandContext();
    if (inSessionWindow && !SMALL_WINDOW_COMMAND_IDS.has(commandId)) continueInMainWindow();
    goToCommandWindow(commandId, commandContext, presetArgs);
    if (inSmallWindow && activeWindowId() === null) {
      if (!workspaceOpen) return;
      if (hostDialogOpen() && !keybindAnswersWaitingAgent(commandId)) return;
    }

    const command = keybindCommand(commandId, keybindCommands, paletteCommands);
    if (!command) {
      toast.error(`${keybindCommandTitle(commandId)}: This command isn't available here`);
      return;
    }

    // A search with its query given opens the search overlay on that query.
    const presetQuery = presetArgs?.query;
    if (
      commandId === "chat.search_messages" &&
      typeof presetQuery === "string" &&
      presetQuery.trim() !== ""
    ) {
      useSearchOverlayStore.getState().openWithScope({ kind: "all" }, presetQuery);
      return;
    }

    const run = (args: Record<string, unknown> | undefined) => {
      // The arguments it ran with, with any the argument form asked for.
      let ranWith = args;
      const execute = (input: Parameters<typeof executeMutationRef.current.mutateAsync>[0]) =>
        executeMutationRef.current.mutateAsync({ ...input, initiator: CommandInitiator.KEYBIND });
      // Saved arguments are used as given, as a macro step's are: a server command runs with
      // them even when this app has a dialog for it, which opens only when none are saved.
      dispatchCommand(command, execute, {
        args,
        commandContext,
        typedArgs: true,
        askForArguments: true,
        onArguments: (filled) => {
          ranWith = filled;
        },
      })
        .then((result) => showCommandOutcome(command, result, ranWith, commandContext))
        .catch((err: unknown) => {
          logger.warn(`[RIM:Keybind] ${commandId} failed`, err);
          showCommandRefusal(command.title, err, () => run(ranWith));
        });
    };
    run(presetArgs);
  };

  useEffect(() => {
    if (!capabilities.deviceLocalKeybinds) return;

    // The Vim layer listens first, so a key it takes never reaches the keybinds.
    const removeVimLayer = workspaceOpen ? installVimLayer() : undefined;
    const stopListening = onAppWindow((appWindow) => {
      const { win } = appWindow;
      const stableHandler = (event: KeyboardEvent) => handleKeyDownRef.current(event, appWindow);
      win.addEventListener("keydown", stableHandler, true);
      return () => win.removeEventListener("keydown", stableHandler, true);
    });
    return () => {
      removeVimLayer?.();
      stopListening();
    };
  }, [capabilities.deviceLocalKeybinds, workspaceOpen]);

  return null;
}
