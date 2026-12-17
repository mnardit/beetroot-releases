import { readFileSync } from "node:fs";
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Onboarding } from "../Onboarding";

function renderWithStyles() {
  return render(
    <>
      <style>{readFileSync("src/styles/Onboarding.css", "utf8")}</style>
      <Onboarding hotkey="Ctrl+Shift+KeyB" onDone={vi.fn()} />
    </>,
  );
}

describe("Onboarding", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each([320, 400, 480])(
    "reserves the same title and description space across steps at %ipx",
    (height) => {
      const { getByRole } = renderWithStyles();
      const card = getByRole("dialog");
      Object.defineProperty(card.parentElement, "clientHeight", { value: height });
      Object.defineProperties(card, {
        clientHeight: { value: height - 34 },
        scrollHeight: { value: 398 },
      });

      for (let i = 2; i <= 5; i++) {
        fireEvent.keyDown(card, { key: "ArrowRight" });
        expect(getByRole("img")).toHaveAccessibleName(`Step ${i} of 5`);
        const heading = getByRole("heading");
        expect(getComputedStyle(heading.parentElement!).display).toBe("grid");
        expect(getComputedStyle(heading).maxBlockSize).toBe("2lh");
        const reserved = card.querySelectorAll(".onboarding__title[aria-hidden=true]");
        expect(reserved).toHaveLength(4);
        for (const title of reserved) {
          expect(title).not.toBeVisible();
          expect(getComputedStyle(title).display).not.toBe("none");
          expect(getComputedStyle(title).gridArea).toBe(getComputedStyle(heading).gridArea);
        }
        expect(getComputedStyle(getByRole("paragraph")).blockSize).toBe("4lh");
      }
    },
  );

  it("labels the dialog and announces one step at a time in visual order", () => {
    const { getByRole } = render(<Onboarding hotkey="Ctrl+KeyB" onDone={vi.fn()} />);
    const dialog = getByRole("dialog", { name: "Meet Beetroot" });
    const firstDescription = getByRole("paragraph").textContent!;
    expect(dialog).toHaveAccessibleDescription(firstDescription);
    const dots = getByRole("img", { name: "Step 1 of 5" });
    const live = dots.closest("[aria-live]")!;
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveAttribute("aria-atomic", "true");
    expect(live).toContainElement(getByRole("heading"));
    expect(live).toContainElement(getByRole("paragraph"));
    try {
      document.documentElement.dir = "rtl";
      fireEvent.keyDown(dialog, { key: "ArrowLeft" });
      expect(dots).toHaveAccessibleName("Step 2 of 5");
      expect(dialog).toHaveAccessibleName("Press Ctrl B to open");
      expect(live).not.toHaveTextContent(firstDescription);
      expect(live).toContainElement(getByRole("paragraph"));
      expect(dialog).toHaveAccessibleDescription(getByRole("paragraph").textContent!);
      expect(live).toContainElement(getByRole("heading"));
      expect(dialog.querySelector("h2 kbd")?.parentElement).toHaveAttribute("dir", "ltr");
      fireEvent.keyDown(dialog, { key: "ArrowRight" });
      expect(dots).toHaveAccessibleName("Step 1 of 5");
    } finally {
      document.documentElement.dir = "ltr";
    }
  });

  it.each([319, 240, 160])(
    "scrolls the step text separately from the actions at %ipx",
    (height) => {
      const { getByRole } = renderWithStyles();
      const card = getByRole("dialog");
      Object.defineProperty(card.parentElement, "clientHeight", { value: height });
      fireEvent.click(getByRole("button", { name: "Next" }));

      const text = card.querySelector(".onboarding__text")!;
      const actions = card.querySelector<HTMLElement>(".onboarding__actions")!;
      expect(getComputedStyle(card).flexDirection).toBe("column");
      expect(getComputedStyle(text.parentElement!).minBlockSize).toBe("0");
      expect(getComputedStyle(text).minBlockSize).toBe("0");
      expect(getComputedStyle(text).overflowY).toBe("auto");
      expect(getComputedStyle(getByRole("paragraph")).blockSize).toBe("auto");
      expect(getComputedStyle(getByRole("heading")).maxBlockSize).toBe("none");
      expect(getComputedStyle(actions).flexShrink).toBe("0");
      expect(actions).toContainElement(getByRole("button", { name: "Skip" }));
      expect(actions).toContainElement(getByRole("button", { name: "Next" }));
      expect(text).not.toContainElement(actions);
      text.scrollTop = 50;
      fireEvent.click(getByRole("button", { name: "Next" }));
      expect(card.querySelector(".onboarding__text")!.scrollTop).toBe(0);
    },
  );

  it("remeasures the padded card when text grows to 18px and the window resizes", async () => {
    let resize!: () => void;
    let observed: Element | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class extends ResizeObserver {
        constructor(callback: ResizeObserverCallback) {
          super(callback);
          resize = () => callback([], this);
        }
        override observe(target: Element) {
          observed = target;
        }
      },
    );
    const root = document.documentElement.style;
    const previousSize = root.getPropertyValue("--font-size");
    try {
      const { getByRole } = renderWithStyles();
      const card = getByRole("dialog");
      const icon = card.querySelector(".onboarding__icon")!;
      const actions = card.querySelector<HTMLElement>(".onboarding__actions")!;
      expect(observed).toBe(card.parentElement);
      // happy-dom has no layout. Model the full card at 13px and 18px,
      // excluding the overlay's two 16px insets and the card borders.
      let height = 400;
      Object.defineProperty(card.parentElement, "clientHeight", { get: () => height });
      Object.defineProperties(card, {
        clientHeight: { get: () => height - 34 },
        scrollHeight: {
          get: () => {
            if (getComputedStyle(icon).display === "none") return 266;
            return root.getPropertyValue("--font-size") === "18px" ? 398 : 342;
          },
        },
      });
      resize();
      expect(icon).toBeVisible();
      root.setProperty("--font-size", "18px");
      await waitFor(() => expect(icon).not.toBeVisible());
      expect(getComputedStyle(getByRole("paragraph")).blockSize).toBe("4lh");
      expect(getComputedStyle(actions).flexShrink).toBe("0");

      height = 319;
      resize();
      expect(card).toHaveAttribute("data-short");
      height = 320;
      resize();
      expect(card).not.toHaveAttribute("data-short");
      expect(icon).not.toBeVisible();
      height = 432;
      resize();
      expect(icon).toBeVisible();
      expect(getComputedStyle(getByRole("paragraph")).blockSize).toBe("4lh");
    } finally {
      root.setProperty("--font-size", previousSize);
    }
  });

  it("shows Next button on first step", () => {
    const { container } = render(<Onboarding onDone={vi.fn()} />);
    const nextBtn = container.querySelector(".onboarding__next")!;
    expect(nextBtn.textContent).toBe("Next");
  });

  it("advances to next step when clicking Next", () => {
    const { container } = render(<Onboarding onDone={vi.fn()} />);
    const nextBtn = container.querySelector(".onboarding__next")!;
    const titleBefore = container.querySelector(".onboarding__title")!.textContent;
    fireEvent.click(nextBtn);
    const titleAfter = container.querySelector(".onboarding__title")!.textContent;
    expect(titleAfter).not.toBe(titleBefore);
  });

  it("shows the configured shortcut as individual key caps in the title", () => {
    const { container } = render(<Onboarding hotkey="Ctrl+Shift+KeyB" onDone={vi.fn()} />);
    fireEvent.click(container.querySelector(".onboarding__next")!);
    const caps = container.querySelectorAll("h2 kbd");
    expect(Array.from(caps, (key) => key.textContent)).toEqual(["Ctrl", "Shift", "B"]);
    expect(container.querySelector("h2")).toHaveAccessibleName("Press Ctrl Shift B to open");
  });

  it("shows Get Started button on last step (step 5)", () => {
    const { container } = render(<Onboarding onDone={vi.fn()} />);
    const nextBtn = container.querySelector(".onboarding__next")!;
    fireEvent.click(nextBtn); // step 2
    fireEvent.click(nextBtn); // step 3
    fireEvent.click(nextBtn); // step 4
    fireEvent.click(nextBtn); // step 5 (last)
    expect(nextBtn.textContent).toBe("Get started");
    expect(nextBtn).toHaveFocus();
    expect(container.querySelector(".onboarding__skip")).toBeNull();
  });

  it("calls onDone when clicking Get Started on last step", () => {
    const onDone = vi.fn();
    const { container } = render(<Onboarding onDone={onDone} />);
    const nextBtn = container.querySelector(".onboarding__next")!;
    fireEvent.click(nextBtn); // step 2
    fireEvent.click(nextBtn); // step 3
    fireEvent.click(nextBtn); // step 4
    fireEvent.click(nextBtn); // step 5 (last)
    fireEvent.click(nextBtn); // finish
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("calls onDone when clicking Skip", () => {
    const onDone = vi.fn();
    const { container } = render(<Onboarding onDone={onDone} />);
    const skipBtn = container.querySelector(".onboarding__skip")!;
    fireEvent.click(skipBtn);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it.each(["ltr", "rtl"])("Enter on Skip finishes without advancing (%s)", async (dir) => {
    const onDone = vi.fn();
    const { container } = render(<Onboarding onDone={onDone} />);
    try {
      document.documentElement.dir = dir;
      const skip = container.querySelector<HTMLButtonElement>(".onboarding__skip")!;
      skip.focus();
      await userEvent.keyboard("{Enter}");
      expect(onDone).toHaveBeenCalledOnce();
      expect(container.querySelector("h2")).toHaveTextContent("Meet Beetroot");
    } finally {
      document.documentElement.dir = "ltr";
    }
  });

  it("calls onDone when clicking overlay", () => {
    const onDone = vi.fn();
    const { container } = render(<Onboarding onDone={onDone} />);
    fireEvent.click(container.querySelector(".onboarding-overlay")!);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("does not call onDone when clicking the panel itself", () => {
    const onDone = vi.fn();
    const { container } = render(<Onboarding onDone={onDone} />);
    fireEvent.click(container.querySelector(".onboarding")!);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("navigates through all 5 steps", () => {
    const { container } = render(<Onboarding onDone={vi.fn()} />);
    const nextBtn = container.querySelector(".onboarding__next")!;
    expect(nextBtn.textContent).toBe("Next");
    fireEvent.click(nextBtn); // step 2
    expect(nextBtn.textContent).toBe("Next");
    fireEvent.click(nextBtn); // step 3
    expect(nextBtn.textContent).toBe("Next");
    fireEvent.click(nextBtn); // step 4
    expect(nextBtn.textContent).toBe("Next");
    fireEvent.click(nextBtn); // step 5 (last)
    expect(nextBtn.textContent).toBe("Get started");
  });
});
