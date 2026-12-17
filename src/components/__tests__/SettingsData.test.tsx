import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsData } from "../SettingsData";
import {
  getDataPath,
  validateMoveTarget,
  changeDataPath,
  switchDataPath,
  isDataFolderEmpty,
  pickFolder,
  checkDataPathDrive,
  checkCloudSync,
  dbGetStats,
  dbClearHistory,
} from "../../lib/tauri";

vi.mock("../../lib/tauri", () => ({
  getDataPath: vi.fn(),
  validateMoveTarget: vi.fn(),
  changeDataPath: vi.fn(),
  switchDataPath: vi.fn(),
  isDataFolderEmpty: vi.fn(),
  pickFolder: vi.fn(),
  checkDataPathDrive: vi.fn(),
  checkCloudSync: vi.fn(),
  dbGetStats: vi.fn(),
  dbClearHistory: vi.fn(),
}));

vi.mock("../../lib/dialogState", () => ({
  setDialogActive: vi.fn(),
}));

const stats = {
  total_items: 42,
  through_id: 50,
  protected_items: 2,
  text_items: 30,
  image_items: 10,
  starred_items: 2,
  tagged_items: 7,
  db_size_bytes: 12345,
  images_dir_size_bytes: 67890,
};

describe("SettingsData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDataPath).mockResolvedValue("C:\\Users\\Test\\AppData\\Roaming\\Beetroot");
    vi.mocked(dbGetStats).mockResolvedValue(stats);
  });

  it("keeps history, stats and tags available while the data path loads", async () => {
    vi.mocked(getDataPath).mockImplementation(() => new Promise(() => {}));
    const { container } = render(<SettingsData onManageTags={vi.fn()} />);
    const ui = within(container);
    expect(ui.queryByText("Data location")).toBeNull();
    expect(ui.getByRole("button", { name: "Clear history…" })).toBeEnabled();
    expect(ui.getByRole("button", { name: "Manage tags" })).toBeEnabled();
    expect(await ui.findByText("42")).toBeInTheDocument();
  });

  it("renders data path + stats once loaded", async () => {
    const { container } = render(<SettingsData />);
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Beetroot");
    });
    expect(container.textContent).toContain("42"); // total_items
    const size = new Intl.NumberFormat("en", { style: "unit", unit: "kilobyte" }).format(12.1);
    expect(within(container).getByText(size)).toBeInTheDocument();
  });

  it("Move button triggers pickFolder + changeDataPath flow", async () => {
    vi.mocked(pickFolder).mockResolvedValue("D:\\NewLocation");
    vi.mocked(checkDataPathDrive).mockResolvedValue(null);
    vi.mocked(checkCloudSync).mockResolvedValue(null);
    vi.mocked(changeDataPath).mockResolvedValue(undefined);

    const { container } = render(<SettingsData />);
    await within(container).findByText("Data location");
    const moveBtn = container.querySelectorAll(".settings__btn")[0] as HTMLElement;
    await userEvent.click(moveBtn);
    const confirm = await within(container).findByRole("button", { name: "Move and restart" });
    expect(confirm).toHaveFocus();
    expect(within(container).getByRole("alertdialog")).toHaveAccessibleDescription(
      /copy the database and images to D:.*NewLocation/,
    );
    expect(validateMoveTarget).toHaveBeenCalledWith("D:\\NewLocation");
    expect(changeDataPath).not.toHaveBeenCalled();
    await userEvent.click(confirm);

    await vi.waitFor(() => {
      expect(pickFolder).toHaveBeenCalled();
      expect(changeDataPath).toHaveBeenCalledWith("D:\\NewLocation");
    });
  });

  it.each([true, false])("explains Switch before restarting (empty folder: %s)", async (empty) => {
    vi.mocked(isDataFolderEmpty).mockResolvedValue(empty);
    vi.mocked(pickFolder).mockResolvedValue("D:\\Switched");
    vi.mocked(checkDataPathDrive).mockResolvedValue(null);
    vi.mocked(checkCloudSync).mockResolvedValue(null);
    vi.mocked(switchDataPath).mockResolvedValue(undefined);

    const { container } = render(<SettingsData />);
    await within(container).findByText("Data location");
    const switchBtn = container.querySelectorAll(".settings__btn")[1] as HTMLElement;
    await userEvent.click(switchBtn);
    const confirm = await within(container).findByRole("button", { name: "Switch" });
    expect(isDataFolderEmpty).toHaveBeenCalledWith("D:\\Switched");
    const dialog = within(container).getByRole("alertdialog");
    expect(dialog).toHaveTextContent("D:\\Switched");
    expect(dialog).toHaveTextContent(
      empty ? "You’ll start with an empty history." : "without copying",
    );
    expect(confirm).toHaveFocus();
    expect(validateMoveTarget).not.toHaveBeenCalled();
    expect(switchDataPath).not.toHaveBeenCalled();
    await userEvent.click(confirm);

    await vi.waitFor(() => {
      expect(switchDataPath).toHaveBeenCalledWith("D:\\Switched");
      expect(changeDataPath).not.toHaveBeenCalled();
    });
  });

  it("cancelled folder pick is a no-op (no IPC chain)", async () => {
    vi.mocked(pickFolder).mockResolvedValue(null);

    const { container } = render(<SettingsData />);
    await within(container).findByText("Data location");
    await userEvent.click(container.querySelectorAll(".settings__btn")[0] as HTMLElement);

    await new Promise((r) => setTimeout(r, 50));
    expect(checkDataPathDrive).not.toHaveBeenCalled();
    expect(changeDataPath).not.toHaveBeenCalled();
  });

  it("reports unstable drives inline and clears the warning on the next pick", async () => {
    vi.mocked(pickFolder).mockResolvedValue("E:\\USBStick");
    vi.mocked(checkDataPathDrive).mockResolvedValue("removable");

    const { container } = render(<SettingsData />);
    await within(container).findByText("Data location");
    await userEvent.click(container.querySelectorAll(".settings__btn")[0] as HTMLElement);

    const row = within(container).getByRole("group", { name: "Data location" });
    expect(within(row).getByRole("alert")).toHaveTextContent(/USB/);
    expect(changeDataPath).not.toHaveBeenCalled();
    vi.mocked(pickFolder).mockResolvedValue(null);
    await userEvent.click(within(row).getByRole("button", { name: "Move…" }));
    expect(within(row).queryByRole("alert")).toBeNull();
  });

  it("reports cloud sync in the location row", async () => {
    vi.mocked(pickFolder).mockResolvedValue("C:\\Users\\X\\OneDrive\\Beetroot");
    vi.mocked(checkDataPathDrive).mockResolvedValue(null);
    vi.mocked(checkCloudSync).mockResolvedValue("OneDrive");

    const { container } = render(<SettingsData />);
    await within(container).findByText("Data location");
    await userEvent.click(container.querySelectorAll(".settings__btn")[0] as HTMLElement);

    const row = within(container).getByRole("group", { name: "Data location" });
    expect(within(row).getByRole("alert")).toHaveTextContent(/OneDrive/);
    expect(changeDataPath).not.toHaveBeenCalled();
  });

  it.each([
    ["move_target_not_empty", "This folder isn’t empty."],
    ["Validation error: nested path", "Can’t use this folder."],
  ])("rejects %s before asking to restart", async (error, reason) => {
    vi.mocked(pickFolder).mockResolvedValue("D:\\NewLocation");
    vi.mocked(checkDataPathDrive).mockResolvedValue(null);
    vi.mocked(checkCloudSync).mockResolvedValue(null);
    vi.mocked(validateMoveTarget).mockRejectedValueOnce(error);
    const { container } = render(<SettingsData />);
    const ui = within(container);
    await userEvent.click(await ui.findByRole("button", { name: "Move…" }));
    expect(await ui.findByRole("alert")).toHaveTextContent(reason + " Nothing changed.");
    expect(ui.queryByRole("alertdialog")).toBeNull();
    expect(changeDataPath).not.toHaveBeenCalled();
  });

  it.each([
    ["move_missing_image", "An image in your history is missing. Nothing moved."],
    ["move_target_not_empty", "This folder isn’t empty. Nothing changed."],
    ["IO error: disk full", "Couldn’t move the data. Beetroot still uses the original folder."],
  ])("explains %s after confirmation and allows retry", async (error, message) => {
    vi.mocked(pickFolder).mockResolvedValue("D:\\NewLocation");
    vi.mocked(checkDataPathDrive).mockResolvedValue(null);
    vi.mocked(checkCloudSync).mockResolvedValue(null);
    vi.mocked(changeDataPath).mockRejectedValueOnce(error);

    const { container } = render(<SettingsData />);
    await within(container).findByText("Data location");
    await userEvent.click(container.querySelectorAll(".settings__btn")[0] as HTMLElement);
    const confirm = await within(container).findByRole("button", { name: "Move and restart" });
    expect(confirm).toHaveFocus();
    expect(changeDataPath).not.toHaveBeenCalled();
    await userEvent.click(confirm);

    expect(within(container).getByRole("alert")).toHaveTextContent(message);
    expect(within(container).getByRole("button", { name: "Move…" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });

  it("shows how many clips are tagged and links to the Tags tab", async () => {
    const onManageTags = vi.fn();
    const { container } = render(<SettingsData onManageTags={onManageTags} />);
    const ui = within(container);
    const label = await ui.findByText("Tagged clips");
    expect(label.nextElementSibling).toHaveTextContent("7");
    await userEvent.click(ui.getByRole("button", { name: "Manage tags" }));
    expect(onManageTags).toHaveBeenCalled();
  });

  it("guards folder and history actions before React renders the busy state", async () => {
    vi.mocked(pickFolder).mockResolvedValue(null);
    vi.mocked(dbGetStats).mockResolvedValue({ ...stats, tagged_items: 0 });
    const { container } = render(<SettingsData />);
    const ui = within(container);
    const move = await ui.findByRole("button", { name: "Move…" });
    const clear = ui.getByRole("button", { name: "Clear history…" });
    await act(async () => {
      move.click();
      move.click();
      clear.click();
    });
    expect(pickFolder).toHaveBeenCalledOnce();
    expect(dbGetStats).toHaveBeenCalledOnce();
    await act(async () => {
      clear.click();
      clear.click();
    });
    expect(dbGetStats).toHaveBeenCalledTimes(2);
  });

  it("requires opting in when every clip is protected", async () => {
    vi.mocked(dbGetStats).mockResolvedValue({ ...stats, total_items: 2, tagged_items: 0 });
    const { container } = render(<SettingsData />);
    const ui = within(container);
    await userEvent.click(ui.getByRole("button", { name: "Clear history…" }));
    const confirm = ui.getByRole("button", { name: "Clear history" });
    expect(confirm).toBeDisabled();
    await userEvent.click(ui.getByRole("checkbox"));
    expect(confirm).toBeEnabled();
  });

  it("reports clear failure in the history row and releases the busy state", async () => {
    vi.mocked(dbGetStats).mockResolvedValue({ ...stats, tagged_items: 0 });
    let reject!: (error: Error) => void;
    vi.mocked(dbClearHistory).mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    const onDataChanged = vi.fn();
    const { container } = render(<SettingsData onDataChanged={onDataChanged} />);
    const ui = within(container);
    const clear = ui.getByRole("button", { name: "Clear history…" });
    await userEvent.click(clear);
    await userEvent.click(ui.getByRole("button", { name: "Clear history" }));
    expect(clear).toHaveAttribute("aria-busy", "true");
    expect(clear.querySelector(".icon-spin")).toBeInTheDocument();
    await act(async () => reject(new Error("clear failed")));
    const row = ui.getByRole("group", { name: "Clear history" });
    expect(within(row).getByRole("alert")).toHaveTextContent("clear failed");
    expect(clear).toHaveAttribute("aria-disabled", "false");
    expect(onDataChanged).not.toHaveBeenCalled();
    await userEvent.click(clear);
    expect(within(row).queryByRole("alert")).toBeNull();
  });

  it.each([false, true])(
    "only clears the confirmed selection, include protected=%s",
    async (include) => {
      vi.mocked(dbGetStats).mockResolvedValue({
        ...stats,
        total_items: 4,
        tagged_items: 2,
        protected_items: 3,
      });
      const onDataChanged = vi.fn();
      const { container } = render(<SettingsData onDataChanged={onDataChanged} />);
      const ui = within(container);
      const clear = await ui.findByRole("button", { name: "Clear history…" });
      await userEvent.click(clear);
      const dialog = ui.getByRole("alertdialog");
      const checkbox = within(dialog).getByRole("checkbox", {
        name: "Also delete starred and tagged clips",
      });
      expect(checkbox).not.toBeChecked();
      expect(dialog).toHaveTextContent(/delete: 1.*keep: 3/);
      expect(
        within(dialog)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["Clear history", "Cancel"]);
      expect(within(dialog).getByText("Cancel")).toHaveFocus();
      await userEvent.click(checkbox);
      expect(dialog).toHaveTextContent("All 4 clips");
      await userEvent.keyboard("{Escape}");
      expect(clear).toHaveFocus();
      expect(dbClearHistory).not.toHaveBeenCalled();
      await userEvent.click(clear);
      expect(ui.getByRole("checkbox")).not.toBeChecked();
      if (include) await userEvent.click(ui.getByRole("checkbox"));
      vi.mocked(dbGetStats).mockResolvedValue({ ...stats, through_id: 51 });
      await userEvent.click(ui.getByRole("button", { name: "Clear history" }));
      expect(dbClearHistory).toHaveBeenCalledExactlyOnceWith(include, 50);
      expect(onDataChanged).toHaveBeenCalledOnce();
    },
  );
});
