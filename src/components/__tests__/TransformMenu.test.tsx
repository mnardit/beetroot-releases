import { afterEach, describe, it, expect, onTestFinished, vi } from "vitest";
import { cleanup, render, fireEvent, act } from "@testing-library/react";
import { TransformMenu } from "../TransformMenu";
import { makeEntry } from "../../test/fixtures";
import * as activation from "../../lib/activation";
import { closeTopEscapeLayer, pushEscapeLayer } from "../../lib/escape-layers";

const textItem = makeEntry(1, { content: "hello world" });

const aiConfig = {
  provider: "openai" as const,
  hasKey: { openai: false, gemini: false, anthropic: false, deepseek: false },
  openaiModel: "gpt-6-luna" as const,
  geminiModel: "gemini-3.5-flash-lite" as const,
  anthropicModel: "claude-haiku-5-5" as const,
  deepseekModel: "deepseek-flash" as const,
  localEndpoint: "",
  localModel: "",
};
const readyConfig = { ...aiConfig, hasKey: { ...aiConfig.hasKey, openai: true } };

function renderMenu(overrides: Partial<Parameters<typeof TransformMenu>[0]> = {}) {
  const props = {
    item: textItem,
    contentType: "text" as const,
    onApply: vi.fn(),
    onClose: vi.fn(),
    aiPrompts: [],
    aiConfig,
    submitJob: vi.fn().mockResolvedValue(1),
    ...overrides,
  };
  const result = render(<TransformMenu {...props} />);
  return { ...result, props };
}

function listenForPreviewKeys() {
  const underlying = vi.fn();
  window.addEventListener("keydown", underlying);
  onTestFinished(() => window.removeEventListener("keydown", underlying));
  return underlying;
}

describe("TransformMenu", () => {
  afterEach(cleanup);

  it("renders built-in transform buttons", () => {
    const { container } = renderMenu();
    const buttons = container.querySelectorAll(".transform-menu__item");
    expect(buttons.length).toBeGreaterThanOrEqual(4); // 4 built-in transforms
  });

  it("shows transform title", () => {
    const { getByRole } = renderMenu();
    expect(getByRole("dialog", { name: "Transform text" })).toBeInTheDocument();
    expect(getByRole("combobox")).toHaveFocus();
  });

  it("calls onApply with transformed text when clicking a transform", () => {
    const { container, props } = renderMenu();
    const buttons = container.querySelectorAll(".transform-menu__item");
    // First transform is uppercase
    fireEvent.click(buttons[0]);
    expect(props.onApply).toHaveBeenCalledWith("HELLO WORLD");
  });

  it("activates before focusing, handles Alt+T and returns focus on close", () => {
    const trigger = render(<button>Transform</button>).getByRole("button");
    trigger.focus();
    const activate = vi.spyOn(activation, "activateForOverlay").mockImplementation(() => {
      expect(trigger).toHaveFocus();
    });
    onTestFinished(() => activate.mockRestore());
    const { props, getByRole, unmount } = renderMenu();
    expect(activate).toHaveBeenCalledOnce();
    const input = getByRole("combobox");
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "t", code: "KeyT", altKey: true });
    expect(props.onClose).toHaveBeenCalledOnce();
    unmount();
    expect(trigger).toHaveFocus();
  });

  it("takes no-focus Escape before an existing preview layer", () => {
    const preview = vi.fn();
    onTestFinished(pushEscapeLayer(preview));
    const { props, unmount } = renderMenu();
    expect(closeTopEscapeLayer()).toBe(true);
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(preview).not.toHaveBeenCalled();
    unmount();
    expect(closeTopEscapeLayer()).toBe(true);
    expect(preview).toHaveBeenCalledOnce();
  });

  it("closes when clicking the overlay", () => {
    const { container, props } = renderMenu();
    const overlay = container.querySelector(".transform-overlay")!;
    fireEvent.click(overlay);
    expect(props.onClose).toHaveBeenCalled();
  });

  it("does not close when clicking the menu itself", () => {
    const { container, props } = renderMenu();
    const menu = container.querySelector(".transform-menu")!;
    fireEvent.click(menu);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("renders AI section when prompts are provided", () => {
    const { container } = renderMenu({
      aiPrompts: [{ id: "1", name: "Translate", prompt: "Translate to English" }],
      aiConfig: readyConfig,
    });
    expect(container.querySelector(".transform-menu__divider")).not.toBeNull();
    const buttons = container.querySelectorAll(".transform-menu__item");
    const labels = Array.from(buttons).map(
      (b) => b.querySelector(".transform-menu__label")?.textContent,
    );
    expect(labels).toContain("Translate");
  });

  it("does not render AI section when no prompts", () => {
    const { container } = renderMenu({ aiPrompts: [] });
    expect(container.querySelector(".transform-menu__divider")).toBeNull();
  });

  it("disables AI prompts and explains setup when no key is saved", () => {
    const { container } = renderMenu({
      aiPrompts: [{ id: "1", name: "Test", prompt: "Test prompt" }],
    });
    const prompt = container.querySelector(".transform-menu__item--ai")!;
    expect(prompt).toHaveTextContent("API key");
    expect(prompt).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(window, { key: "End" });
    expect(prompt).toHaveAttribute("aria-selected", "false");
  });

  it("shows neutral setup instructions when the provider and model are absent", () => {
    const { container } = renderMenu({
      aiConfig: { ...aiConfig, provider: undefined as unknown as typeof aiConfig.provider },
      aiPrompts: [{ id: "test", name: "Translate", prompt: "Translate this" }],
    });
    expect(container.querySelector(".transform-menu__divider")?.textContent).toBe("AI transforms");
    const prompt = container.querySelector(".transform-menu__item--ai")!;
    expect(prompt).toHaveAttribute("aria-disabled", "true");
    expect(prompt).toHaveTextContent("Set up AI in Settings");
  });

  it("names the configured provider and model but offers no Apply for unavailable or empty results", () => {
    const { container, getByRole, props } = renderMenu({
      aiPrompts: [{ id: "test", name: "Translate", prompt: "Translate this" }],
    });
    expect(container.querySelector(".transform-menu__divider")).toHaveTextContent(
      "AI transforms · OpenAI · gpt-6-luna",
    );
    const input = getByRole("combobox");
    for (const value of ["Translate", "No such transform"]) {
      fireEvent.change(input, { target: { value } });
      expect(input).not.toHaveAttribute("aria-activedescendant");
      expect(container.querySelector(".transform-menu__footer")).not.toHaveTextContent("Apply");
      expect(container.querySelector(".transform-menu__footer")).toHaveTextContent("Close");
      fireEvent.keyDown(input, { key: "Enter" });
    }
    expect(props.onApply).not.toHaveBeenCalled();
    expect(props.submitJob).not.toHaveBeenCalled();
  });

  it("keeps a short image list keyboard accessible over the preview", () => {
    const underlying = listenForPreviewKeys();
    const { getByRole, queryByRole, props } = renderMenu({
      item: makeEntry(2, { content_type: "image", image_path: "/clip.png" }),
      contentType: "image",
      aiConfig: readyConfig,
      aiPrompts: [
        { id: "a", name: "Describe", prompt: "Describe", type: "image" },
        { id: "b", name: "Read", prompt: "Read", type: "image" },
      ],
    });
    expect(queryByRole("combobox")).toBeNull();
    const list = getByRole("listbox");
    expect(list).toHaveFocus();
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(getByRole("option", { selected: true })).toHaveTextContent("Read");
    fireEvent.keyDown(list, { key: " " });
    fireEvent.keyDown(list, { key: "g", code: "KeyG", altKey: true });
    fireEvent.keyDown(list, { key: "c", code: "KeyC", ctrlKey: true });
    fireEvent.keyDown(list, { key: "PageDown" });
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(list, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(underlying).not.toHaveBeenCalled();
  });

  it.each(["body", "window"])("handles Escape on %s before the preview", (target) => {
    const underlying = listenForPreviewKeys();
    const { props } = renderMenu();
    fireEvent.keyDown(target === "body" ? document.body : window, { key: "Escape" });
    expect(underlying).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("dismisses the active option's tooltip before the dialog on window Escape", () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const underlying = listenForPreviewKeys();
    const { getByText, getByRole, props } = renderMenu();
    Object.defineProperty(getByText("UPPERCASE"), "scrollWidth", { value: 100 });
    act(() => vi.advanceTimersToNextFrame());
    const tip = getByRole("tooltip");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(tip).not.toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(underlying).not.toHaveBeenCalled();
  });

  it("leaves Home and End to the caret when the search has text", () => {
    const { getByRole } = renderMenu();
    const input = getByRole("combobox");
    fireEvent.change(input, { target: { value: "case" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const selected = getByRole("option", { selected: true });
    expect(selected).toHaveTextContent("lowercase");
    expect(fireEvent.keyDown(input, { key: "Home" })).toBe(true);
    expect(fireEvent.keyDown(input, { key: "End" })).toBe(true);
    expect(selected).toHaveAttribute("aria-selected", "true");
  });

  it("wraps the active descendant and applies the filtered result without moving focus", () => {
    const { getByRole, getAllByRole, props } = renderMenu();
    const input = getByRole("combobox");
    const options = getAllByRole("option");
    expect(input).toHaveAttribute("aria-activedescendant", options[0].id);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveAttribute("aria-activedescendant", options[options.length - 1].id);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.change(input, { target: { value: "title" } });
    expect(getAllByRole("option")).toHaveLength(1);
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(props.onApply).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onApply).toHaveBeenCalledWith("Hello World");
    fireEvent.change(input, { target: { value: "no-match" } });
    expect(getByRole("status")).toHaveTextContent("No matches");
    expect(input).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onApply).toHaveBeenCalledOnce();
  });

  it("blocks repeat submissions until the job is queued and allows a failed submission to retry", async () => {
    let finish!: (id: null) => void;
    const submitJob = vi
      .fn()
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValue(1);
    const { getByRole, queryByRole, props } = renderMenu({
      aiPrompts: [{ id: "test", name: "Translate", prompt: "Translate text" }],
      aiConfig: readyConfig,
      submitJob,
    });
    const input = getByRole("combobox");
    const prompt = getByRole("option", { name: /Translate/ });
    expect(prompt).toHaveTextContent("Sends the clip to OpenAI");
    fireEvent.keyDown(input, { key: "End" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(prompt).toHaveAttribute("aria-busy", "true");
    expect(input.closest(".transform-menu")).not.toHaveTextContent("Apply");
    expect(getByRole("listbox")).toHaveAttribute("aria-busy", "true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(submitJob).toHaveBeenCalledOnce();
    await act(async () => finish(null));
    expect(queryByRole("alert")).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(getByRole("button", { name: "Retry" }));
    });
    expect(submitJob).toHaveBeenCalledTimes(2);
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("shows a rejected submission's reason and keeps Retry keys in the dialog", async () => {
    const underlying = listenForPreviewKeys();
    const { getByRole } = renderMenu({
      aiPrompts: [{ id: "test", name: "Translate", prompt: "Translate text" }],
      aiConfig: readyConfig,
      submitJob: vi.fn().mockRejectedValue(new Error("Invalid endpoint")),
    });
    await act(async () => {
      fireEvent.click(getByRole("option", { name: /Translate/ }));
    });
    expect(getByRole("alert")).toHaveTextContent("Translate — Invalid endpoint");
    const retry = getByRole("button", { name: "Retry" });
    retry.focus();
    fireEvent.keyDown(retry, { key: "g", code: "KeyG", altKey: true });
    expect(underlying).not.toHaveBeenCalled();
  });
});
