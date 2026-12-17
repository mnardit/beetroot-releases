import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, act, render, fireEvent } from "@testing-library/react";
import { closeTopEscapeLayer } from "../../lib/escape-layers";
import { createTranslator, I18nContext } from "../../lib/i18n";
import de from "../../lib/locales/de";
import { FooterBar } from "../FooterBar";

function renderFooter(overrides: Partial<Parameters<typeof FooterBar>[0]> = {}) {
  const props = {
    multiSelectedCount: 0,
    separator: "\n",
    onBatchCopy: vi.fn(),
    onBatchDelete: vi.fn(),
    onCancelSelection: vi.fn(),
    onShowShortcuts: vi.fn(),
    monitorPaused: false,
    onTogglePause: vi.fn(),
    onTogglePin: vi.fn(),
    windowMode: "normal" as const,
    pasteMode: "auto" as const,
    onToggleFollowCursor: vi.fn(),
    onShowSettings: vi.fn(),
    ...overrides,
  };
  const result = render(<FooterBar {...props} />);
  return { ...result, props };
}

describe("FooterBar", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  it("renders hint text and action buttons in default mode", () => {
    const { container } = renderFooter();
    expect(container.querySelector(".footer__hint")).toBeTruthy();
    expect(container.querySelector(".footer__help")).toBeTruthy();
    expect(container.querySelector(".footer__pause")).toBeTruthy();
    expect(container.querySelector(".footer__settings")).toBeTruthy();
  });

  it("fits whole hints by priority on resize and restores them when space returns", () => {
    let resize!: () => void;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const { container } = renderFooter();
    const strip = container.querySelector<HTMLElement>(".footer__hint")!;
    strip.style.columnGap = "12px";
    strip.style.setProperty("--sp-8", "8px");
    const hints = Array.from(strip.querySelectorAll<HTMLElement>("[data-priority]"));
    for (const hint of hints) {
      vi.spyOn(hint, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 60, 20));
    }
    let width = 200;
    Object.defineProperties(strip, {
      scrollWidth: { value: 348 },
      clientWidth: { get: () => width },
    });
    const visible = () =>
      hints.filter((h) => !h.hidden).map((h) => h.querySelector("kbd")?.textContent);
    resize();
    expect(visible()).toEqual(["↑↓", "Enter", "Space"]);
    width = 50;
    resize();
    expect(visible()).toEqual(["Enter"]);
    width = 350;
    resize();
    expect(visible()).toEqual(["↑↓", "Enter", "Space", "Alt+T", "Esc"]);
  });

  it("uses standalone German hint labels", () => {
    const { props, rerender, container } = renderFooter({ showTagHint: true });
    rerender(
      <I18nContext.Provider value={createTranslator("de", de)}>
        <FooterBar {...props} />
      </I18nContext.Provider>,
    );
    expect(container).toHaveTextContent("↑↓ Navigieren");
    expect(container).toHaveTextContent("Alt+G Taggen und behalten");
    createTranslator("en");
  });

  it("roves through separators, reopens at the checked one and closes on Tab or outside click", () => {
    const { props, getByRole, queryByRole, getAllByRole, rerender } = renderFooter({
      multiSelectedCount: 2,
    });
    const trigger = getByRole("button", { name: "Paste selected clips, separated by" });
    fireEvent.click(trigger);
    expect(getByRole("menu")).toHaveAccessibleName("Paste selected clips, separated by");
    const items = getAllByRole("menuitemradio");
    expect(items.every((item) => item.querySelector("svg"))).toBe(true);
    expect(items[0]).toHaveFocus();
    for (const [key, index] of [
      ["End", 4],
      ["Home", 0],
      ["ArrowUp", 4],
      ["ArrowDown", 0],
      ["ArrowDown", 1],
    ] as const) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(items[index]).toHaveFocus();
      expect(items.filter((item) => item.tabIndex === 0)).toEqual([items[index]]);
    }
    fireEvent.click(items[1]);
    expect(props.onBatchCopy).toHaveBeenCalledWith(", ");
    rerender(<FooterBar {...props} separator=", " />);
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    const checked = getByRole("menuitemradio", { name: "Comma", checked: true });
    expect(checked).toHaveFocus();
    expect(checked.querySelector("svg")).toBeTruthy();
    fireEvent.keyDown(checked, { key: "Tab" });
    expect(queryByRole("menu")).toBeNull();
    fireEvent.click(trigger);
    fireEvent.mouseDown(document.body);
    expect(queryByRole("menu")).toBeNull();
  });

  it("keeps Enter first in priority in pinned and preview modes", () => {
    const pinned = renderFooter({ windowMode: "pinned", hasSearchQuery: true });
    expect(pinned.container.querySelector('[data-priority="1"]')).toHaveTextContent("Enter Copy");
    expect(pinned.container.querySelector(".footer__hint")).not.toHaveTextContent("Space");
    const preview = renderFooter({ isPreviewOpen: true });
    expect(preview.container.querySelector('[data-priority="1"]')).toHaveTextContent("Enter Paste");
    expect(preview.container.querySelectorAll("kbd")).toHaveLength(3);
  });

  it("calls onShowSettings when settings button clicked", () => {
    const { container, props } = renderFooter();
    fireEvent.click(container.querySelector(".footer__settings")!);
    expect(props.onShowSettings).toHaveBeenCalled();
  });

  it("calls onTogglePause when pause button clicked", () => {
    const { container, props } = renderFooter();
    fireEvent.click(container.querySelector(".footer__pause")!);
    expect(props.onTogglePause).toHaveBeenCalled();
  });

  it("shows active class when paused", () => {
    const { getByRole } = renderFooter({ monitorPaused: true });
    const resume = getByRole("button", { name: "Resume monitoring" });
    expect(resume).toHaveClass("footer__pause--active");
    expect(resume).not.toHaveAttribute("aria-pressed");
  });

  it("renders batch mode when items are selected", () => {
    const { container } = renderFooter({ multiSelectedCount: 3 });
    expect(container.querySelector(".footer__hint")!.textContent).toContain("3");
    expect(container.querySelector(".footer__batch-btn")).toBeTruthy();
  });

  it("opens the tag editor for the selection from the batch footer", () => {
    const onBatchTags = vi.fn();
    const { getByRole } = renderFooter({ multiSelectedCount: 3, onBatchTags });
    const button = getByRole("button", { name: "Edit tags for 3 selected clips" });
    expect(button).toHaveTextContent("Tags…");
    fireEvent.click(button);
    expect(onBatchTags).toHaveBeenCalled();
  });

  it("shows the first tag hint in place of the end of the usual hint", () => {
    const { container } = renderFooter({ showTagHint: true });
    const hint = container.querySelector(".footer__hint")!.textContent;
    expect(hint).toContain("Alt+G Tag and keep");
    expect(hint).toContain("Enter Paste");
    expect(hint).not.toContain("Click to search");
  });

  it("shows no tag hint in the preview", () => {
    const { container } = renderFooter({ showTagHint: true, isPreviewOpen: true });
    expect(container.querySelector(".footer__hint")!.textContent).not.toContain("Alt+G");
  });

  it("calls onBatchDelete in batch mode", () => {
    const { container, props } = renderFooter({ multiSelectedCount: 2 });
    const dangerBtn = container.querySelector(".footer__batch-btn--danger")!;
    fireEvent.click(dangerBtn);
    expect(props.onBatchDelete).toHaveBeenCalled();
  });

  it("calls onCancelSelection when cancel clicked in batch mode", () => {
    const { container, props } = renderFooter({ multiSelectedCount: 2 });
    const buttons = container.querySelectorAll(".footer__batch-btn");
    const cancelBtn = buttons[buttons.length - 1]; // last button is cancel
    fireEvent.click(cancelBtn);
    expect(props.onCancelSelection).toHaveBeenCalled();
  });

  it("renders pin button", () => {
    const { container } = renderFooter();
    expect(container.querySelector(".footer__pin")).toBeTruthy();
  });

  it("calls onTogglePin when pin button clicked", () => {
    const { container, props } = renderFooter();
    fireEvent.click(container.querySelector(".footer__pin")!);
    expect(props.onTogglePin).toHaveBeenCalled();
  });

  it("shows active class when pinned", () => {
    const { container } = renderFooter({ windowMode: "pinned" });
    expect(container.querySelector(".footer__pin--active")).toBeTruthy();
  });

  it.each([
    ["pinned", "Pin on top"],
    ["follow-cursor", "Follow cursor"],
  ] as const)("keeps the toggle name stable in %s mode", (windowMode, name) => {
    const { getByRole, rerender, props } = renderFooter();
    const button = getByRole("button", { name, pressed: false });
    rerender(<FooterBar {...props} windowMode={windowMode} />);
    expect(getByRole("button", { name, pressed: true })).toBe(button);
  });

  it.each(["clear", "blur", "beetroot-popup-changed"])(
    "drops the separator menu and Escape layer on %s",
    (event) => {
      const { props, rerender, getByRole, queryByRole } = renderFooter({ multiSelectedCount: 2 });
      fireEvent.click(getByRole("button", { name: "Paste selected clips, separated by" }));
      expect(getByRole("menu")).toBeInTheDocument();
      if (event === "clear") rerender(<FooterBar {...props} multiSelectedCount={0} />);
      else if (event === "blur") {
        fireEvent(window, new Event("blur"));
        expect(getByRole("menu")).toBeInTheDocument();
        const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
        fireEvent(window, new Event("blur"));
        clock.mockRestore();
      } else fireEvent(window, new Event(event));
      expect(closeTopEscapeLayer()).toBe(false);
      rerender(<FooterBar {...props} />);
      expect(queryByRole("menu")).toBeNull();
    },
  );

  it("closes the separator menu on Escape from the keyboard hook", () => {
    const { container } = renderFooter({ multiSelectedCount: 2 });
    fireEvent.click(container.querySelector(".footer__batch-btn") as HTMLButtonElement);
    expect(container.querySelector(".sep-menu")).not.toBeNull();
    let closed = false;
    act(() => {
      closed = closeTopEscapeLayer();
    });
    expect(closed).toBe(true);
    expect(container.querySelector(".sep-menu")).toBeNull();
  });

  it("separator trigger has aria-haspopup and aria-expanded", () => {
    const { container } = renderFooter({ multiSelectedCount: 2 });
    const trigger = container.querySelector(".footer__batch-btn") as HTMLButtonElement;
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("separator menu has role=menu and items have role=menuitemradio", () => {
    const { container } = renderFooter({ multiSelectedCount: 2 });
    const trigger = container.querySelector(".footer__batch-btn") as HTMLButtonElement;
    fireEvent.click(trigger);

    const menu = container.querySelector(".sep-menu");
    expect(menu?.getAttribute("role")).toBe("menu");
    expect(menu?.getAttribute("aria-label")).toBeTruthy();

    const items = container.querySelectorAll(".sep-menu__item");
    items.forEach((item) => {
      expect(item.getAttribute("role")).toBe("menuitemradio");
    });
  });

  it("aria-expanded updates when separator menu opens", () => {
    const { container } = renderFooter({ multiSelectedCount: 2 });
    const trigger = container.querySelector(".footer__batch-btn") as HTMLButtonElement;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("closes separator menu on Escape", () => {
    const { container } = renderFooter({ multiSelectedCount: 2 });
    const trigger = container.querySelector(".footer__batch-btn") as HTMLButtonElement;
    fireEvent.click(trigger);

    const menu = container.querySelector(".sep-menu")!;
    expect(menu).toBeTruthy();

    fireEvent.keyDown(menu, { key: "Escape" });
    expect(container.querySelector(".sep-menu")).toBeFalsy();
  });
});
