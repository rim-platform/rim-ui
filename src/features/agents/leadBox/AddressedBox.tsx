import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { SquareTerminal, X } from "lucide-react";

import { useOwnWindow } from "../../../shared/ui/ownWindow";
import { useChatViewApi } from "../../chat-view/useChatView";
import { useDraftStore } from "../../messages/state/useDraftStore";
import { FIELD_CLASS } from "../components/sessions/sessionText";
import { cancelBoxStart } from "./startFromBox";
import { useLeadBoxStore } from "./useLeadBoxStore";

interface AddressedBoxProps {
  /** The key the box is kept under, and the message box its draft. */
  textKey: string;
  text: string;
  /** The channel's name with its "#", as it is shown. */
  channel: string;
  /** Whether the box is in a thread and not in the channel itself. */
  inThread: boolean;
  /** Who it writes to, which is also its accessible name. */
  title: string;
  /** What follows the title in a quieter colour. */
  detail: string | null;
  /** What is read out when the box opens; empty for nothing. */
  announcement: string;
  /** The field's accessible name. */
  fieldLabel: string;
  placeholder: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onSubmit: () => void;
  /** Runs on Escape before the box is left; returns true when it did something else with it. */
  onEscape?: () => boolean;
  /** Called when the box gives its place back to the message box while it has the focus. */
  onHandBack?: () => void;
  /** What the box says above its field. */
  children: ReactNode;
  /** The buttons beside the field. */
  buttons: ReactNode;
}

/**
 * The panel of a message box addressed to a lead: who it writes to, that nothing is posted, the
 * field and its keys. Enter submits and Shift+Enter adds a line. Escape and the X button give the
 * text back to the message box, unsent.
 */
export function AddressedBox({
  textKey,
  text,
  channel,
  inThread,
  title,
  detail,
  announcement,
  fieldLabel,
  placeholder,
  inputRef,
  onSubmit,
  onEscape,
  onHandBack,
  children,
  buttons,
}: AddressedBoxProps) {
  const baseId = useId();
  const view = useChatViewApi();
  const { win } = useOwnWindow();
  const formRef = useRef<HTMLFormElement>(null);

  /** Gives the text back to the message box, unsent. */
  const leave = () => {
    cancelBoxStart(textKey);
    const latest = useLeadBoxStore.getState().boxes[textKey]?.text ?? text;
    useDraftStore.getState().setDraft(textKey, latest);
    onHandBack?.();
    useLeadBoxStore.getState().close(textKey);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (!onEscape?.()) leave();
  };

  useEffect(() => {
    const input = inputRef.current;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }, [inputRef]);

  // When the box goes while it has the focus, as when its lead took the text, the message box that
  // takes its place gets it.
  const handBack = useRef(onHandBack);
  handBack.current = onHandBack;
  useLayoutEffect(() => {
    const form = formRef.current;
    return () => {
      if (form?.contains(win.document.activeElement)) handBack.current?.();
    };
  }, [win]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    // The height set includes the borders, which the scroll height leaves out.
    input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
  }, [text, inputRef]);

  // A live region is read out when its text changes, not when it appears.
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    setAnnounced(announcement);
  }, [announcement]);

  return (
    <form
      ref={formRef}
      data-owns-escape=""
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      onKeyDown={onKeyDown}
      className="relative flex flex-col border-t border-rim-line px-4 py-3"
    >
      <p role="status" className="sr-only">
        {announced}
      </p>
      <div className="space-y-2 rounded-lg border border-rim-accent/60 bg-rim-panel px-3 py-2">
        <div className="flex items-start gap-2">
          <SquareTerminal aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rim-accent" />
          <p className="min-w-0 flex-1 break-words text-sm text-rim-text">
            <span className="font-semibold">{title}</span>
            {detail !== null && <span className="ml-2 text-xs text-rim-text-muted">{detail}</span>}
          </p>
          <button
            type="button"
            aria-label={`Back to writing in ${channel}`}
            title={`Back to writing in ${channel}`}
            onClick={leave}
            className="shrink-0 rounded p-0.5 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p id={`${baseId}-private`} className="text-xs text-rim-text">
          Goes only to the lead. Nothing is posted in {channel}.
        </p>
        {children}
        <div className="flex flex-wrap items-end gap-2">
          <textarea
            ref={inputRef}
            data-composer-input={inThread ? undefined : true}
            data-thread-composer-input={inThread ? true : undefined}
            rows={1}
            value={text}
            placeholder={placeholder}
            aria-label={fieldLabel}
            aria-describedby={`${baseId}-private`}
            onChange={(event) =>
              useLeadBoxStore.getState().update(textKey, { text: event.target.value })
            }
            onFocus={() => {
              if (!inThread) view.setFocusedSurface("composer");
              view.setNavigationMode(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              // The key that picked the team or the lead, held down, must not submit too.
              if (!event.repeat) onSubmit();
            }}
            className={`${FIELD_CLASS} max-h-60 min-w-40 flex-1 resize-none px-3 py-2`}
          />
          {buttons}
        </div>
      </div>
    </form>
  );
}
