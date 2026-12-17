import {
  cloneElement,
  useEffect,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";
import { useEscapeLayer } from "../lib/escape-layers";
import { Kbd } from "./Kbd";
import "../styles/Tooltip.css";

interface TooltipProps {
  children: ReactElement<{ "aria-describedby"?: string; "aria-keyshortcuts"?: string }>;
  text: string;
  shortcut?: string;
  /** The tooltip adds information beyond the trigger's accessible name. */
  describe?: boolean;
  /** Only show when the marked label overflows. */
  overflowOnly?: boolean;
  /** Keyboard target of a list that keeps DOM focus on its input. */
  active?: boolean;
}

const SHOW_DELAY = 500;
const HIDE_DELAY = 100;
const RESHOW_WINDOW = 300;
let lastHidden = -Infinity;
let dismissCurrent: (() => void) | undefined;

export function Tooltip({
  children,
  text,
  shortcut,
  describe,
  overflowOnly,
  active,
}: TooltipProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const focused = useRef(false);
  const triggerHovered = useRef(false);
  const tipHovered = useRef(false);

  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    tipHovered.current = false;
    setOpen(false);
  }, []);

  const show = useCallback(
    (immediate: boolean) => {
      clearTimeout(timer.current);
      const label = anchor.current?.querySelector("[data-tooltip-label]");
      if (overflowOnly && (!label || label.scrollWidth <= label.clientWidth)) return;
      if (immediate || Date.now() - lastHidden < RESHOW_WINDOW || dismissCurrent) setOpen(true);
      else timer.current = setTimeout(() => setOpen(true), SHOW_DELAY);
    },
    [overflowOnly],
  );

  const leave = useCallback(() => {
    clearTimeout(timer.current);
    if (!focused.current && !triggerHovered.current && !tipHovered.current)
      timer.current = setTimeout(dismiss, HIDE_DELAY);
  }, [dismiss]);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (active === undefined || (!active && !focused.current)) return;
    focused.current = active;
    if (!active) {
      leave();
      return;
    }
    const frame = requestAnimationFrame(() => show(true));
    return () => cancelAnimationFrame(frame);
  }, [active, leave, show]);

  useEscapeLayer(open, dismiss);
  useLayoutEffect(() => {
    if (!open) {
      tipHovered.current = false;
      return;
    }
    dismissCurrent?.();
    dismissCurrent = dismiss;

    function position() {
      const trigger = anchor.current?.firstElementChild;
      const bubble = tip.current;
      if (!trigger || !bubble) return;
      const rect = trigger.getBoundingClientRect();
      const style = getComputedStyle(bubble);
      const gap = parseFloat(style.getPropertyValue("--sp-6")) || 6;
      const inset = parseFloat(style.getPropertyValue("--sp-4")) || 4;
      const above = rect.top - gap - bubble.offsetHeight;
      const x = rect.left + (rect.width - bubble.offsetWidth) / 2;
      bubble.style.left =
        Math.max(inset, Math.min(x, window.innerWidth - bubble.offsetWidth - inset)) + "px";
      bubble.style.top =
        Math.max(
          inset,
          Math.min(
            above >= inset ? above : rect.bottom + gap,
            window.innerHeight - bubble.offsetHeight - inset,
          ),
        ) + "px";
    }

    function handleKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dismiss();
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.addEventListener("keydown", handleKey, true);
    return () => {
      if (dismissCurrent === dismiss) dismissCurrent = undefined;
      lastHidden = Date.now();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("keydown", handleKey, true);
    };
  }, [open, text, shortcut, dismiss]);

  const trigger = (
    <span
      className="tooltip-anchor"
      ref={anchor}
      onMouseEnter={() => {
        triggerHovered.current = true;
        show(false);
      }}
      onMouseLeave={() => {
        triggerHovered.current = false;
        leave();
      }}
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) {
          focused.current = true;
          show(true);
        }
      }}
      onBlur={() => {
        focused.current = false;
        // Only a pointer needs time to cross to the bubble. A stale focus
        // tooltip would intercept Escape in a newly opened dialog.
        if (!triggerHovered.current && !tipHovered.current) dismiss();
      }}
    >
      {shortcut || (describe && open)
        ? cloneElement(children, {
            "aria-describedby":
              describe && open
                ? [children.props["aria-describedby"], id].filter(Boolean).join(" ")
                : children.props["aria-describedby"],
            "aria-keyshortcuts":
              children.props["aria-keyshortcuts"] ??
              shortcut
                ?.replace("Ctrl+", "Control+")
                .replace("+Del", "+Delete")
                .replace(/^Esc$/, "Escape"),
          })
        : children}
    </span>
  );

  // A portal nested in the trigger would also fire its React mouse-enter handler.
  return (
    <>
      {trigger}
      {open &&
        createPortal(
          <span
            ref={tip}
            id={id}
            className="tooltip"
            role="tooltip"
            onMouseEnter={() => {
              tipHovered.current = true;
              clearTimeout(timer.current);
            }}
            onMouseLeave={() => {
              tipHovered.current = false;
              leave();
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <span>{text}</span>
            {shortcut && (
              <Kbd plain aria-hidden>
                {shortcut}
              </Kbd>
            )}
          </span>,
          document.body,
        )}
    </>
  );
}
