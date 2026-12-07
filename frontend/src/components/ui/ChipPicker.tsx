import { useId } from "react";
import { ChipInput } from "@/fog-ui/fog/combobox";

export interface ChipOption {
  value: string;
  label: string;
  /** Beside the label in the list: a count, a year. */
  hint?: string;
}

/**
 * Choosing several from a long list (shows, networks, keywords): the chosen
 * as removable chips, and a field that narrows the rest as you type. Enter
 * takes the highlighted match — or, with `allowCustom`, what was typed.
 * fog-ui's ChipInput does the work; this keeps Stream's label and hint.
 */
export function ChipPicker({
  label,
  hint,
  options,
  selected,
  onChange,
  placeholder = "Type to find…",
  allowCustom = false,
}: {
  label: string;
  hint?: string;
  options: ChipOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  allowCustom?: boolean;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      <ChipInput
        id={id}
        aria-describedby={hint ? hintId : undefined}
        options={options}
        values={selected}
        onChange={onChange}
        placeholder={placeholder}
        create={allowCustom ? { label: (typed) => `Add “${typed}”`, onCreate: (typed) => onChange([...selected, typed]) } : undefined}
        className="min-h-9 rounded-[var(--radius-control)] border-border bg-input px-2 text-base sm:text-sm"
        contentClassName="z-[70]"
      />
      {hint ? (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
