import { inlineStep } from "../lib/direction";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { IconCheck } from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { TAG_COLOR_COUNT, TAG_COLOR_NAMES } from "../lib/tagColors";
import { TagDot } from "./TagDot";
import { Tooltip } from "./Tooltip";
import { useEscapeLayer } from "../lib/escape-layers";
import "../styles/TagColorPicker.css";

interface TagColorPickerProps {
  name: string;
  color: number | null;
  onPick: (color: number | null) => void;
  tabIndex?: number;
}

/** Nearest ancestor that scrolls vertically: the menu must fit inside it. */
function scrollArea(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}

/** A tag's colour button in Settings > Tags: opens 8 named colours and "No color". */
export function TagColorPicker({ name, color, onPick, tabIndex }: TagColorPickerProps) {
  const t = useTranslation();
  const menuId = useId();
  // Rove independently of the saved colour until Enter or Space commits the choice.
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const colorName = color === null ? t("tagColor.none") : t(TAG_COLOR_NAMES[color]);
  const buttonLabel = t("settings.tagColor", { name, color: colorName });

  function close() {
    setActive(null);
    buttonRef.current?.focus();
  }

  // Rows in the lower part of the list open the menu upward, or the scroll area cuts it off.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const button = buttonRef.current;
    if (!open || !menu || !button) return;
    button.closest('[role="row"]')?.scrollIntoView?.({ block: "nearest" });
    const area = scrollArea(button);
    const bounds = area?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const rect = button.getBoundingClientRect();
    const below = bounds.bottom - rect.bottom;
    const above = rect.top - bounds.top;
    // An upward popup must not extend past the start of the scrollable content.
    const height = bounds.bottom - bounds.top;
    menu.style.maxBlockSize = `${height}px`;
    const fitsAbove = above + (area?.scrollTop ?? 0) >= menu.offsetHeight;
    menu.classList.toggle(
      "tag-color__menu--up",
      below < menu.offsetHeight && above > below && fitsAbove,
    );
    // In short windows the list can scroll down to expose the entire picker.
    menu.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    function handleClick(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setActive(null);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  // Escape from the keyboard hook (no-focus mode) closes the menu before Settings.
  useEscapeLayer(open, close);

  function pick(value: number | null) {
    close();
    if (value !== color) onPick(value);
  }

  // Keys stay in the menu: arrows must not move between tag rows, Escape must not close Settings.
  function handleMenuKey(e: React.KeyboardEvent) {
    if (e.key === "Tab") return;
    e.stopPropagation();
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (inlineStep(e.key) === 1 || e.key === "ArrowDown") next = (index + 1) % items.length;
    else if (inlineStep(e.key) === -1 || e.key === "ArrowUp")
      next = (index - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setActive(next);
    items[next].focus();
  }

  return (
    <div className="tag-color" ref={wrapRef}>
      <Tooltip text={buttonLabel}>
        <button
          ref={buttonRef}
          type="button"
          className="tag-color__button"
          tabIndex={tabIndex}
          aria-haspopup="true"
          aria-controls={open ? menuId : undefined}
          aria-expanded={open}
          aria-label={buttonLabel}
          onMouseDown={(e) => {
            // Keep blur from closing the picker before the same click toggles it.
            if (open) e.preventDefault();
          }}
          onClick={() => (open ? close() : setActive(color ?? TAG_COLOR_COUNT))}
        >
          <TagDot color={color} size={8} reserve />
        </button>
      </Tooltip>
      {open && (
        <div
          id={menuId}
          ref={menuRef}
          className="tag-color__menu"
          role="radiogroup"
          aria-label={t("settings.tagColorMenu", { name })}
          onKeyDown={handleMenuKey}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setActive(null);
          }}
        >
          <div className="tag-color__group">
            <div className="tag-color__swatches" role="presentation">
              {TAG_COLOR_NAMES.map((label, i) => (
                <Tooltip key={label} text={t(label)}>
                  <button
                    type="button"
                    className="tag-color__swatch"
                    role="radio"
                    aria-checked={color === i}
                    aria-label={t(label)}
                    tabIndex={active === i ? 0 : -1}
                    style={{ background: `var(--tag-${i})` }}
                    onClick={() => pick(i)}
                  >
                    {color === i && <IconCheck stroke={2.5} aria-hidden="true" />}
                  </button>
                </Tooltip>
              ))}
            </div>
            <button
              type="button"
              className="tag-color__clear"
              role="radio"
              aria-checked={color === null}
              tabIndex={active === TAG_COLOR_COUNT ? 0 : -1}
              onClick={() => pick(null)}
            >
              {t("tagColor.none")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
