import type { ReactNode, Ref } from "react";
import { IconChevronDown, IconX } from "@tabler/icons-react";
import { Tooltip } from "./Tooltip";

interface FilterTriggerProps {
  ref: Ref<HTMLButtonElement>;
  label: string;
  groupName?: string;
  buttonName: string;
  open: boolean;
  onToggle: () => void;
  onClear: () => void;
  clearLabel?: string;
  children: ReactNode;
}

/** The trigger stays mounted when clearing a filter so focus can return to it. */
export function FilterTrigger({
  ref,
  label,
  groupName,
  buttonName,
  open,
  onToggle,
  onClear,
  clearLabel,
  children,
}: FilterTriggerProps) {
  return (
    <div
      className="app-filter__trigger"
      role={clearLabel ? "group" : undefined}
      aria-label={groupName}
    >
      <Tooltip text={buttonName}>
        <button
          ref={ref}
          className="filter-bar__chip"
          onClick={onToggle}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={buttonName}
        >
          {children}
          <span className="app-filter__label">{label}</span>
          <IconChevronDown className="bar-icon-xs app-filter__chevron" aria-hidden="true" />
        </button>
      </Tooltip>
      {clearLabel && (
        <Tooltip text={clearLabel}>
          <button className="app-filter__clear" aria-label={clearLabel} onClick={onClear}>
            <IconX className="bar-icon-xs" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}
