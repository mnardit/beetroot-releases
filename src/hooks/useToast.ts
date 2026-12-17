import { useState, useMemo, createContext, useContext } from "react";

interface ToastAction {
  label: string;
  shortcut?: string;
  onClick: () => void;
}

interface ToastMessage {
  id: number;
  text: string;
  type: "error" | "info" | "success" | "warning" | "working";
  action?: ToastAction;
  passiveCopy?: boolean;
}

/** Returns the toast id, for `dismiss`. */
type ShowToast = (text: string, action?: ToastAction) => number;

interface ToastContextValue {
  showError: ShowToast;
  showInfo: ShowToast;
  showCopy: (text: string) => number;
  dismissCopies: () => void;
  showSuccess: ShowToast;
  showWarning: ShowToast;
  showWorking: ShowToast;
  dismiss: (id: number) => void;
}

export const ToastContext = createContext<ToastContextValue>({
  showError: () => -1,
  showSuccess: () => -1,
  showWarning: () => -1,
  showWorking: () => -1,
  showInfo: () => -1,
  showCopy: () => -1,
  dismissCopies: () => {},
  dismiss: () => {},
});

export type { ToastMessage };

export function useToast() {
  return useContext(ToastContext);
}

const MAX_TOASTS = 3;
let nextId = 0;

export function useToastProvider() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const actions = useMemo(() => {
    function createToast(type: ToastMessage["type"], passiveCopy = false): ShowToast {
      return (text, action) => {
        const id = nextId++;
        setToasts((prev) => [...prev, { id, text, type, action, passiveCopy }].slice(-MAX_TOASTS));
        return id;
      };
    }

    return {
      showError: createToast("error"),
      showInfo: createToast("info"),
      showCopy: createToast("info", true),
      dismissCopies() {
        setToasts((prev) =>
          prev.some((t) => t.passiveCopy) ? prev.filter((t) => !t.passiveCopy) : prev,
        );
      },
      showSuccess: createToast("success"),
      showWarning: createToast("warning"),
      showWorking: createToast("working"),
      dismiss(id: number) {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      },
    };
  }, []);

  return { toasts, ...actions };
}
