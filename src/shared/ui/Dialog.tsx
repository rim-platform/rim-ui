import { useEffect, useRef, useCallback, useId } from "react";
import { X } from "lucide-react";
import { isHTMLElement } from "../utils/realm";
import { cn } from "./cn";
import { trackOpenDialog } from "./hostDialogs";
import { useOwnWindow } from "./ownWindow";
import { Z } from "./zIndex";

/** The open dialogs of each document, the one on top last: only it answers Escape. */
const openDialogStacks = new WeakMap<Document, symbol[]>();

/** The open dialogs of `doc`, the one on top last. */
function openDialogStack(doc: Document): symbol[] {
  const stack = openDialogStacks.get(doc) ?? [];
  openDialogStacks.set(doc, stack);
  return stack;
}

/** Stops the page behind a dialog from scrolling, or lets it scroll again. */
function lockScroll(doc: Document, locked: boolean): void {
  doc.body.style.overflow = locked ? "hidden" : "";
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  maxWidth?: string;
  /** Closes only through the dialog's own buttons: no close icon, and a press on the backdrop or Escape does nothing. */
  persistent?: boolean;
  /** Heading level of the title, 3 by default. */
  titleLevel?: 2 | 3 | 4;
  /** Kept below the scrolling body, so a button row stays visible in a long dialog. */
  footer?: React.ReactNode;
  /** `alertdialog` for a confirmation of something that can't be undone; `dialog` by default. */
  role?: "dialog" | "alertdialog";
  /** Puts the focus on the dialog itself when it opens, so Enter presses none of its buttons. */
  focusPanel?: boolean;
  children: React.ReactNode;
}

/** Every open dialog's panel, of either role. */
const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';

export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({
  open,
  onClose,
  title,
  maxWidth = "max-w-sm",
  persistent = false,
  titleLevel = 3,
  footer,
  role = "dialog",
  focusPanel = false,
  children,
}: DialogProps) {
  const Heading = `h${titleLevel}` as const;
  const { win } = useOwnWindow();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<Element | null>(null);
  const wasOpenRef = useRef(false);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const persistentRef = useRef(persistent);
  useEffect(() => {
    onCloseRef.current = onClose;
    persistentRef.current = persistent;
  });

  // Saved while rendering, because a child's `autoFocus` takes focus before any effect runs. A
  // render that is thrown away and repeated saves the same element, so this stays safe.
  /* eslint-disable react-hooks/refs */
  if (open && !wasOpenRef.current) previousFocusRef.current = win.document.activeElement;
  wasOpenRef.current = open;
  /* eslint-enable react-hooks/refs */

  // Move focus into the panel and stop the body scrolling while open. On closing or unmounting,
  // focus goes back where it was, or into the dialog still open if that element is gone.
  useEffect(() => {
    if (!open) return;
    const doc = win.document;
    lockScroll(doc, true);
    if (focusPanel) panelRef.current?.focus();
    // Next frame, focus the first focusable unless focus is already inside (e.g. `autoFocus`)
    const frame = win.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel || panel.contains(doc.activeElement)) return;
      panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
    });
    return () => {
      win.cancelAnimationFrame(frame);
      lockScroll(doc, false);
      // Focus went with the panel. Leave it if something else, such as the next dialog, took it.
      // Kept, not cleared: a development build runs this cleanup once right after mounting, and
      // the real close still needs the element.
      const previous = previousFocusRef.current;
      if (doc.activeElement && doc.activeElement !== doc.body) return;
      if (isHTMLElement(previous) && previous.isConnected && previous !== doc.body) {
        previous.focus();
        return;
      }
      const dialogs = doc.querySelectorAll(DIALOG_SELECTOR);
      dialogs[dialogs.length - 1]?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
    };
  }, [open, win, focusPanel]);

  // Plugin frames go inert while a host dialog is open.
  useEffect(() => {
    if (!open) return;
    return trackOpenDialog(win);
  }, [open, win]);

  // Close on Escape, only the dialog on top: one opened over another closes alone.
  useEffect(() => {
    if (!open) return;
    const doc = win.document;
    const stack = openDialogStack(doc);
    const entry = Symbol("dialog");
    stack.push(entry);
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || stack[stack.length - 1] !== entry) return;
      if (!persistentRef.current) onCloseRef.current();
    }
    doc.addEventListener("keydown", handleKeyDown);
    return () => {
      doc.removeEventListener("keydown", handleKeyDown);
      stack.splice(stack.indexOf(entry), 1);
    };
  }, [open, win]);

  // Focus lost to the page, when the element it was on is removed: Tab brings it back in.
  useEffect(() => {
    if (!open) return;
    const doc = win.document;
    function handleLostFocus(e: KeyboardEvent) {
      if (e.key !== "Tab" || doc.activeElement !== doc.body) return;
      const dialogs = doc.querySelectorAll(DIALOG_SELECTOR);
      if (dialogs[dialogs.length - 1] !== panelRef.current) return;
      const first = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (!first) return;
      e.preventDefault();
      first.focus();
    }
    doc.addEventListener("keydown", handleLostFocus);
    return () => doc.removeEventListener("keydown", handleLostFocus);
  }, [open, win]);

  // Focus trap
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !panelRef.current) return;

    const focusable = panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = panelRef.current.ownerDocument.activeElement;

    if (e.shiftKey) {
      if (active === first || active === panelRef.current) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }, []);

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50"
        style={{ zIndex: Z.OVERLAY_BACKDROP }}
        onClick={persistent ? undefined : onClose}
      />

      {/* Container */}
      <div
        className="fixed inset-0 flex items-center justify-center p-4"
        style={{ zIndex: Z.OVERLAY_CONTENT }}
        // A press beside the panel keeps focus in it, so Tab stays in the dialog.
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) e.preventDefault();
        }}
      >
        <div
          ref={panelRef}
          role={role}
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={focusPanel ? -1 : undefined}
          onKeyDown={handleKeyDown}
          className={cn(
            "flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-xl border border-rim-line bg-rim-panel p-5 outline-none",
            maxWidth,
          )}
        >
          {/* Header */}
          <div className="mb-4 flex shrink-0 items-start justify-between gap-2">
            <Heading id={titleId} className="min-w-0 break-words text-sm font-medium text-rim-text">
              {title}
            </Heading>
            {!persistent && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="shrink-0 rounded p-1 text-rim-text-muted transition hover:text-rim-text"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Reaches into the panel's right padding, so its scrollbar lies beside the content. */}
          <div className="-m-1 -mr-4 min-h-0 flex-1 overflow-y-auto p-1 pr-4">{children}</div>
          {footer && <div className="shrink-0">{footer}</div>}
        </div>
      </div>
    </>
  );
}
