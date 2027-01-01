import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Bot, ShieldAlert, X } from "lucide-react";

import { CommandSensitivity } from "../../../core/graphql/generated/schema-types";
import { confirmShortcutLabel } from "../../../core/runtime/runtime";
import { cn } from "../../../shared/ui/cn";
import { trackOpenDialog } from "../../../shared/ui/hostDialogs";
import { InActiveWindow } from "../../../shared/ui/InActiveWindow";
import { useOwnWindow } from "../../../shared/ui/ownWindow";
import { Z } from "../../../shared/ui/zIndex";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { activeChatView } from "../../chat-view/chatView";
import { mainChatView } from "../../chat-view/mainChatView";
import {
  useConfirmationModalStore,
  type ConfirmationRequest,
} from "../state/confirmationModalStore";
import {
  formatArgValue,
  looksLikeSecret,
  maskForDisplay,
  REDACTED_PLACEHOLDER,
} from "./ConfirmCommandModal/argsMasker";
import {
  destinationInWords,
  idKindOfArg,
  useArgIdentity,
  workspaceArgOf,
  type ArgumentTypes,
} from "./ConfirmCommandModal/argIdentity";
import { detectCrossChannel } from "./ConfirmCommandModal/crossChannelDetector";
import { IdArgRow } from "./ConfirmCommandModal/IdArgRow";
import { MacroSteps } from "./ConfirmCommandModal/MacroSteps";
import { verbMatches } from "./ConfirmCommandModal/verbDeriver";
import {
  OUTSIDE_AGENT_ARM_MS,
  shownSensitivity,
  typedWordFor,
} from "./ConfirmCommandModal/confirmGuards";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ARG_DISPLAY_LIMIT = 10;
const ARG_VALUE_TRUNCATE_AT = 200;
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

interface SeverityVisuals {
  borderAccent: string;
  confirmBg: string;
  confirmHover: string;
  /** The text colour on the Confirm button and its shortcut hint. */
  confirmText: string;
  confirmLabel: string;
  srLabel: string;
  /** Block accidental dismiss (backdrop click) at MUTATING and above. */
  disableBackdropClose: boolean;
}

function severityVisuals(sev: CommandSensitivity | undefined): SeverityVisuals {
  switch (sev) {
    case CommandSensitivity.RESTRICTED:
      return {
        borderAccent: "border-l-rim-danger",
        confirmBg: "bg-rim-danger-solid",
        confirmHover: "hover:bg-rim-danger-solid/90",
        confirmText: "text-white",
        confirmLabel: "I understand — execute",
        srLabel: "Restricted action",
        disableBackdropClose: true,
      };
    case CommandSensitivity.MUTATING:
      return {
        borderAccent: "border-l-rim-signal",
        confirmBg: "bg-rim-signal",
        confirmHover: "hover:bg-rim-signal/90",
        confirmText: "text-rim-panel",
        confirmLabel: "Run anyway",
        srLabel: "Mutating action",
        disableBackdropClose: true,
      };
    case CommandSensitivity.SENSITIVE:
      return {
        borderAccent: "border-l-rim-signal",
        confirmBg: "bg-rim-signal",
        confirmHover: "hover:bg-rim-signal/90",
        confirmText: "text-rim-panel",
        confirmLabel: "Confirm",
        srLabel: "Sensitive action",
        disableBackdropClose: false,
      };
    case CommandSensitivity.SAFE:
    default:
      return {
        borderAccent: "border-l-rim-signal",
        confirmBg: "bg-rim-signal",
        confirmHover: "hover:bg-rim-signal/90",
        confirmText: "text-rim-panel",
        confirmLabel: "Confirm",
        srLabel: "Safe action",
        disableBackdropClose: false,
      };
  }
}

interface ContainerProps {
  request: ConfirmationRequest;
  onApprove: () => void;
  onReject: () => void;
}

/**
 * Confirmation dialog for a command the server holds with `CONFIRMATION_REQUIRED`, whether
 * the AI agent, the user or a program outside RIM started it. A `RESTRICTED` command needs its
 * verb typed first. For a program outside RIM, Confirm waits a second and the dialog shows exactly
 * what would go out. A command the user started is confirmed in the window they started it in.
 */
export function ConfirmCommandModal() {
  const request = useConfirmationModalStore((s) => s.request);
  const approve = useConfirmationModalStore((s) => s.approve);
  const reject = useConfirmationModalStore((s) => s.reject);

  if (!request) return null;
  const content = (
    <ConfirmCommandModalContent request={request} onApprove={approve} onReject={reject} />
  );
  return request.initiator === "user" ? <InActiveWindow>{content}</InActiveWindow> : content;
}

/** Keeps the page behind the dialog from scrolling until the returned function runs. */
function lockScroll(body: HTMLElement): () => void {
  body.style.overflow = "hidden";
  return () => {
    body.style.overflow = "";
  };
}

function ConfirmCommandModalContent({ request, onApprove, onReject }: ContainerProps) {
  const { win } = useOwnWindow();
  const byUser = request.initiator === "user";
  const [view] = useState(() => (byUser ? activeChatView() : mainChatView));
  const currentConversationId = useSyncExternalStore(
    view.subscribe,
    () => view.getState().conversationId,
  );

  const outside = request.outsideAgent;
  const fromOutside = outside !== undefined;
  const sensitivity = shownSensitivity(request);
  const visuals = useMemo(() => severityVisuals(sensitivity), [sensitivity]);
  const sameTurn = !!request.sameTurnAfterToolResult;
  const typedWord = useMemo(() => typedWordFor(request), [request]);
  const requireType = typedWord !== null;
  const expectedVerb = typedWord ?? "";

  const crossChannel = useMemo(
    () => detectCrossChannel(request.args, currentConversationId),
    [request.args, currentConversationId],
  );

  const maskedArgs = useMemo(() => maskForDisplay(request.args), [request.args]);
  const argsWorkspaceId = workspaceArgOf(request.args, request.argumentTypes);
  const destination = useArgIdentity(
    crossChannel && !fromOutside
      ? (idKindOfArg(crossChannel.argName, request.argumentTypes) ?? "conversation")
      : null,
    crossChannel?.targetId ?? null,
    argsWorkspaceId,
  );

  const [typedVerb, setTypedVerb] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const verbOk = !requireType || verbMatches(typedVerb, expectedVerb);
  // Compared with the request's token, so a new request is never armed by the previous one's wait.
  const [armedToken, setArmedToken] = useState<string | null>(null);
  const armed = !fromOutside || armedToken === request.token;
  const confirmEnabled = !submitting && verbOk && armed;

  // Refs for focus management.
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<Element | null>(null);
  const requestIdRef = useRef(request.token);

  // Reset typed verb if the request changes (token is the natural key).
  useEffect(() => {
    if (requestIdRef.current !== request.token) {
      setTypedVerb("");
      setSubmitting(false);
      requestIdRef.current = request.token;
    }
  }, [request.token]);

  useEffect(() => {
    if (!fromOutside) return;
    const t = setTimeout(() => setArmedToken(request.token), OUTSIDE_AGENT_ARM_MS);
    return () => clearTimeout(t);
  }, [fromOutside, request.token]);

  // Body scroll lock + focus restoration on unmount. Mirrors Dialog.
  useEffect(() => {
    previousFocusRef.current = win.document.activeElement;
    const unlockScroll = lockScroll(win.document.body);
    return () => {
      unlockScroll();
      const prev = previousFocusRef.current as HTMLElement | null;
      if (prev && typeof prev.focus === "function") prev.focus();
      previousFocusRef.current = null;
    };
  }, [win]);

  // Counted as a host dialog: plugin frames go inert and keybinds wait while it is open.
  useEffect(() => trackOpenDialog(win), [win]);

  // Initial focus → the header's close button, which cancels. Defer one
  // frame so the panel is in the DOM.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      cancelButtonRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Expiry handler: auto-close + reject when expiresAt passes while the
  // modal is open, so a stale modal never silently extends the window.
  useEffect(() => {
    const expiry = Date.parse(request.expiresAt);
    if (!Number.isFinite(expiry)) return;
    const ms = expiry - Date.now();
    if (ms <= 0) {
      onReject();
      return;
    }
    // A delay past the timer's 32-bit limit would fire at once.
    if (ms > MAX_TIMER_DELAY_MS) return;
    const t = setTimeout(() => onReject(), ms);
    return () => clearTimeout(t);
  }, [request.expiresAt, onReject]);

  // Document-level Esc handler (always cancels). Document-level so it works
  // even if focus has escaped the panel for any reason.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onReject();
      }
    }
    win.document.addEventListener("keydown", onKey);
    return () => win.document.removeEventListener("keydown", onKey);
  }, [onReject, win]);

  function handleConfirm() {
    if (!confirmEnabled) return;
    setSubmitting(true);
    onApprove();
  }

  // Keydown handler on the panel: focus trap + ⌘↵ / Ctrl+↵ submit.
  function onPanelKeyDown(e: React.KeyboardEvent) {
    if ((e.key === "Enter" && (e.metaKey || e.ctrlKey)) === true) {
      e.preventDefault();
      handleConfirm();
      return;
    }
    if (e.key === "Tab" && panelRef.current) {
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (e.shiftKey && win.document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && win.document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  // A dangerous command without a consequence line of its own is said to be dangerous.
  const subtitle =
    request.description ??
    (request.dangerous ? "This is a dangerous command." : request.nlDescription);
  const confirmText = request.dangerous ? "text-white" : visuals.confirmText;
  const titleId = `confirm-cmd-title-${request.token}`;
  const descId = `confirm-cmd-desc-${request.token}`;

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50"
        style={{ zIndex: Z.OVERLAY_BACKDROP }}
        onClick={visuals.disableBackdropClose ? undefined : onReject}
        data-testid="confirm-cmd-backdrop"
      />
      <div
        className="fixed inset-0 flex items-center justify-center p-4"
        style={{ zIndex: Z.OVERLAY_CONTENT }}
        // A click beside the panel keeps focus in it, so its keys and Tab go on working.
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) e.preventDefault();
        }}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descId}
          onKeyDown={onPanelKeyDown}
          data-dangerous={request.dangerous ? "true" : undefined}
          className={cn(
            "max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-rim-card-confirm-line border-l-4 bg-rim-card-confirm",
            request.dangerous ? "border-l-rim-danger" : visuals.borderAccent,
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-rim-card-confirm-line px-6 py-3">
            <div className="flex items-center gap-2">
              <ShieldAlert aria-hidden="true" className="h-4 w-4 text-rim-signal" />
              <RimSystemBadge />
              <span className="text-[10px] font-medium uppercase tracking-wide text-rim-text-muted">
                Confirm command
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded border border-rim-line px-1.5 py-0.5 text-[10px] uppercase text-rim-text-faint">
                Esc
              </span>
              <button
                ref={cancelButtonRef}
                type="button"
                aria-label="Close"
                onClick={onReject}
                className="rounded p-1 text-rim-text-muted transition hover:text-rim-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="space-y-4 px-6 py-5">
            {/* Title + subtitle */}
            <div>
              <h2 id={titleId} className="break-words text-xl font-medium text-rim-text">
                {outside
                  ? `${outside.name} wants to:`
                  : byUser
                    ? "Confirm:"
                    : "Assistant wants to:"}{" "}
                <span className="font-mono text-rim-warm">{request.toolName}</span>
              </h2>
              {/* `description` is the human-facing consequence line, written
                  for humans and not clamp-prone the way `nlDescription` (model-facing, tuned for
                  the LLM) can be. `nlDescription` remains the fallback for
                  commands without a `description`. */}
              {subtitle && (
                <p className="mt-1 line-clamp-2 text-sm text-rim-text-muted">{subtitle}</p>
              )}
            </div>

            {/* Hidden screen-reader description: severity, initiator, destination,
                tool-result origin, then the word to type */}
            <span id={descId} className="sr-only">
              {request.dangerous ? "Dangerous command. " : ""}
              {visuals.srLabel}.{" "}
              {outside
                ? "Initiated by a program outside RIM."
                : byUser
                  ? "Initiated by you."
                  : "Initiated by the assistant."}
              {crossChannel
                ? ` Destination differs from active conversation; will post in ${
                    fromOutside
                      ? `conversation ${crossChannel.targetId.slice(0, 8)}`
                      : destinationInWords(destination)
                  }.`
                : ""}
              {sameTurn
                ? " This action was suggested while the agent was reading external content."
                : ""}
              {requireType ? ` Type the word ${expectedVerb} to confirm.` : ""}
            </span>

            {/* Chips row: who proposed the command, when the agent did */}
            {!byUser && (
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide",
                    "bg-rim-accent-strong/30 text-rim-accent-strong",
                  )}
                  data-testid="initiator-chip"
                >
                  <Bot className="h-3 w-3" /> AGENT{fromOutside && " outside RIM"}
                </span>
                {fromOutside && <ExpiresIn key={request.token} expiresAt={request.expiresAt} />}
              </div>
            )}

            {/* Cross-channel warning chip: it guards against a command reaching another
             * conversation than the one in view. It names the destination and gives its id,
             * so two channels with one name can be told apart. */}
            {crossChannel && (
              <div
                className="flex items-start gap-2 rounded border border-rim-warm/40 bg-rim-warm/10 px-3 py-2 text-xs text-rim-warm"
                data-testid="cross-channel-chip"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div>
                  <div className="font-medium">Destination differs from active conversation</div>
                  {fromOutside ? (
                    <div className="text-rim-text-muted">
                      Will post in conversation {crossChannel.targetId.slice(0, 8)}…
                    </div>
                  ) : (
                    <div className="text-rim-text-muted">
                      <span className="break-words">
                        Will post in {destinationInWords(destination)}
                      </span>
                      <span className="block break-all font-mono text-[10px] text-rim-text-faint">
                        {showInvisibleCharacters(crossChannel.targetId)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tool-result-origin warning banner */}
            {sameTurn && (
              <div
                className="flex items-start gap-2 rounded border border-rim-danger/40 bg-rim-danger/10 px-3 py-2 text-xs text-rim-danger"
                data-testid="tool-result-warning"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div>
                  This action was suggested while the agent was reading external content.{" "}
                  <strong>Verify it matches your intent.</strong>
                </div>
              </div>
            )}

            {/* What a program outside RIM asks for, or the arguments block */}
            {outside ? (
              <OutsideAgentDetails outside={outside} />
            ) : (
              <ArgsBlock
                args={maskedArgs}
                argumentTypes={request.argumentTypes}
                workspaceId={argsWorkspaceId}
              />
            )}

            {/* What one of the person's macros will run, step by step */}
            <MacroSteps commandId={request.commandId} />

            {/* Type-to-confirm input */}
            {requireType && (
              <div data-testid="type-to-confirm-block">
                <div className="my-2 flex items-center gap-2 text-[10px] uppercase tracking-wide text-rim-text-faint">
                  <span className="h-px flex-1 bg-rim-line" />
                  <span>Type &quot;{expectedVerb}&quot; to confirm</span>
                  <span className="h-px flex-1 bg-rim-line" />
                </div>
                <input
                  type="text"
                  value={typedVerb}
                  onChange={(e) => setTypedVerb(e.target.value)}
                  className={cn(
                    "w-full rounded border bg-rim-void px-3 py-2 font-mono text-sm text-rim-text focus:outline-none",
                    verbOk
                      ? "border-rim-success focus:border-rim-success"
                      : "border-rim-line focus:border-rim-accent",
                  )}
                  // Bare Enter inside this input is a no-op; ⌘/Ctrl+Enter confirms.
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !(e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                    }
                  }}
                  aria-label={`Type ${expectedVerb} to enable confirm`}
                  data-testid="verb-input"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-rim-card-confirm-line px-6 py-3">
            <button
              type="button"
              onClick={onReject}
              className="rounded border border-rim-card-confirm-line bg-rim-void px-4 py-2 text-xs text-rim-text transition hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              aria-disabled={!confirmEnabled}
              disabled={!confirmEnabled}
              className={cn(
                "inline-flex items-center gap-2 rounded px-4 py-2 text-xs font-medium transition",
                request.dangerous
                  ? "bg-rim-danger-solid hover:bg-rim-danger-solid/90"
                  : cn(visuals.confirmBg, visuals.confirmHover),
                confirmText,
                !confirmEnabled && "cursor-not-allowed opacity-50",
              )}
              data-testid="confirm-button"
            >
              {submitting ? (
                <span>Executing…</span>
              ) : (
                <>
                  <span>{outside?.text === undefined ? visuals.confirmLabel : "Send"}</span>
                  <span className={confirmText}>{confirmShortcutLabel()}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Static `[RIM]` system badge marking the dialog as RIM's own, with a
 * tooltip explaining its provenance.
 */
function RimSystemBadge() {
  return (
    <span
      title="Verified RIM system dialog"
      className="rounded border border-rim-accent/40 bg-rim-accent/10 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-rim-accent"
      data-testid="rim-system-badge"
    >
      RIM
    </span>
  );
}

function secondsUntil(time: number): number {
  return Math.max(0, Math.ceil((time - Date.now()) / 1000));
}

/** The seconds left until `expiresAt`, updating each second. */
function ExpiresIn({ expiresAt }: { expiresAt: string }) {
  const expiry = Date.parse(expiresAt);
  const [left, setLeft] = useState(() => secondsUntil(expiry));

  useEffect(() => {
    const t = setInterval(() => setLeft(secondsUntil(expiry)), 1000);
    return () => clearInterval(t);
  }, [expiry]);

  if (!Number.isFinite(expiry)) return null;
  return (
    <span className="text-xs text-rim-text-muted" data-testid="outside-agent-expiry">
      Expires in {left} s
    </span>
  );
}

/** How long a text is, so what lies below a scrolled box isn't missed. */
function textSize(text: string): string {
  const lines = text.split("\n").length;
  const characters = Array.from(text).length;
  return `${lines} ${lines === 1 ? "line" : "lines"}, ${characters} ${characters === 1 ? "character" : "characters"}`;
}

/**
 * The arguments a program outside RIM asks to run a command with, each one whole, in a box that
 * scrolls. The program chose them, so nothing is hidden: one that looks like a secret is shown
 * with a note saying so.
 */
function OutsideAgentArgs({ args }: { args: Record<string, unknown> }) {
  const shown = useMemo(
    () =>
      Object.entries(args).map(
        ([name, value]) =>
          [
            showInvisibleCharacters(name),
            showInvisibleCharacters(formatArgValue(value)),
            looksLikeSecret(name, value),
          ] as const,
      ),
    [args],
  );
  if (shown.length === 0) {
    return (
      <div className="text-xs italic text-rim-text-faint" data-testid="outside-agent-args">
        (no arguments)
      </div>
    );
  }
  return (
    <>
      <div className="text-xs text-rim-text-muted" data-testid="outside-agent-args-size">
        {textSize(shown.map(([, value]) => value).join("\n"))}
      </div>
      <dl
        role="group"
        aria-label="The arguments"
        tabIndex={0}
        className="max-h-64 space-y-1 overflow-y-auto rounded border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text"
        data-testid="outside-agent-args"
      >
        {shown.map(([name, value, secret]) => (
          <div key={name}>
            <dt className="break-words font-mono text-xs text-rim-text-muted">{name}</dt>
            <dd className="whitespace-pre-wrap break-words">{value}</dd>
            {secret && (
              <dd className="text-xs text-rim-warm" data-testid="outside-agent-arg-secret-note">
                Looks like a secret: approving passes it on as shown.
              </dd>
            )}
          </div>
        ))}
      </dl>
    </>
  );
}

/**
 * What a program outside RIM asks to do: the warning, what it acts on, what a plugin's author says
 * about it, and the whole text or arguments. Text is rendered as plain text, with invisible
 * characters shown by name; what is sent stays exact.
 */
function OutsideAgentDetails({
  outside,
}: {
  outside: NonNullable<ConfirmationRequest["outsideAgent"]>;
}) {
  const shownText = useMemo(
    () => (outside.text === undefined ? null : showInvisibleCharacters(outside.text)),
    [outside.text],
  );
  return (
    <>
      <div
        className="flex items-start gap-2 rounded border border-rim-warm/40 bg-rim-warm/10 px-3 py-2 text-xs text-rim-warm"
        data-testid="outside-agent-warning"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <div>
          This came from a program outside RIM. It may have read text meant to steer it, so check
          that this is what you want.
        </div>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {outside.target.map(({ label, value }) => (
          <Fragment key={label}>
            <dt className="text-rim-text-muted">{label}</dt>
            <dd className="break-words text-rim-text">{showInvisibleCharacters(value)}</dd>
          </Fragment>
        ))}
      </dl>
      {outside.pluginWords && (
        <div
          role="group"
          aria-label="In the plugin's words"
          tabIndex={0}
          className="max-h-32 overflow-y-auto text-sm"
          data-testid="outside-agent-plugin-words"
        >
          <div className="text-xs text-rim-text-muted">In the plugin&apos;s words:</div>
          <div className="whitespace-pre-wrap break-words text-rim-text">
            {showInvisibleCharacters(outside.pluginWords.title)}
          </div>
          <div className="whitespace-pre-wrap break-words text-xs text-rim-text-muted">
            {showInvisibleCharacters(outside.pluginWords.description)}
          </div>
        </div>
      )}
      {outside.args !== undefined && <OutsideAgentArgs args={outside.args} />}
      {shownText !== null && (
        <div className="text-xs text-rim-text-muted" data-testid="outside-agent-text-size">
          {textSize(outside.text ?? "")}
        </div>
      )}
      {shownText !== null && (
        <div
          role="group"
          aria-label="The text to send"
          tabIndex={0}
          className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text"
          data-testid="outside-agent-text"
        >
          {shownText}
        </div>
      )}
    </>
  );
}

function ArgsBlock({
  args,
  argumentTypes,
  workspaceId,
}: {
  args: Record<string, unknown>;
  argumentTypes?: ArgumentTypes;
  workspaceId: string | null;
}) {
  const entries = Object.entries(args);
  const visible = entries.slice(0, ARG_DISPLAY_LIMIT);
  const overflow = entries.length - visible.length;

  return (
    <div data-testid="args-block">
      <div className="my-2 flex items-center gap-2 text-[10px] uppercase tracking-wide text-rim-text-faint">
        <span className="h-px flex-1 bg-rim-line" />
        <span>Arguments</span>
        <span className="h-px flex-1 bg-rim-line" />
      </div>
      {entries.length === 0 ? (
        <div className="text-xs italic text-rim-text-faint">(no arguments)</div>
      ) : (
        <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-1">
          {visible.map(([k, v]) => {
            const formatted = formatArgValue(v);
            const truncated =
              formatted.length > ARG_VALUE_TRUNCATE_AT
                ? formatted.slice(0, ARG_VALUE_TRUNCATE_AT) + "…"
                : formatted;
            const isRedacted = formatted === REDACTED_PLACEHOLDER;
            const kind = isRedacted || typeof v !== "string" ? null : idKindOfArg(k, argumentTypes);
            if (kind && v) {
              return (
                <IdArgRow
                  key={k}
                  argName={k}
                  kind={kind}
                  id={truncated}
                  workspaceId={workspaceId}
                />
              );
            }
            return <ArgRow key={k} keyName={k} display={truncated} redacted={isRedacted} />;
          })}
          {overflow > 0 && (
            <>
              <dt className="font-mono text-xs text-rim-text-muted">…</dt>
              <dd className="font-mono text-xs text-rim-text-faint">
                +{overflow} more argument{overflow === 1 ? "" : "s"}
              </dd>
            </>
          )}
        </dl>
      )}
    </div>
  );
}

function ArgRow({
  keyName,
  display,
  redacted,
}: {
  keyName: string;
  display: string;
  redacted: boolean;
}) {
  return (
    <>
      <dt className="break-words font-mono text-xs text-rim-text-muted">{keyName}</dt>
      <dd
        className="break-words font-mono text-xs text-rim-text"
        aria-label={redacted ? "redacted" : undefined}
      >
        {showInvisibleCharacters(display)}
      </dd>
    </>
  );
}
