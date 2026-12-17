import { inlineStep } from "../lib/direction";
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type ComponentProps,
} from "react";
import { IconAlertCircle, IconCheck, IconChevronDown } from "@tabler/icons-react";
import type { AppSettings } from "../lib/settings";
import { ChoiceStrip } from "./ChoiceStrip";
import { useSettingsInput } from "../hooks/useSettingsInput";
import { useTranslation } from "../lib/i18n";

export type RowStatus = { message: string; retry?: () => void } | "saved";
export type RowStatuses = Partial<Record<keyof AppSettings, RowStatus>>;
const StatusContext = createContext<RowStatuses>({});

export function SettingsStatuses({ value, children }: { value: RowStatuses; children: ReactNode }) {
  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}

interface RowProps {
  field?: keyof AppSettings;
  error?: string;
  label: string;
  description?: string;
  stacked?: boolean;
  children: ReactNode;
}

export function SettingsRow({ field, error, label, description, stacked, children }: RowProps) {
  const t = useTranslation();
  const id = useId();
  const statuses = useContext(StatusContext);
  const control = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (stacked) return;
    const group = control.current!;
    const row = group.parentElement!;
    // Measure the same intrinsic width on either line so stacking can't
    // feed back into the decision. Larger groups are explicitly stacked.
    const fit = () =>
      row.toggleAttribute("data-wide-control", group.offsetWidth * 3 > row.clientWidth);
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    observer.observe(group);
    fit();
    return () => {
      observer.disconnect();
      row.removeAttribute("data-wide-control");
    };
  }, [stacked]);
  const status: RowStatus | undefined = error ? { message: error } : field && statuses[field];
  return (
    <div
      className={`settings__row${stacked ? " settings__row--stack" : ""}`}
      role="group"
      aria-labelledby={id}
      aria-describedby={description ? id + "-hint" : undefined}
    >
      <div className="settings__text">
        <span className="settings__label" id={id}>
          {label}
        </span>
        {description && (
          <span className="settings__data-hint" id={id + "-hint"}>
            {description}
          </span>
        )}
        {status === "saved" ? (
          <div className="settings__saved" role="status">
            <IconCheck aria-hidden />
            {t("settings.saved")}
          </div>
        ) : (
          status && (
            <div className="settings__error" role="alert">
              <IconAlertCircle aria-hidden />
              <span>{status.message}</span>
              {status.retry && (
                <button className="settings__btn" onClick={status.retry}>
                  {t("error.retry")}
                </button>
              )}
            </div>
          )
        )}
      </div>
      <div ref={control} className="settings__control">
        <LabelContext.Provider value={id}>{children}</LabelContext.Provider>
      </div>
    </div>
  );
}

const LabelContext = createContext<string | undefined>(undefined);
export function SettingsSwitch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className="settings__toggle"
      role="switch"
      aria-labelledby={useContext(LabelContext)}
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
    />
  );
}

export function SettingsSelect<T extends string>({
  value,
  onChange,
  children,
  label,
  disabled,
}: {
  label?: string;
  disabled?: boolean;
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}) {
  const id = useContext(LabelContext);
  return (
    <span className="settings__select">
      <select
        disabled={disabled}
        aria-label={label}
        aria-labelledby={label ? undefined : id}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {children}
      </select>
      <IconChevronDown aria-hidden />
    </span>
  );
}

export function SettingsSegments<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  label?: string;
}) {
  const id = useContext(LabelContext);
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const stripRef = useRef<HTMLDivElement>(null);
  return (
    <ChoiceStrip
      strip={stripRef}
      kind="options"
      selected={selected}
      contentKey={JSON.stringify(options)}
    >
      <div
        role="radiogroup"
        ref={stripRef}
        className="settings__options"
        aria-label={label}
        aria-labelledby={label ? undefined : id}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          const step = inlineStep(e.key);
          let next: number;
          if (e.key === "ArrowDown" || step === 1) next = (selected + 1) % options.length;
          else if (e.key === "ArrowUp" || step === -1)
            next = (selected - 1 + options.length) % options.length;
          else if (e.key === "Home") next = 0;
          else if (e.key === "End") next = options.length - 1;
          else return;
          e.preventDefault();
          e.currentTarget.querySelectorAll("button")[next].focus();
          onChange(options[next].value);
        }}
      >
        {options.map((opt, index) => (
          <button
            key={opt.value}
            type="button"
            className="settings__chip"
            role="radio"
            tabIndex={index === selected ? 0 : -1}
            aria-checked={opt.value === value}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </ChoiceStrip>
  );
}

export function SettingsInput({
  value,
  onCommit,
  ...props
}: Omit<ComponentProps<"input">, "value"> & {
  value: string;
  onCommit: (value: string) => void;
}) {
  const { input } = useSettingsInput(value, onCommit);
  return <input {...props} {...input} />;
}
