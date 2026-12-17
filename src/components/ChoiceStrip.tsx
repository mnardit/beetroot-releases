import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { onFontChange } from "../lib/textMetrics";
import "../styles/ChoiceStrip.css";

const arrowLabels = {
  filters: ["filter.previous", "filter.next"],
  tabs: ["settings.previousTabs", "settings.nextTabs"],
  options: ["settings.previousOptions", "settings.nextOptions"],
} as const;

interface Props {
  strip: RefObject<HTMLDivElement | null>;
  kind: keyof typeof arrowLabels;
  selected: number;
  children: ReactNode;
  /** Labels, counts and scopes can change even when the visible buttons don't resize. */
  contentKey?: string;
  disabled?: boolean;
}

// Measure the mounted labels with their actual fonts, padding and siblings. Container
// queries gate the optional details. Try them in reverse order of removal.
function fitFilters(strip: HTMLElement, items: HTMLButtonElement[]) {
  const bar = strip.closest<HTMLElement>(".filter-bar")!;
  bar.style.removeProperty("--scope-width");
  bar.removeAttribute("data-short-scopes");
  for (const layout of ["counts", "regular", "labels", "tight"]) {
    bar.dataset.layout = layout;
    if (strip.scrollWidth <= strip.clientWidth) return;
  }

  // With two active scopes, even the tight caps can crowd a whole type
  // out of the space between the arrows. Only scope names may truncate.
  const scopes = Array.from(
    bar.querySelectorAll<HTMLElement>('.app-filter__trigger[role="group"] .app-filter__label'),
  );
  if (!scopes.length) return;
  const arrow = parseFloat(getComputedStyle(bar).getPropertyValue("--hit-min"));
  const needed = Math.ceil(
    Math.max(...items.map((item) => item.getBoundingClientRect().width)) + 2 * arrow,
  );
  if (strip.clientWidth >= needed) return;
  bar.setAttribute("data-short-scopes", "");
  const deficit = needed - strip.clientWidth;
  if (deficit > 0) {
    const names = scopes.reduce((total, name) => total + name.getBoundingClientRect().width, 0);
    const cap = Math.max(0, Math.floor((names - deficit) / scopes.length));
    bar.style.setProperty("--scope-width", cap + "px");
  }
}

export function ChoiceStrip({ strip, kind, selected, children, contentKey, disabled }: Props) {
  const t = useTranslation();
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const revealed = useRef<HTMLButtonElement | null>(null);
  const manualScroll = useRef(false);
  const lastSelection = useRef<number | null>(null);
  const refit = useRef<() => void>(() => {});
  const move = useRef<(step: number) => void>(() => {});

  useLayoutEffect(() => {
    const list = strip.current!;
    const start = previous.current!;
    const end = next.current!;
    const items = Array.from(list.querySelectorAll("button"));
    let lastOffset = 0;
    const vertical = () => kind === "tabs" && getComputedStyle(list).flexDirection === "column";
    const rtl = () => getComputedStyle(list).direction === "rtl";

    function arrows() {
      const offset = Math.abs(list.scrollLeft);
      const remaining = list.scrollWidth - list.clientWidth - offset;
      const last = remaining >= 0.5 && items[items.length - 1]?.getBoundingClientRect();
      // A final oversized label can still overflow after its start is aligned.
      const aligned =
        last &&
        last.width > list.clientWidth &&
        (items.length === 1 ||
          (rtl()
            ? last.right >= list.getBoundingClientRect().right - 0.5
            : last.left <= list.getBoundingClientRect().left + 0.5));
      start.hidden = offset < 0.5;
      end.hidden = remaining < 0.5 || !!aligned;
    }

    function update(active: Element | null) {
      lastOffset = list.scrollLeft;
      const bounds = list.getBoundingClientRect();
      const rects = items.map((item) => item.getBoundingClientRect());
      items.forEach((item, index) => {
        const rect = rects[index];
        const overlaps = rect.right > bounds.left && rect.left < bounds.right;
        const clipped = rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5;
        item.toggleAttribute("data-clipped", clipped && !(rect.width > bounds.width && overlaps));
      });
      start.tabIndex = start.hidden ? -1 : 0;
      end.tabIndex = end.hidden ? -1 : 0;
      // Capture focus before hiding either arrow. A browser may blur it
      // during layout, before we can inspect document.activeElement again.
      if (active === start || active === end) {
        const button = active === start ? start : end;
        const other = button === start ? end : start;
        const fallback = other.hidden ? items[selected] : other;
        (button.hidden ? fallback : button)?.focus({ preventScroll: true });
      }
    }

    function reveal(target: HTMLElement | null, active = document.activeElement) {
      if (vertical()) {
        start.hidden = end.hidden = true;
        start.tabIndex = end.tabIndex = -1;
        for (const item of items) item.removeAttribute("data-clipped");
        if (active === start || active === end) items[selected]?.focus({ preventScroll: true });
        return;
      }
      // Reserving the opposite arrow can shrink the scrollport on the first move.
      for (let pass = 0; pass < 2; pass++) {
        arrows();
        if (!target) break;
        // The first option starts after the track padding, even when oversized.
        if (target === items[0]) {
          list.scrollLeft = 0;
          break;
        }
        const bounds = list.getBoundingClientRect();
        const rect = target.getBoundingClientRect();
        const left = rect.left - bounds.left;
        const right = rect.right - bounds.right;
        if (rect.width > bounds.width) {
          const delta = rtl() ? right : left;
          if (Math.abs(delta) < 0.5) break;
          list.scrollLeft += delta;
        } else if (left >= -0.5 && right <= 0.5) {
          break;
        } else if (target === items[items.length - 1]) {
          // Include the track padding at the end of a segmented control.
          list.scrollLeft = (rtl() ? -1 : 1) * (list.scrollWidth - list.clientWidth);
        } else {
          list.scrollLeft += left < -0.5 ? left : right;
        }
      }
      arrows();
      update(active);
    }

    function fit(preserveScroll = false) {
      if (document.hidden) return;
      const active = document.activeElement;
      const offset = list.scrollLeft;
      const atStart = start.hidden;
      const atEnd = end.hidden;
      start.hidden = end.hidden = true;
      if (kind === "filters") fitFilters(list, items);
      if (kind === "tabs") {
        list.setAttribute("aria-orientation", vertical() ? "vertical" : "horizontal");
        items[selected]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }
      if (
        preserveScroll &&
        (manualScroll.current || revealed.current) &&
        list.scrollWidth > list.clientWidth
      ) {
        // Restore the scrollport width first so the browser doesn't clamp the saved offset.
        start.hidden = atStart;
        end.hidden = atEnd;
        list.scrollTo({ left: offset });
        reveal(list.contains(revealed.current) ? revealed.current : null, active);
      } else {
        manualScroll.current = false;
        revealed.current = null;
        reveal(items[selected], active);
      }
    }
    refit.current = fit;
    function focus(event: FocusEvent) {
      manualScroll.current = false;
      revealed.current = null;
      reveal(event.target as HTMLElement);
    }
    function scroll() {
      if (vertical()) return;
      // A programmatic reveal also queues a scroll event.
      if (list.scrollLeft !== lastOffset) {
        manualScroll.current = list.scrollLeft !== 0;
        revealed.current = null;
      }
      const active = document.activeElement;
      arrows();
      update(active);
    }
    move.current = (step) => {
      const reverse = rtl();
      const bounds = list.getBoundingClientRect();
      const target = (step > 0 ? items : [...items].reverse()).find((item) => {
        const rect = item.getBoundingClientRect();
        if (rect.width > bounds.width) {
          // Once a wide option is aligned, advance past it on the next press.
          if (item === items[0]) return step < 0 && Math.abs(list.scrollLeft) >= 0.5;
          const offset = reverse ? bounds.right - rect.right : rect.left - bounds.left;
          return step * offset > 0.5;
        }
        return step > 0 !== reverse
          ? rect.right > bounds.right + 0.5
          : rect.left < bounds.left - 0.5;
      });
      if (!target) return;
      revealed.current = target;
      reveal(target);
    };
    list.addEventListener("scroll", scroll);
    list.addEventListener("focusin", focus);
    fit(kind === "filters" && lastSelection.current === selected);
    lastSelection.current = selected;
    return () => {
      list.removeEventListener("scroll", scroll);
      list.removeEventListener("focusin", focus);
    };
  }, [strip, kind, selected, contentKey, t]);

  // Keep the observer attached across count changes. Observing the children
  // changed by fitFilters would repeatedly trigger another layout pass.
  useLayoutEffect(() => {
    const list = strip.current!;
    const container = kind === "filters" ? list.closest(".filter-bar")! : list.parentElement!;
    function fitSelection() {
      refit.current();
    }
    const observer = new ResizeObserver(fitSelection);
    observer.observe(container);
    const unsubscribe = onFontChange(fitSelection);
    document.addEventListener("visibilitychange", fitSelection);
    return () => {
      observer.disconnect();
      unsubscribe();
      document.removeEventListener("visibilitychange", fitSelection);
    };
  }, [strip, kind]);

  return (
    <div className={`choice-strip choice-strip--${kind}`}>
      <button
        ref={previous}
        type="button"
        hidden
        disabled={disabled}
        className="choice-strip__arrow"
        aria-label={t(arrowLabels[kind][0])}
        onClick={() => move.current(-1)}
      >
        <IconChevronLeft aria-hidden />
      </button>
      {children}
      <button
        ref={next}
        type="button"
        hidden
        disabled={disabled}
        className="choice-strip__arrow"
        aria-label={t(arrowLabels[kind][1])}
        onClick={() => move.current(1)}
      >
        <IconChevronRight aria-hidden />
      </button>
    </div>
  );
}
