import { inlineStep } from "../lib/direction";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IconCheck, IconChevronRight } from "@tabler/icons-react";
import { useEscapeLayer } from "../lib/escape-layers";
import { Kbd } from "./Kbd";
import { Tooltip } from "./Tooltip";
import "../styles/ContextMenu.css";

interface ItemProps {
  icon: ReactNode;
  label: string;
  shortcut?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  submenu?: ReactNode;
}

export function ContextMenuItem({
  icon,
  label,
  shortcut,
  danger,
  checked,
  disabled,
  onClick,
  submenu,
}: ItemProps) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const keys = shortcut?.replace("Ctrl+", "Control+").replace("+Del", "+Delete");

  function closeSubmenu() {
    setExpanded(false);
    trigger.current?.focus();
  }
  useEscapeLayer(expanded, closeSubmenu);

  return (
    <>
      <Tooltip text={label} overflowOnly>
        <button
          ref={trigger}
          type="button"
          className={
            danger ? "context-menu__item context-menu__item--danger" : "context-menu__item"
          }
          role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
          tabIndex={-1}
          aria-keyshortcuts={keys}
          aria-checked={checked}
          disabled={disabled}
          aria-disabled={disabled}
          aria-haspopup={submenu ? "menu" : undefined}
          aria-expanded={submenu ? expanded : undefined}
          onClick={submenu ? () => setExpanded(!expanded) : onClick}
        >
          <span className="context-menu__icon" aria-hidden="true">
            {icon}
          </span>
          <span className="context-menu__label" data-tooltip-label>
            {label}
          </span>
          {shortcut && (
            <Kbd plain aria-hidden>
              {shortcut}
            </Kbd>
          )}
          {checked && <IconCheck aria-hidden="true" />}
          {submenu && <IconChevronRight className="context-menu__chevron" aria-hidden="true" />}
        </button>
      </Tooltip>
      {expanded && (
        <ContextMenuList label={label} parent={trigger} onClose={closeSubmenu}>
          {submenu}
        </ContextMenuList>
      )}
    </>
  );
}

interface ListProps {
  label: string;
  children: ReactNode;
  onClose: () => void;
  x?: number;
  y?: number;
  exiting?: boolean;
  shouldRestoreFocus?: () => boolean;
  parent?: React.RefObject<HTMLButtonElement | null>;
}

export function ContextMenuList({
  label,
  children,
  onClose,
  x = 0,
  y = 0,
  exiting,
  shouldRestoreFocus,
  parent,
}: ListProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current!;
    function position() {
      const inset = parseFloat(getComputedStyle(menu).getPropertyValue("--sp-8")) || 0;
      const maxX = window.innerWidth - menu.offsetWidth - inset;
      const maxY = window.innerHeight - menu.offsetHeight - inset;
      const anchor = parent?.current?.getBoundingClientRect();
      const rtl = document.documentElement.dir === "rtl";
      let left = rtl ? x - menu.offsetWidth : x;
      if (anchor) {
        const before = anchor.left - menu.offsetWidth;
        const openLeft = rtl ? before >= inset : anchor.right > maxX;
        left = openLeft ? before : anchor.right;
      }
      menu.style.left = Math.max(inset, Math.min(left, maxX)) + "px";
      menu.style.top = Math.max(inset, Math.min(anchor?.top ?? y, maxY)) + "px";
    }
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [x, y, parent]);

  useLayoutEffect(() => {
    const menu = menuRef.current!;
    const previous = document.activeElement;
    const first = menu.querySelector<HTMLButtonElement>("button:not([disabled])");
    (first ?? menu).focus();
    // Check ownership before React removes the focused menu item.
    return () => {
      if (
        shouldRestoreFocus?.() &&
        menu.contains(document.activeElement) &&
        previous instanceof HTMLElement
      ) {
        previous.focus();
      }
    };
  }, [shouldRestoreFocus]);

  useEffect(() => {
    const menu = menuRef.current!;
    function handleClickOutside(e: MouseEvent) {
      if (e.target instanceof Element && e.target.closest('[role="tooltip"]')) return;
      if (!menu.contains(e.target as Node) && !parent?.current?.contains(e.target as Node))
        onClose();
    }
    function handleKey(e: KeyboardEvent) {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || exiting) return;
      if (e.key === "Tab" && !parent) {
        onClose();
        return;
      }
      const current = document.activeElement;
      const focused = current?.closest('[role="menu"]') === menu;
      if (
        (e.key === "Escape" && !menu.querySelector('[role="menu"]')) ||
        (parent && focused && inlineStep(e.key) === -1)
      ) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!focused) return;
      const items = Array.from(
        menu.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
      ).filter((item) => item.closest('[role="menu"]') === menu);
      if (!items.length) return;
      const index = items.findIndex((item) => item === current);
      let next: number;
      switch (e.key) {
        case "Home":
          next = 0;
          break;
        case "End":
          next = items.length - 1;
          break;
        case "ArrowDown":
          next = (index + 1) % items.length;
          break;
        case "ArrowUp":
          next = index <= 0 ? items.length - 1 : index - 1;
          break;
        case "ArrowLeft":
        case "ArrowRight":
        case "Enter":
          if (
            e.key !== "Enter" &&
            (inlineStep(e.key) !== 1 || !current.matches('[aria-haspopup="menu"]'))
          )
            return;
          e.preventDefault();
          if (!e.repeat) items[index]?.click();
          return;
        default:
          return;
      }
      e.preventDefault();
      items[next].focus();
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose, parent, exiting]);

  return (
    <div
      ref={menuRef}
      className={exiting ? "context-menu context-menu--exiting" : "context-menu"}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onFocus={(e) => {
        if (!(e.target instanceof HTMLButtonElement)) return;
        if (e.target.closest('[role="menu"]') !== e.currentTarget) return;
        const previous = e.currentTarget.querySelector<HTMLButtonElement>('button[tabindex="0"]');
        if (previous) previous.tabIndex = -1;
        e.target.tabIndex = 0;
      }}
    >
      {children}
    </div>
  );
}
