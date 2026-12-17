import { useState } from "react";

export function useSettingsInput(
  value: string,
  onCommit: (value: string) => boolean | void | Promise<boolean | void>,
  onEdit?: () => void,
) {
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null);
  // The parent may publish a normalized value, a failed draft or the result of Retry.
  if (draft && draft.base !== value) setDraft(null);
  const text = draft?.text ?? null;
  async function commit() {
    if (!draft) return true;
    if (draft.text !== value) {
      const result = onCommit(draft.text);
      if ((result instanceof Promise ? await result : result) === false) return false;
    }
    setDraft((current) => (current === draft ? null : current));
    return true;
  }
  const input = {
    value: text ?? value,
    onChange(e: React.ChangeEvent<HTMLInputElement>) {
      setDraft({ base: value, text: e.target.value });
      onEdit?.();
    },
    onBlur: commit,
    onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && text === null) return;
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") setDraft(null);
        else commit();
      }
    },
  };
  return { input, commit };
}
