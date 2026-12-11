import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  Switch,
  ToggleGroup,
} from '@renderer/components';

export interface Option<V extends string> {
  value: V;
  label: string;
}

/**
 * A setting picked from a list of more than three: the default button with the value's label and a
 * chevron, opening a menu with the current one checked.
 */
export function SettingSelect<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  /** names the control for screen readers: the row's label */
  label: string;
  value: V;
  options: readonly Option<V>[];
  onChange: (value: V) => void;
}) {
  return (
    <Select
      items={options as Option<V>[]}
      value={value}
      onValueChange={(next) => {
        if (next != null) onChange(next as V);
      }}
    >
      <SelectTrigger aria-label={label} />
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A setting with two or three short values side by side (12 hour / 24 hour). */
export function SettingToggle<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly Option<V>[];
  onChange: (value: V) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onChange(next as V)}
      items={options as Option<V>[]}
    />
  );
}

/** A setting that is on or off. */
export function SettingSwitch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />;
}
