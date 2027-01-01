import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  cloneElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useOwnWindow } from "./ownWindow";
import { Z } from "./zIndex";

interface HoverTooltipProps {
  content: ReactNode;
  delay?: number;
  gracePeriod?: number;
  children: ReactElement;
  /** Hides the tooltip, and keeps it from showing. */
  disabled?: boolean;
}

export function HoverTooltip({
  content,
  delay = 300,
  gracePeriod = 100,
  children,
  disabled = false,
}: HoverTooltipProps) {
  const { win } = useOwnWindow();
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number; flipBelow: boolean }>({
    x: 0,
    y: 0,
    flipBelow: false,
  });

  if (disabled && visible) setVisible(false);
  const shown = visible && !disabled;

  const tooltipId = useId();
  const triggerRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const showTimerRef = useRef<number | null>(null);
  const graceTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (showTimerRef.current) {
      win.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (graceTimerRef.current) {
      win.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
  }, [win]);

  // Clean up timers on unmount
  useEffect(() => clearTimers, [clearTimers]);

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltip = tooltipRef.current?.getBoundingClientRect();
    const tooltipHeight = tooltip?.height ?? 0;
    const tooltipWidth = tooltip?.width ?? 0;
    const flipBelow = rect.top < tooltipHeight + 14;
    const x = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - tooltipWidth / 2, win.innerWidth - tooltipWidth - 8),
    );

    setPosition({
      x,
      y: flipBelow ? rect.bottom + 6 : rect.top - 6,
      flipBelow,
    });
  }, [win]);

  useLayoutEffect(() => {
    if (!visible) return;
    computePosition();
    win.addEventListener("resize", computePosition);
    win.addEventListener("scroll", computePosition, true);
    return () => {
      win.removeEventListener("resize", computePosition);
      win.removeEventListener("scroll", computePosition, true);
    };
  }, [visible, content, computePosition, win]);

  const show = useCallback(() => {
    clearTimers();
    showTimerRef.current = win.setTimeout(() => {
      computePosition();
      setVisible(true);
    }, delay);
  }, [clearTimers, computePosition, delay, win]);

  const startGrace = useCallback(() => {
    clearTimers();
    graceTimerRef.current = win.setTimeout(() => {
      setVisible(false);
    }, gracePeriod);
  }, [clearTimers, gracePeriod, win]);

  const cancelGrace = useCallback(() => {
    if (graceTimerRef.current) {
      win.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
  }, [win]);

  const handleTriggerEnter = useCallback(() => {
    cancelGrace();
    show();
  }, [cancelGrace, show]);

  const handleTriggerLeave = useCallback(() => {
    if (showTimerRef.current) {
      win.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    startGrace();
  }, [startGrace, win]);

  const handleTooltipEnter = useCallback(() => {
    cancelGrace();
  }, [cancelGrace]);

  const handleTooltipLeave = useCallback(() => {
    startGrace();
  }, [startGrace]);

  const handleFocus = useCallback(() => {
    show();
  }, [show]);

  const handleBlur = useCallback(() => {
    clearTimers();
    setVisible(false);
  }, [clearTimers]);

  const tooltipStyle: React.CSSProperties = {
    position: "fixed",
    left: position.x,
    maxWidth: "calc(100vw - 16px)",
    overflowWrap: "anywhere",
    zIndex: Z.POPOVER,
    ...(position.flipBelow ? { top: position.y } : { bottom: win.innerHeight - position.y }),
  };

  // Extract existing event handlers from the child element
  const childProps = children.props as Record<string, unknown>;
  const existingMouseEnter = childProps.onMouseEnter as ((e: React.MouseEvent) => void) | undefined;
  const existingMouseLeave = childProps.onMouseLeave as ((e: React.MouseEvent) => void) | undefined;
  const existingFocus = childProps.onFocus as ((e: React.FocusEvent) => void) | undefined;
  const existingBlur = childProps.onBlur as ((e: React.FocusEvent) => void) | undefined;

  return (
    <>
      {cloneElement(children, {
        ref: (el: HTMLElement | null) => {
          triggerRef.current = el;
          // Forward ref if the child has one (React 19: ref is a regular prop)
          const childRef = childProps.ref as React.Ref<HTMLElement> | undefined;
          if (typeof childRef === "function") {
            childRef(el);
          } else if (childRef && typeof childRef === "object") {
            (childRef as React.RefObject<HTMLElement | null>).current = el;
          }
        },
        onMouseEnter: (e: React.MouseEvent) => {
          handleTriggerEnter();
          existingMouseEnter?.(e);
        },
        onMouseLeave: (e: React.MouseEvent) => {
          handleTriggerLeave();
          existingMouseLeave?.(e);
        },
        onFocus: (e: React.FocusEvent) => {
          handleFocus();
          existingFocus?.(e);
        },
        onBlur: (e: React.FocusEvent) => {
          handleBlur();
          existingBlur?.(e);
        },
        "aria-describedby": shown ? tooltipId : undefined,
      } as Record<string, unknown>)}
      {shown &&
        createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            style={tooltipStyle}
            onMouseEnter={handleTooltipEnter}
            onMouseLeave={handleTooltipLeave}
            className="bg-rim-panel-soft border border-rim-line rounded-lg shadow-lg px-3 py-2"
          >
            {content}
          </div>,
          win.document.body,
        )}
    </>
  );
}
