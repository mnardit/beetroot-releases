import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmDialog } from "../ConfirmDialog";
import { closeTopEscapeLayer, pushEscapeLayer } from "../../lib/escape-layers";

function setup() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmDialog
      title="Delete this clip?"
      message="This clip is tagged. Deleting it will remove it from your history."
      confirmLabel="Delete clip"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  return { onConfirm, onCancel };
}

describe("ConfirmDialog", () => {
  afterEach(cleanup);

  it("names itself by its title and focuses Cancel, so a stray Enter deletes nothing", async () => {
    const { onConfirm, onCancel } = setup();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveAccessibleName("Delete this clip?");
    expect(dialog).toHaveAccessibleDescription(
      "This clip is tagged. Deleting it will remove it from your history.",
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "puts the primary action before Cancel and focuses an enabled button, disabled=%s",
    async (disabled) => {
      const onConfirm = vi.fn();
      render(
        <ConfirmDialog
          title="Move data?"
          message="Restart required"
          confirmLabel="Move"
          confirmKind="primary"
          confirmDisabled={disabled}
          onConfirm={onConfirm}
          onCancel={vi.fn()}
        />,
      );
      const [move, cancel] = screen.getAllByRole("button");
      expect(move).toHaveAccessibleName("Move");
      expect(cancel).toHaveAccessibleName("Cancel");
      expect(disabled ? cancel : move).toHaveFocus();
      await userEvent.click(move);
      expect(onConfirm).toHaveBeenCalledTimes(disabled ? 0 : 1);
    },
  );

  it("tabs from Cancel to the checkbox and announces the new message on Space", async () => {
    function WithCheckbox() {
      const [checked, setChecked] = useState(false);
      return (
        <ConfirmDialog
          title="Clear?"
          message={checked ? "All clips" : "Unprotected clips"}
          confirmLabel="Clear"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
          checkbox={{ label: "Include protected", checked, onChange: setChecked }}
        />
      );
    }
    render(<WithCheckbox />);
    const checkbox = screen.getByRole("checkbox");
    const message = screen.getByText("Unprotected clips");
    expect(message).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.tab();
    expect(checkbox).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(checkbox).toBeChecked();
    expect(message).toHaveTextContent("All clips");
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Clear" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("confirms from the destructive button", async () => {
    const { onConfirm } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Delete clip" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("keeps every key inside the dialog", async () => {
    setup();
    const underneath = vi.fn();
    window.addEventListener("keydown", underneath);
    await userEvent.keyboard(" {ArrowDown}{Control>}c{/Control}");
    window.removeEventListener("keydown", underneath);
    expect(underneath).not.toHaveBeenCalled();
  });

  it("keeps Escape from a parent that closes on Escape, such as Settings", () => {
    const onCancel = vi.fn();
    const parentKeyDown = vi.fn();
    render(
      <div onKeyDown={parentKeyDown}>
        <ConfirmDialog
          title="Delete the tag?"
          message="m"
          confirmLabel="Delete tag"
          onConfirm={vi.fn()}
          onCancel={onCancel}
        />
      </div>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it("cancels on Escape and on the Cancel button", async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("ConfirmDialog and the no-focus Escape", () => {
  afterEach(cleanup);

  it("is cancelled before the layer under it (Settings)", () => {
    const underneath = vi.fn();
    const remove = pushEscapeLayer(underneath);
    const { onCancel } = setup();
    closeTopEscapeLayer();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(underneath).not.toHaveBeenCalled();
    remove();
  });
});
