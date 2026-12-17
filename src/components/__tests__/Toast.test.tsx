import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, within, act, fireEvent, cleanup } from "@testing-library/react";
import { PreviewPanel } from "../PreviewPanel";
import { makeEntry } from "../../test/fixtures";
import { ToastProvider } from "../Toast";
import { useToast } from "../../hooks/useToast";

const mockUndoAction = vi.fn();

function ToastTrigger() {
  const { showError, showInfo, showSuccess, showWarning, showWorking, showCopy } = useToast();
  return (
    <div>
      <button onClick={() => showError("error msg")}>Error</button>
      <button onClick={() => showInfo("info msg")}>Info</button>
      <button
        onClick={() =>
          showInfo("undo msg", { label: "Undo", shortcut: "Ctrl+Y", onClick: mockUndoAction })
        }
      >
        Undo
      </button>
      <button onClick={() => showSuccess("success msg")}>Success</button>
      <button onClick={() => showWarning("warning msg")}>Warning</button>
      <button onClick={() => showWorking("working msg")}>Working</button>
      <button onClick={() => showCopy("Copied")}>Copy feedback</button>
    </div>
  );
}

describe("Toast", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("renders children without toasts by default", () => {
    const { container } = render(
      <ToastProvider>
        <div>content</div>
      </ToastProvider>,
    );
    expect(within(container).getByText("content")).toBeInTheDocument();
    expect(within(container).getByRole("status")).toBeEmptyDOMElement();
    expect(container.querySelector(".toast")).toBeNull();
  });

  it("shows error toast", async () => {
    const { container } = render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await act(async () => {
      container.querySelector<HTMLButtonElement>("button")!.click();
    });

    const toast = container.querySelector(".toast--error");
    expect(toast).not.toBeNull();
    expect(toast!.textContent).toBe("error msg");
  });

  it("shows info toast", async () => {
    const { container } = render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    const buttons = container.querySelectorAll("button");
    await act(async () => {
      buttons[1].click(); // Info button
    });

    const toast = container.querySelector(".toast--info");
    expect(toast).not.toBeNull();
    expect(toast!.textContent).toBe("info msg");
  });

  it.each(["Error", "Working"])("keeps %s visible until dismissed", (type) => {
    const { getByText, container } = render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );
    fireEvent.click(getByText(type));
    const toast = container.querySelector<HTMLElement>(".toast")!;
    if (type === "Working") expect(toast.querySelector(".icon-spin")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(10000));
    expect(toast).not.toHaveClass("toast--exiting");
    fireEvent.click(within(toast).getByRole("button", { name: "Close" }));
    act(() => vi.advanceTimersByTime(150));
    expect(toast).not.toBeInTheDocument();
  });

  it.each(["Info", "Success", "Warning"])("auto-dismisses %s after four seconds", (type) => {
    const { getByText, container } = render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );
    fireEvent.click(getByText(type));
    const toast = container.querySelector(".toast");
    expect(toast).toHaveClass(`toast--${type.toLowerCase()}`);
    act(() => vi.advanceTimersByTime(4000));
    expect(toast).toHaveClass("toast--exiting");
    act(() => vi.advanceTimersByTime(150));
    expect(toast).not.toBeInTheDocument();
  });

  it("renders undo action button and calls onClick", async () => {
    mockUndoAction.mockClear();
    const { container } = render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    const buttons = container.querySelectorAll("button");
    // Click the "Undo" trigger button (3rd button)
    await act(async () => {
      buttons[2].click();
    });

    const actionBtn = container.querySelector(".toast__action");
    expect(actionBtn).not.toBeNull();
    expect(actionBtn).toHaveAttribute("aria-keyshortcuts", "Control+Y");
    expect(actionBtn).toHaveAttribute("type", "button");
    expect(container.querySelector(".toast__close")).toHaveAttribute("type", "button");

    await act(async () => {
      (actionBtn as HTMLButtonElement).click();
    });

    expect(mockUndoAction).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".toast--exiting")).toBeNull();
  });

  it("keeps Undo for seven seconds, pausing on hover and focus with a second to resume", () => {
    const { container } = render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );
    fireEvent.click(within(container).getByText("Undo"));
    const toast = container.querySelector<HTMLElement>(".toast")!;
    const action = within(toast).getByRole("button", { name: "Undo" });
    act(() => vi.advanceTimersByTime(6999));
    expect(toast).not.toHaveClass("toast--exiting");
    fireEvent.pointerOver(toast);
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.focus(action);
    fireEvent.pointerOut(toast);
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.blur(action);
    act(() => vi.advanceTimersByTime(999));
    expect(toast).not.toHaveClass("toast--exiting");
    act(() => vi.advanceTimersByTime(1));
    expect(toast).toHaveClass("toast--exiting");
    act(() => vi.advanceTimersByTime(150));
    expect(toast).not.toBeInTheDocument();
  });

  it("dismisses just passive copies on preview entry and exit without restarting Undo", () => {
    const view = (preview: boolean) => (
      <ToastProvider>
        <ToastTrigger />
        {preview && <PreviewPanel item={makeEntry(1)} onClose={vi.fn()} onUpdateNote={vi.fn()} />}
      </ToastProvider>
    );
    const { container, rerender } = render(view(false));
    const ui = within(container);
    fireEvent.click(ui.getByText("Undo"));
    fireEvent.click(ui.getByText("Working"));
    fireEvent.click(ui.getByText("Copy feedback"));
    const undo = container.querySelector(".toast__action");
    act(() => vi.advanceTimersByTime(3000));
    rerender(view(true));
    expect(ui.queryByText("Copied")).toBeNull();
    expect(ui.getByText("working msg")).toBeInTheDocument();
    expect(undo).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(3000));
    fireEvent.click(ui.getByText("Copy feedback"));
    expect(ui.getByText("Copied")).toBeInTheDocument();
    rerender(view(false));
    expect(ui.queryByText("Copied")).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(undo?.closest(".toast")).toHaveClass("toast--exiting");
  });

  it("keeps portalled actions in the preview tab sequence and above the zoom bar", () => {
    const heights = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.matches(".preview-image__controls")
          ? 40
          : this.matches(".preview-panel__note-toggle")
            ? 36
            : 0;
      });
    const client = vi
      .spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockReturnValue(window.innerHeight - 34);
    try {
      const view = (image: boolean) => (
        <ToastProvider>
          <ToastTrigger />
          <PreviewPanel
            item={makeEntry(1, image ? { content_type: "image", image_path: "image.png" } : {})}
            onClose={vi.fn()}
            onUpdateNote={vi.fn()}
          />
        </ToastProvider>
      );
      const { container, rerender } = render(view(true));
      const stack = container.querySelector<HTMLElement>(".toast-container")!;
      expect(stack.style.getPropertyValue("--toast-inset")).toBe("93px");
      rerender(view(false));
      expect(stack.style.getPropertyValue("--toast-inset")).toBe("53px");
      fireEvent.click(within(container).getByText("Undo"));
      const note = container.querySelector<HTMLElement>(".preview-panel__note-toggle")!;
      act(() => note.focus());
      fireEvent.keyDown(note, { key: "Tab" });
      const undo = stack.querySelector<HTMLElement>(".toast__action")!;
      expect(undo).toHaveFocus();
      fireEvent.keyDown(undo, { key: "Tab", shiftKey: true });
      expect(note).toHaveFocus();
    } finally {
      heights.mockRestore();
      client.mockRestore();
    }
  });

  it("can show multiple toasts", async () => {
    const { container } = render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    const buttons = container.querySelectorAll("button");
    const status = within(container).getByRole("status");
    expect(status).toBeEmptyDOMElement();

    await act(async () => {
      buttons[0].click();
      buttons[1].click();
    });

    const toasts = container.querySelectorAll(".toast");
    expect(toasts.length).toBe(2);
    const alert = within(container).getByRole("alert");
    expect(alert).toHaveTextContent("error msg");
    expect(status).not.toContainElement(alert);
    expect(within(container).getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("info msg");
    expect(status).toHaveAttribute("aria-atomic", "false");
    expect(status).toHaveAttribute("aria-relevant", "additions text");
    expect(container.querySelector(".toast-container")).not.toHaveAttribute("aria-live");
  });
});
