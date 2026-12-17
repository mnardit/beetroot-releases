import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconInfoCircle,
  IconLoader2,
  IconX,
} from "@tabler/icons-react";
import { ToastContext, useToastProvider, type ToastMessage } from "../hooks/useToast";
import { TOAST_DISMISS_MS } from "../lib/constants";
import { getTranslation } from "../lib/i18n";
import { ownsTextUndo } from "../lib/selection";
import { Kbd } from "./Kbd";
import { Tooltip } from "./Tooltip";
import "../styles/Toast.css";

const icons = {
  error: IconAlertCircle,
  info: IconInfoCircle,
  success: IconCircleCheck,
  warning: IconAlertTriangle,
  working: IconLoader2,
};

function watchTextUndo(update: () => void) {
  const events = ["focusin", "focusout", "input"];
  for (const event of events) document.addEventListener(event, update, true);
  return () => {
    for (const event of events) document.removeEventListener(event, update, true);
  };
}

function Toast({ toast, dismiss }: { toast: ToastMessage; dismiss: (id: number) => void }) {
  const Icon = icons[toast.type];
  // Focus and typing can change who owns Ctrl+Z while the toast is visible.
  const shortcut = useSyncExternalStore(
    toast.action?.shortcut === "Ctrl+Z" ? watchTextUndo : () => () => {},
    () =>
      toast.action?.shortcut === "Ctrl+Z" && ownsTextUndo(document.activeElement)
        ? undefined
        : toast.action?.shortcut,
  );
  // ToastProvider sits above the app’s translation provider.
  const close = getTranslation("close");
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [exiting, setExiting] = useState(false);
  const remaining = useRef(toast.action ? 7000 : TOAST_DISMISS_MS);
  const paused = hover || focus;
  useEffect(() => {
    if (exiting) {
      const timer = setTimeout(() => dismiss(toast.id), 150);
      return () => clearTimeout(timer);
    }
    if (paused || toast.type === "error" || toast.type === "working") return;
    const start = Date.now();
    const timer = setTimeout(() => setExiting(true), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(1000, remaining.current - (Date.now() - start));
    };
  }, [paused, exiting, toast.id, toast.type, dismiss]);

  return (
    <div
      className={`toast toast--${toast.type}${exiting ? " toast--exiting" : ""}`}
      role={toast.type === "error" ? "alert" : undefined}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
      onClick={() => setExiting(true)}
    >
      <Icon className={toast.type === "working" ? "icon-spin" : undefined} aria-hidden />
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          className="bar-button toast__action"
          disabled={exiting}
          aria-keyshortcuts={shortcut?.replace(/\bCtrl\b/g, "Control")}
          onClick={(e) => {
            e.stopPropagation();
            toast.action?.onClick();
          }}
        >
          {toast.action.label}
          {shortcut && <Kbd aria-hidden>{shortcut}</Kbd>}
        </button>
      )}
      <Tooltip text={close}>
        <button
          type="button"
          className="bar-button bar-button--ghost toast__close"
          aria-label={close}
        >
          <IconX aria-hidden />
        </button>
      </Tooltip>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { toasts, ...actions } = useToastProvider();
  const stack = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = stack.current!;
    const showNewest = () => {
      // scrollHeight also counts the entrance animation's translateY.
      const last = element.lastElementChild as HTMLElement;
      const overflow = last.offsetTop + last.offsetHeight > element.clientHeight;
      element.toggleAttribute("data-overflow", overflow);
      if (overflow && !element.contains(document.activeElement))
        element.scrollTop = element.scrollHeight;
    };
    const observer = new ResizeObserver(showNewest);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    showNewest();
    return () => observer.disconnect();
  }, [toasts]);
  return (
    <ToastContext.Provider value={actions}>
      {children}
      <div ref={stack} className="toast-container" id="toast-container">
        <div
          className="toast-stack"
          role="status"
          aria-atomic="false"
          aria-relevant="additions text"
        >
          {toasts.map(
            (toast) =>
              toast.type !== "error" && (
                <Toast key={toast.id} toast={toast} dismiss={actions.dismiss} />
              ),
          )}
        </div>
        {toasts.map(
          (toast) =>
            toast.type === "error" && (
              <Toast key={toast.id} toast={toast} dismiss={actions.dismiss} />
            ),
        )}
      </div>
    </ToastContext.Provider>
  );
}
