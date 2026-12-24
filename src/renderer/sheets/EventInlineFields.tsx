import { type KeyboardEvent } from 'react';
import { Place } from '@renderer/components/ui/icons';
import { Input, SheetItemTitle, SheetItemTitleInput } from '@renderer/components';

// a one-line field's keys: Enter (and ⌘↵) saves the sheet's changes, and Esc puts this field back to what is
// saved before it closes the sheet
function fieldKeys(changed: boolean, revert: () => void, submit: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      // handled here, so the fields' own ⌘↵ doesn't save a second time
      e.preventDefault();
      submit();
    }
    if (e.key === 'Escape' && changed) {
      e.stopPropagation();
      revert();
    }
  };
}

// the title, editable in place for a local event
export function SheetTitle({
  value,
  saved,
  readOnly,
  barColor,
  onChange,
  onSubmit,
}: {
  value: string;
  saved: string;
  readOnly: boolean;
  barColor: string | undefined;
  onChange: (title: string) => void;
  onSubmit: () => void;
}) {
  if (readOnly) return <SheetItemTitle barColor={barColor}>{value}</SheetItemTitle>;
  return (
    <SheetItemTitle barColor={barColor}>
      <SheetItemTitleInput
        aria-label="Title"
        aria-invalid={value.trim() === '' || undefined}
        placeholder="Event title"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        onKeyDown={fieldKeys(value !== saved, () => onChange(saved), onSubmit)}
      />
    </SheetItemTitle>
  );
}

// a short text property edited in place (location, meeting link)
export function InlineText({
  label,
  glyph,
  value,
  saved,
  placeholder,
  valid = true,
  autoFocus = false,
  onDone,
  onChange,
  onSubmit,
}: {
  label: string;
  glyph: typeof Place;
  value: string;
  saved: string;
  placeholder: string;
  /** false for text that can't be saved: marked, and Save waits */
  valid?: boolean;
  /** just added from "+ Add": the caret goes in at once */
  autoFocus?: boolean;
  /** it was left: a row added from "+ Add" and left empty goes again */
  onDone: () => void;
  onChange: (text: string) => void;
  onSubmit: () => void;
}) {
  return (
    <Input
      variant="inline"
      icon={glyph}
      aria-label={label}
      aria-invalid={!valid || undefined}
      autoFocus={autoFocus}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.currentTarget.value)}
      onBlur={onDone}
      onKeyDown={fieldKeys(value !== saved, () => onChange(saved), onSubmit)}
    />
  );
}
