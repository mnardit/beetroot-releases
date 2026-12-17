import { useEscapeLayer } from "../lib/escape-layers";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "../lib/i18n";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useRestoreFocus } from "../hooks/useRestoreFocus";
import "../styles/Settings.css";

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmKind?: "danger" | "primary";
  confirmDisabled?: boolean;
  checkbox?: { label: string; checked: boolean; onChange: (checked: boolean) => void };
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  confirmKind = "danger",
  confirmDisabled,
  checkbox,
}: ConfirmDialogProps) {
  const t = useTranslation();
  useRestoreFocus();
  const panelRef = useRef<HTMLDivElement>(null);
  const initialRef = useRef<HTMLButtonElement>(null);
  const trapFocus = useFocusTrap(panelRef);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    initialRef.current?.focus();
  }, []);
  useEscapeLayer(true, onCancel);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      // Stop the key before Settings or the popup handles it.
      e.stopPropagation();
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key === "Tab" && !panelRef.current?.contains(document.activeElement)) {
        e.preventDefault();
        initialRef.current?.focus();
        return;
      }
      trapFocus(e);
    }
    document.addEventListener("keydown", handleKey, true);
    return () => document.removeEventListener("keydown", handleKey, true);
  }, [onCancel, trapFocus]);

  return (
    <div className="confirmation-overlay" onClick={onCancel}>
      <div
        className="confirmation"
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={messageId} aria-live={checkbox ? "polite" : undefined}>
          {message}
        </p>
        {checkbox && (
          <label>
            <input
              type="checkbox"
              checked={checkbox.checked}
              onChange={(e) => checkbox.onChange(e.target.checked)}
            />
            {checkbox.label}
          </label>
        )}
        <div className="confirmation__buttons">
          <button
            ref={confirmKind === "primary" && !confirmDisabled ? initialRef : null}
            disabled={confirmDisabled}
            className={`settings__btn confirmation__${confirmKind}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button
            ref={confirmKind === "danger" || confirmDisabled ? initialRef : null}
            className="settings__btn"
            onClick={onCancel}
          >
            {t("cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
