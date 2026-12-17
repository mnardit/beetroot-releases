import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Settings } from "../Settings";
import { TransformMenu } from "../TransformMenu";
import { defaultSettings, keySettingsProps, makeEntry } from "../../test/fixtures";
import { loadSettings, saveSettings, type AppSettings } from "../../lib/settings";
import { en } from "../../lib/i18n";
import { submitJob } from "../../lib/tauri";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function Harness({ initial }: { initial: AppSettings }) {
  const [settings, setSettings] = useState(initial);
  const [open, setOpen] = useState(true);
  return open ? (
    <Settings
      {...keySettingsProps()}
      settings={settings}
      onClose={() => setOpen(false)}
      onSave={(next) => {
        if (!saveSettings(next)) throw new Error("Settings persistence failed");
        setSettings(next);
      }}
    />
  ) : (
    <TransformMenu
      item={makeEntry(1)}
      contentType="text"
      onApply={vi.fn()}
      onClose={vi.fn()}
      submitJob={submitJob}
      aiPrompts={[{ id: "fixture", name: "Summarize", prompt: "Summarize" }]}
      aiConfig={{ provider: "local", hasKey: keySettingsProps().keyStatuses, ...settings }}
    />
  );
}

async function openAI(initial: Partial<AppSettings> = {}) {
  const view = render(
    <Harness initial={{ ...defaultSettings(), aiProvider: "local", ...initial }} />,
  );
  await act(async () => {
    fireEvent.click(within(view.container).getByRole("tab", { name: "AI" }));
  });
  return view;
}

describe("local settings transaction", () => {
  // Let React finish scheduled work while the DOM still exists.
  afterEach(async () => {
    cleanup();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(invoke)
      .mockReset()
      .mockImplementation(async (command) => {
        if (command === "test_local_endpoint") return { ok: true, model: "first-model" };
        if (command === "list_local_models") return ["first-model", "chosen-model"];
        if (command === "db_get_item") return makeEntry(1);
        if (command === "submit_job") return 1;
        return {};
      });
  });

  it.each([true, false])(
    "uses one endpoint through Test(%s), close, transform and reload",
    async (testFirst) => {
      const { container } = await openAI();
      const ui = within(container);
      await userEvent.click(ui.getByRole("radio", { name: "Custom" }));
      const test = ui.getByRole("button", { name: en["settings.localTestConnect"] });
      expect(test).toBeDisabled();
      const input = ui.getByRole("textbox", { name: en["settings.localEndpoint"] });
      await userEvent.type(input, "localhost:4321/");
      expect(test).toBeEnabled();
      if (testFirst) {
        await userEvent.click(test);
        expect(input).toHaveValue("http://localhost:4321/");
        expect(loadSettings().localModel).toBe("first-model");
      }
      await userEvent.click(ui.getByRole("button", { name: "Close settings" }));
      await act(async () => {
        fireEvent.click(within(container).getByRole("option", { name: /Summarize/ }));
      });
      expect(invoke).toHaveBeenCalledWith("submit_job", {
        params: expect.objectContaining({ endpoint: "http://localhost:4321/" }),
      });
      expect(loadSettings().localEndpoint).toBe("http://localhost:4321/");
      if (testFirst)
        expect(invoke).toHaveBeenCalledWith("test_local_endpoint", {
          endpoint: "http://localhost:4321/",
        });
    },
  );

  it.each([
    "https://example.com",
    "http://user@localhost:4321",
    "ftp://localhost",
    "not a url",
    `localhost:4321/${"x".repeat(183)}`,
  ])("rejects invalid endpoint %s without saving or testing it", async (endpoint) => {
    const { container } = await openAI();
    const ui = within(container);
    const input = ui.getByRole("textbox", { name: en["settings.localEndpoint"] });
    await userEvent.click(input);
    fireEvent.change(input, { target: { value: endpoint } });
    await userEvent.click(ui.getByRole("button", { name: en["settings.localTestConnect"] }));
    expect(ui.getByRole("alert")).toHaveTextContent(/endpoint/i);
    expect(input).toHaveValue(endpoint);
    await userEvent.click(ui.getByRole("button", { name: "Close settings" }));
    expect(input).toHaveValue(endpoint);
    if (within(document.body).queryByRole("tooltip")) await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Escape}");
    expect(input).toHaveValue("http://127.0.0.1:1234");
    expect(invoke).not.toHaveBeenCalledWith("test_local_endpoint", expect.anything());
    expect(loadSettings().localEndpoint).toBe("http://127.0.0.1:1234");
  });

  it.each(["Close", "General"])(
    "retains the failed blur draft before %s and retries it",
    async (action) => {
      const onSave = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
      const close = vi.fn();
      const { container } = render(
        <Settings
          {...keySettingsProps()}
          settings={{ ...defaultSettings(), aiProvider: "local", localEndpoint: "" }}
          onSave={onSave}
          onClose={close}
        />,
      );
      const ui = within(container);
      await userEvent.click(ui.getByRole("tab", { name: "AI" }));
      const input = ui.getByRole("textbox", { name: en["settings.localModel"] });
      await userEvent.type(input, "model-one");
      const destination =
        action === "Close"
          ? ui.getByRole("button", { name: "Close settings" })
          : ui.getByRole("tab", { name: "General" });
      await userEvent.click(destination);
      expect(close).not.toHaveBeenCalled();
      expect(input).toHaveValue("model-one");
      await userEvent.click(ui.getByRole("button", { name: "Retry" }));
      expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ localModel: "model-one" }));
      expect(ui.queryByRole("alert")).toBeNull();
      await userEvent.click(destination);
      if (action === "Close") expect(close).toHaveBeenCalledOnce();
      else expect(destination).toHaveAttribute("aria-selected", "true");
    },
  );

  it("keeps the previous prompt through incomplete edits and unrelated saves", async () => {
    const prompt = { id: "abc", name: "Original", prompt: "Important instructions" };
    const initial = {
      ...defaultSettings(),
      aiProvider: "local" as const,
      customAIPrompts: [prompt],
    };
    expect(saveSettings(initial)).toBe(true);
    const { container } = await openAI(initial);
    const ui = within(container);
    const name = ui.getByRole("textbox", { name: en["settings.aiPromptName"] });
    await userEvent.clear(name);
    await userEvent.click(ui.getByRole("radio", { name: "OpenAI" }));
    expect(loadSettings().aiProvider).toBe("openai");
    expect(loadSettings().customAIPrompts[0]).toMatchObject(prompt);
    expect(name).toHaveValue("");
    expect(ui.queryByText("Saved")).toBeNull();
    await userEvent.type(name, "Renamed");
    await userEvent.click(ui.getByRole("button", { name: "Close settings" }));
    expect(loadSettings().customAIPrompts[0]).toMatchObject({ ...prompt, name: "Renamed" });
  });

  it("offers Cancel for an incomplete prompt and restores tabs and Close", async () => {
    const { container } = await openAI();
    const ui = within(container);
    await userEvent.click(ui.getByRole("button", { name: en["settings.aiAddPrompt"] }));
    const close = ui.getByRole("button", { name: "Close settings" });
    const general = ui.getByRole("tab", { name: "General" });
    for (const control of [close, general]) {
      expect(control).toHaveAttribute("aria-disabled", "true");
      expect(control).toHaveAccessibleDescription(/Custom prompts/);
    }
    await userEvent.click(ui.getByRole("button", { name: "Cancel" }));
    expect(ui.queryByRole("textbox", { name: en["settings.aiPromptName"] })).toBeNull();
    expect(ui.queryByRole("alert")).toBeNull();
    await userEvent.click(general);
    expect(general).toHaveAttribute("aria-selected", "true");
    await userEvent.click(close);
    expect(ui.queryByRole("button", { name: "Close settings" })).toBeNull();
    expect(localStorage.getItem("beetroot_settings")).toBeNull();
  });

  it("only saves a new prompt once both fields are complete", async () => {
    const { container } = await openAI();
    const ui = within(container);
    await userEvent.click(ui.getByRole("button", { name: en["settings.aiAddPrompt"] }));
    await userEvent.type(ui.getByRole("textbox", { name: en["settings.aiPromptName"] }), "New");
    await userEvent.click(ui.getByRole("button", { name: "Close settings" }));
    expect(ui.queryByText("Saved")).toBeNull();
    expect(localStorage.getItem("beetroot_settings")).toBeNull();
    await userEvent.type(
      ui.getByRole("textbox", { name: en["settings.aiPromptText"] }),
      "New body",
    );
    await userEvent.click(ui.getByRole("button", { name: "Close settings" }));
    expect(loadSettings().customAIPrompts[0]).toMatchObject({ name: "New", prompt: "New body" });
  });

  it.each([true, false])(
    "waits for the endpoint save before model discovery (success %s)",
    async (success) => {
      const pending = deferred<boolean>();
      const onSave = vi.fn().mockReturnValueOnce(pending.promise);
      const { container } = render(
        <Settings
          {...keySettingsProps()}
          settings={{ ...defaultSettings(), aiProvider: "local", localEndpoint: "" }}
          onSave={onSave}
          onClose={vi.fn()}
        />,
      );
      const ui = within(container);
      await userEvent.click(ui.getByRole("tab", { name: "AI" }));
      await userEvent.type(
        ui.getByRole("textbox", { name: en["settings.localEndpoint"] }),
        "localhost:4321",
      );
      await userEvent.click(ui.getByRole("button", { name: en["settings.localTestConnect"] }));
      expect(invoke).not.toHaveBeenCalledWith("test_local_endpoint", expect.anything());
      expect(onSave).toHaveBeenCalledOnce();
      await act(async () => pending.resolve(success));
      if (!success) {
        expect(invoke).not.toHaveBeenCalledWith("test_local_endpoint", expect.anything());
        expect(onSave).toHaveBeenCalledOnce();
        expect(ui.getByRole("textbox", { name: en["settings.localEndpoint"] })).toHaveValue(
          "localhost:4321",
        );
        return;
      }
      expect(invoke).toHaveBeenCalledWith("list_local_models", {
        endpoint: "http://localhost:4321",
      });
      expect(onSave).toHaveBeenCalledTimes(2);
      expect(onSave).toHaveBeenLastCalledWith(
        expect.objectContaining({
          localEndpoint: "http://localhost:4321",
          localModel: "first-model",
        }),
      );
    },
  );

  it.each(["chosen-model", "", "missing-model"])(
    "keeps an installed choice or discovers a missing choice: %j",
    async (model) => {
      const { container } = await openAI({
        localEndpoint: "http://127.0.0.1:11434",
        localModel: model,
      });
      await act(async () => {
        fireEvent.click(
          within(container).getByRole("button", { name: en["settings.localTestConnect"] }),
        );
      });
      expect(
        within(container).getByLabelText(en["settings.localModel"], { selector: "input,select" }),
      ).toHaveValue(model === "chosen-model" ? "chosen-model" : "first-model");
    },
  );

  it("does not replace the selected model when listing fails", async () => {
    const { container } = await openAI({
      localEndpoint: "http://127.0.0.1:11434",
      localModel: "chosen-model",
    });
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "test_local_endpoint") return { ok: true, model: "first-model" };
      if (command === "list_local_models") throw new Error("list unavailable");
      return {};
    });
    await act(async () => {
      fireEvent.click(
        within(container).getByRole("button", { name: en["settings.localTestConnect"] }),
      );
    });
    expect(
      within(container).getByLabelText(en["settings.localModel"], { selector: "input,select" }),
    ).toHaveValue("chosen-model");
  });

  it.each([
    ["http://127.0.0.1:11434/", "http://127.0.0.1:11434/"],
    ["localhost:11434", "http://localhost:11434"],
    ["http://[::1]:11434", "http://[::1]:11434"],
    ["http://127.0.0.1:4321", "http://127.0.0.1:4321"],
  ])("preserves model choices after saving and reloading %s", async (endpoint, canonical) => {
    const first = await openAI({ localEndpoint: "", localModel: "chosen-model" });
    const ui = within(first.container);
    const input = ui.getByRole("textbox", { name: en["settings.localEndpoint"] });
    await userEvent.click(input);
    fireEvent.change(input, { target: { value: endpoint } });
    await userEvent.click(ui.getByRole("button", { name: "Close settings" }));
    expect(loadSettings().localEndpoint).toBe(canonical);
    first.unmount();
    const { container } = await openAI(loadSettings());
    await act(async () => {
      fireEvent.click(
        within(container).getByRole("button", { name: en["settings.localTestConnect"] }),
      );
    });
    expect(
      within(container).getByLabelText(en["settings.localModel"], { selector: "input,select" }),
    ).toHaveValue("chosen-model");
    expect(invoke).toHaveBeenCalledWith("list_local_models", { endpoint: canonical });
    await act(async () => {
      fireEvent.click(within(container).getByRole("button", { name: "Close settings" }));
    });
    expect(loadSettings().localModel).toBe("chosen-model");
    expect(loadSettings().localEndpoint).toBe(canonical);
  });

  it.each(["chosen-model", "", "missing-model"])(
    "retains %j when a custom endpoint model list fails after reload",
    async (model) => {
      const first = await openAI({ localEndpoint: "", localModel: model });
      const ui = within(first.container);
      await userEvent.type(
        ui.getByRole("textbox", { name: en["settings.localEndpoint"] }),
        "http://localhost:4321/",
      );
      await userEvent.click(ui.getByRole("button", { name: "Close settings" }));
      first.unmount();
      const { container } = await openAI(loadSettings());
      vi.mocked(invoke).mockImplementation(async (command) => {
        if (command === "test_local_endpoint") return { ok: true, model: "first-model" };
        if (command === "list_local_models") throw new Error("list unavailable");
        return {};
      });
      await act(async () => {
        fireEvent.click(
          within(container).getByRole("button", { name: en["settings.localTestConnect"] }),
        );
      });
      expect(
        within(container).getByLabelText(en["settings.localModel"], { selector: "input,select" }),
      ).toHaveValue(model);
      expect(invoke).toHaveBeenCalledWith("list_local_models", {
        endpoint: "http://localhost:4321/",
      });
      await act(async () => {
        fireEvent.click(within(container).getByRole("button", { name: "Close settings" }));
      });
      expect(loadSettings().localModel).toBe(model);
    },
  );

  it.each(["", "missing-model"])(
    "discovers an available custom endpoint model for %j",
    async (model) => {
      const { container } = await openAI({
        localEndpoint: "http://localhost:4321",
        localModel: model,
      });
      await act(async () => {
        fireEvent.click(
          within(container).getByRole("button", { name: en["settings.localTestConnect"] }),
        );
      });
      expect(
        within(container).getByLabelText(en["settings.localModel"], { selector: "input,select" }),
      ).toHaveValue("first-model");
    },
  );

  it("switches from Ollama to LM Studio auto-detection without a connection test", async () => {
    const { container } = await openAI({
      localEndpoint: "http://127.0.0.1:11434",
      localModel: "chosen-model",
    });
    const ui = within(container);
    await userEvent.click(ui.getByRole("radio", { name: "LM Studio" }));
    expect(loadSettings()).toMatchObject({
      localEndpoint: "http://127.0.0.1:1234",
      localModel: "",
    });
    expect(ui.queryByText("chosen-model")).toBeNull();
    await userEvent.click(ui.getByRole("radio", { name: "Ollama" }));
    expect(await ui.findByRole("option", { name: en["settings.localModelHint"] })).toHaveValue("");
  });

  it("ignores an older Test after a preset change and a newer Test", async () => {
    const old = deferred<{ ok: boolean; model: string }>();
    const { container } = await openAI({
      localEndpoint: "http://127.0.0.1:11434",
      localModel: "chosen-model",
    });
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "test_local_endpoint")
        return (args as { endpoint: string }).endpoint.includes("11434")
          ? old.promise
          : { ok: true, model: "new-server-model" };
      if (command === "list_local_models")
        return (args as { endpoint: string }).endpoint.includes("11434")
          ? ["old-server-model"]
          : ["new-server-model"];
      return {};
    });
    await act(async () => {
      fireEvent.click(
        within(container).getByRole("button", { name: en["settings.localTestConnect"] }),
      );
    });
    await act(async () => {
      fireEvent.click(within(container).getByRole("radio", { name: "LM Studio" }));
    });
    await act(async () => {
      fireEvent.click(
        within(container).getByRole("button", { name: en["settings.localTestConnect"] }),
      );
    });
    await act(async () => {
      old.resolve({ ok: true, model: "old-server-model" });
    });
    expect(container.querySelector(".settings__ai-model-info")).toHaveTextContent(
      "new-server-model",
    );
  });
});
