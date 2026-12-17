import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UpdateBanner } from "../UpdateBanner";
import type { UpdateStatus } from "../../hooks/useUpdater";

describe("UpdateBanner", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function renderBanner(
    status: UpdateStatus,
    callbacks?: Partial<{
      onDownload: () => void;
      onRestart: () => void;
      onDismiss: () => void;
    }>,
  ) {
    return render(
      <UpdateBanner
        status={status}
        onDownload={callbacks?.onDownload ?? vi.fn()}
        onRestart={callbacks?.onRestart ?? vi.fn()}
        onDismiss={callbacks?.onDismiss ?? vi.fn()}
      />,
    );
  }

  it("renders nothing for idle status", () => {
    const { container } = renderBanner({ state: "idle" });
    expect(container.querySelector(".update-banner")).toBeNull();
  });

  it("renders nothing for checking status", () => {
    const { container } = renderBanner({ state: "checking" });
    expect(container.querySelector(".update-banner")).toBeNull();
  });

  it("renders nothing for upToDate status", () => {
    const { container } = renderBanner({ state: "upToDate" });
    expect(container.querySelector(".update-banner")).toBeNull();
  });

  it("renders 'available' state with Download and Later buttons", () => {
    const { container } = renderBanner({
      state: "available",
      version: "1.6.6",
      update: { version: "1.6.6" } as never,
    });

    const banner = container.querySelector(".update-banner");
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("1.6.6");
    expect(within(container).getAllByRole("button")).toHaveLength(2);
  });

  it("calls onDownload when Download button clicked", async () => {
    const onDownload = vi.fn();
    const { container } = renderBanner(
      {
        state: "available",
        version: "1.6.6",
        update: { version: "1.6.6" } as never,
      },
      { onDownload },
    );

    const button = within(container).getByRole("button", { name: "Download and install" });
    await userEvent.click(button);
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it("calls onDismiss when Later button clicked", async () => {
    const onDismiss = vi.fn();
    const { container } = renderBanner(
      {
        state: "available",
        version: "1.6.6",
        update: { version: "1.6.6" } as never,
      },
      { onDismiss },
    );

    const button = within(container).getByRole("button", { name: "Later" });
    await userEvent.click(button);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders 'downloading' state with progress percentage", () => {
    const { container } = renderBanner({ state: "downloading", progress: 47 });

    const banner = container.querySelector(".update-banner");
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("47%");
    expect(banner?.querySelector(".icon-spin")).toBeInTheDocument();
    expect(within(container).queryByRole("button")).toBeNull();
  });

  it("renders 'ready' state with Restart button", async () => {
    const onRestart = vi.fn();
    const onDismiss = vi.fn();
    const { container } = renderBanner({ state: "ready" }, { onRestart, onDismiss });

    await userEvent.click(within(container).getByRole("button", { name: "Later" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onRestart).not.toHaveBeenCalled();
    await userEvent.click(within(container).getByRole("button", { name: "Restart now" }));
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it("renders 'error' state with message and Close button", async () => {
    const onDismiss = vi.fn();
    const message = "Network unreachable";
    const { container } = renderBanner({ state: "error", message }, { onDismiss });

    const banner = container.querySelector(".update-banner");
    expect(banner).not.toBeNull();
    const alert = within(container).getByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(within(alert).queryByRole("button")).toBeNull();

    const closeBtn = within(container).getByRole("button", { name: "Close" });
    await userEvent.click(closeBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("shows the full update message only when truncated", () => {
    vi.useFakeTimers();
    const { container, queryByRole } = renderBanner({ state: "ready" });
    const message = container.querySelector(".update-banner__text")!;
    fireEvent.mouseEnter(message);
    act(() => vi.advanceTimersByTime(500));
    expect(queryByRole("tooltip")).toBeNull();
    fireEvent.mouseLeave(message);
    Object.defineProperty(message, "scrollWidth", { value: 200 });
    fireEvent.mouseEnter(message);
    act(() => vi.advanceTimersByTime(500));
    expect(queryByRole("tooltip")).toHaveTextContent(message.textContent!);
  });

  it("announces state changes in one live region without progress or actions", () => {
    const { getByRole, getByText, rerender } = renderBanner({ state: "idle" });
    const status = getByRole("status");
    expect(status).toBeEmptyDOMElement();
    const actions = { onDownload: vi.fn(), onRestart: vi.fn(), onDismiss: vi.fn() };
    for (const progress of [15, 42]) {
      rerender(<UpdateBanner {...actions} status={{ state: "downloading", progress }} />);
      expect(getByRole("status")).toBe(status);
      expect(status).toHaveTextContent(/^Downloading update\.\.\.$/);
      expect(getByText(`${progress}%`)).toHaveAttribute("aria-live", "off");
    }
    rerender(<UpdateBanner {...actions} status={{ state: "ready" }} />);
    expect(status).toHaveTextContent("Update ready");
    expect(within(status).queryByRole("button")).toBeNull();
  });
});
