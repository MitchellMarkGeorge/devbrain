import { SortDescending, SortAscending, None, Filter, Display, Close, Add } from '../../ui/icons';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { m } from 'motion/react';
import { DURATION, EASE } from '@renderer/styles/tokens';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { ButtonGroup } from '../../ui/ButtonGroup';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuEmpty,
  DropdownMenuFilter,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuList,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSearch,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../../ui/DropdownMenu';
import { renderIcon, type IconSource } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../../ui/Select';
import { ToggleGroup } from '../../ui/ToggleGroup';
import styles from './ListToolbar.module.css';

/** A choice in one of the toolbar's menus. */
export interface ListToolbarOption<Value extends string = string> {
  value: Value;
  label: string;
  icon?: IconSource;
}

function RadioItems<Value extends string>({ options }: { options: ListToolbarOption<Value>[] }) {
  return options.map((option) => (
    <DropdownMenuRadioItem key={option.value} value={option.value} icon={option.icon}>
      {option.label}
    </DropdownMenuRadioItem>
  ));
}

export interface ListStatusChipProps<Value extends string = string> {
  /** the chip's name; "Status" by default */
  label?: string;
  icon: IconSource;
  /** the scopes that span several statuses: Open, All */
  options: ListToolbarOption<Value>[];
  /** each status alone, under a separator */
  statuses?: ListToolbarOption<Value>[];
  value: Value;
  /** the value is not the page's default: a compact window, which hides the value, draws it pressed */
  active?: boolean;
  /** a narrow window: the chip keeps its name and drops its value */
  compact?: boolean;
  /** draws the menu open at first, for a picture of it */
  defaultOpen?: boolean;
  onChange: (value: Value) => void;
}

/**
 * The status a list shows, first in its toolbar: a chip that is always there (a list always has a
 * status scope, so it has no ×), opening the scopes and then each status alone.
 */
export function ListStatusChip<Value extends string = string>({
  label = 'Status',
  icon,
  options,
  statuses = [],
  value,
  active,
  compact,
  defaultOpen,
  onChange,
}: ListStatusChipProps<Value>) {
  const current = [...options, ...statuses].find((option) => option.value === value);
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            // one status alone shows its own icon; a scope (Open, All) has none, and keeps the chip's
            icon={current?.icon ?? icon}
            value={current?.label}
            hideValue={compact}
            active={active}
          >
            {label}
          </Button>
        }
      />
      <DropdownMenuContent width="sm" align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next: string) => onChange(next as Value)}
          >
            <RadioItems options={options} />
            {statuses.length > 0 && <DropdownMenuSeparator />}
            <RadioItems options={statuses} />
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface ListFilterFieldBase {
  id: string;
  label: string;
  icon: IconSource;
  options: ListToolbarOption[];
  /**
   * gives the field's submenu a search row with this placeholder ("Search projects…"): for a
   * field whose values are the user's own, and so may be many
   */
  search?: string;
}

/** A field that holds one value (Due): its values are a choice of one. */
export interface ListSingleFilterField extends ListFilterFieldBase {
  multiple?: false;
  /** the value it is filtered to; none: not filtering */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}

/** A field that holds several values, meaning "any of these" (Priority): each ticks on its own. */
export interface ListMultiFilterField extends ListFilterFieldBase {
  multiple: true;
  /** the values it is filtered to; empty: not filtering */
  value: readonly string[];
  onChange: (value: string[]) => void;
}

/** One thing a list can be filtered by, and what it is filtered to. */
export type ListFilterField = ListSingleFilterField | ListMultiFilterField;

/** The values a field is filtered to: none, one, or for a `multiple` field several. */
function valuesOf(field: ListFilterField): readonly string[] {
  if (field.multiple) return field.value;
  return field.value === undefined ? [] : [field.value];
}

/**
 * What a field is filtered to, in words: one value's label ("High"), two side by side
 * ("High, Medium"), and from three the first with how many more ("High +2"). In the options'
 * order, whatever order they were ticked in.
 */
export function filterSummary(field: ListFilterField): { text: string; more: number } {
  const values = valuesOf(field);
  const labels = field.options
    .filter((option) => values.includes(option.value))
    .map((option) => option.label);
  if (values.length <= 2) return { text: labels.join(', '), more: 0 };
  return { text: labels[0] ?? '', more: values.length - 1 };
}

/**
 * A chip's icon: its value's own when the field is filtered to one value (a project's folder in
 * its colour, a priority's gauge), so the chip shows what was picked and not only its name; the
 * field's when the value has none, or when several values are chosen.
 */
function chipIcon(field: ListFilterField): IconSource | undefined {
  const values = valuesOf(field);
  if (values.length !== 1) return field.icon;
  return field.options.find((option) => option.value === values[0])?.icon ?? field.icon;
}

/**
 * A field's summary, in a chip or a menu: the text is cut with "…" before "+2" is. Two values are
 * marked (`data-two`), the second apart from the first: a chip short of room drops the second for
 * "+1" before any of its text is cut (`[data-compact]`, set as the row is laid out).
 */
function FieldSummary({ field, className }: { field: ListFilterField; className?: string }) {
  const { text, more } = filterSummary(field);
  const two = valuesOf(field).length === 2;
  // "High, Medium" as "High" and ", Medium"
  const comma = two ? text.indexOf(', ') : -1;
  return (
    <span className={cn(styles.summary, className)} data-two={comma > 0 ? '' : undefined}>
      <span data-summary-text="" className={styles.summaryText}>
        {comma > 0 ? (
          <>
            {text.slice(0, comma)}
            <span className={styles.rest}>{text.slice(comma)}</span>
          </>
        ) : (
          text
        )}
      </span>
      {more > 0 && <span className={styles.more}> +{more}</span>}
    </span>
  );
}

/** `values` with `value` ticked or unticked, in the options' order (a value with no option last). */
function toggled(field: ListMultiFilterField, value: string, checked: boolean): string[] {
  const next = new Set(field.value);
  if (checked) next.add(value);
  else next.delete(value);
  const known = field.options.map((option) => option.value).filter((known) => next.has(known));
  return [...known, ...[...next].filter((other) => !known.includes(other))];
}

/**
 * A field's values, under a search row for a field that asks for one (the menu or submenu around
 * them must then be in a `DropdownMenuFilter`): radio buttons for a choice of one, checkboxes for
 * a `multiple` field. Each value draws its control, and neither kind closes the menu, so several
 * values, and then other fields, can be set in one visit. `any` puts "Any" first, which removes
 * the filter.
 */
function FieldValues({ field, any }: { field: ListFilterField; any?: boolean }) {
  const values = field.multiple ? (
    <DropdownMenuGroup>
      {any && (
        <DropdownMenuCheckboxItem
          indicator="control"
          icon={None}
          checked={field.value.length === 0}
          onCheckedChange={() => field.onChange([])}
        >
          Any
        </DropdownMenuCheckboxItem>
      )}
      {field.options.map((option) => (
        <DropdownMenuCheckboxItem
          key={option.value}
          indicator="control"
          icon={option.icon}
          checked={field.value.includes(option.value)}
          onCheckedChange={(checked) => field.onChange(toggled(field, option.value, checked))}
        >
          {option.label}
        </DropdownMenuCheckboxItem>
      ))}
    </DropdownMenuGroup>
  ) : (
    <DropdownMenuRadioGroup
      value={field.value ?? ''}
      onValueChange={(next: string) => field.onChange(next === '' ? undefined : next)}
    >
      {any && (
        <DropdownMenuRadioItem value="" icon={None} indicator="control" closeOnClick={false}>
          Any
        </DropdownMenuRadioItem>
      )}
      {field.options.map((option) => (
        <DropdownMenuRadioItem
          key={option.value}
          value={option.value}
          icon={option.icon}
          indicator="control"
          closeOnClick={false}
        >
          {option.label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
  if (field.search === undefined) return values;
  return (
    <>
      <DropdownMenuSearch aria-label={field.search} placeholder={field.search} />
      <DropdownMenuList>{values}</DropdownMenuList>
      <DropdownMenuEmpty>No matches</DropdownMenuEmpty>
    </>
  );
}

/** Makes the menu or submenu inside it searchable, for a field with a search row. */
function Searchable({ field, children }: { field: ListFilterField; children: ReactNode }) {
  // typing in the search row filters this field's values only
  if (field.search === undefined) return children;
  return <DropdownMenuFilter autoHighlight>{children}</DropdownMenuFilter>;
}

/**
 * A field in the Filter menu: an item naming the field and what it is filtered to, opening its
 * values in a submenu, "Any" first.
 */
function FieldSubmenu({ field }: { field: ListFilterField }) {
  const set = valuesOf(field).length > 0;
  return (
    <Searchable field={field}>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger
          icon={field.icon}
          value={set ? <FieldSummary field={field} className={styles.menuValue} /> : undefined}
        >
          {field.label}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent width={field.search === undefined ? 'sm' : 'lg'}>
          <FieldValues field={field} any />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </Searchable>
  );
}

/**
 * Tells `onOpenChange` a menu is closed when the component that draws it goes: a chip whose last
 * value is unticked in its own menu leaves with the menu still open, and nothing else reports it.
 */
function useClosedOnUnmount(onOpenChange: (open: boolean) => void) {
  useEffect(() => () => onOpenChange(false), [onOpenChange]);
}

/**
 * A filter that is set, as a chip: "Priority High, Medium" joined to its ×. Its value opens the
 * field's values straight away, with no trip through the Filter menu; its × removes the filter.
 * `hidden`: it does not fit the row (see `ListFilters`).
 */
function FilterChip({
  field,
  hidden,
  onOpenChange,
}: {
  field: ListFilterField;
  hidden: boolean;
  /** its menu opened or closed */
  onOpenChange: (open: boolean) => void;
}) {
  useClosedOnUnmount(onOpenChange);
  return (
    <ButtonGroup
      aria-label={`${field.label} filter`}
      data-chip=""
      // a chip that is not seen is out of the accessibility tree and the tab order too
      aria-hidden={hidden || undefined}
      className={cn(styles.chip, hidden && styles.hidden)}
    >
      <Searchable field={field}>
        <DropdownMenu onOpenChange={onOpenChange}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                icon={chipIcon(field)}
                className={styles.chipButton}
                value={<FieldSummary field={field} className={styles.chipValue} />}
              >
                {field.label}
              </Button>
            }
          />
          <DropdownMenuContent
            width={field.search === undefined ? 'sm' : 'lg'}
            align="start"
            aria-label={field.label}
          >
            <FieldValues field={field} />
          </DropdownMenuContent>
        </DropdownMenu>
      </Searchable>
      <Button
        variant="outline"
        size="icon"
        icon={Close}
        aria-label={`Remove ${field.label} filter`}
        className={styles.chipRemove}
        onClick={() => (field.multiple ? field.onChange([]) : field.onChange(undefined))}
      />
    </ButtonGroup>
  );
}

// the room kept after the chips for the marker of those that are hidden: "+2"
const MORE_WIDTH = 52;
// the least of a second value that is worth showing after the first: ", Me…"
const MIN_SECOND_WIDTH = 36;
// the least of a chip's value that is shown, cut with "…": room for "High +1"
const MIN_VALUE_WIDTH = 64;

/** A chip as the fit sees it: its own width, and the least it can shrink to (gap included in both). */
export interface ChipSize {
  width: number;
  min: number;
}

/**
 * How many chips, from the start, are shown in `available`. All of them while they fit, shrunk if
 * need be: a chip can give up its value's text, down to its `min`. When they don't fit even at
 * their least, chips are hidden from the end, with room kept for the "+N" marker.
 */
export function fitChips(chips: ChipSize[], available: number): number {
  if (chips.reduce((sum, chip) => sum + chip.min, 0) <= available) return chips.length;
  let used = MORE_WIDTH;
  let fit = 0;
  for (const chip of chips) {
    if (used + chip.min > available) break;
    used += chip.min;
    fit += 1;
  }
  return fit;
}

/**
 * Lays the chips of `row` out in the room its "Clear" leaves, and returns how many are shown
 * (`fitChips`). Three rules: a chip is as wide as its text; when the row is short the chips shown
 * shrink, their text cut with "…" (the row's flex layout shares the room out, none going below its
 * least); and the chips that don't fit even so are hidden, from the end. `keep` holds the count
 * where it is (a menu of the row is open: a chip must not hide under it). A row that has not been
 * laid out shows them all.
 */
function layOut(row: HTMLElement, keep?: number): number {
  const chips = [...row.querySelectorAll<HTMLElement>('[data-chip]')];
  // each chip whole and at its own width, to be read
  for (const chip of chips) {
    chip.style.flex = 'none';
    chip.style.minWidth = '';
    delete chip.dataset.compact;
  }
  if (row.clientWidth === 0) return chips.length;
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const clear = row.querySelector<HTMLElement>('[data-clear]');
  const available = row.clientWidth - (clear ? clear.offsetWidth + gap : 0);
  const sizes = chips.map((chip): ChipSize => {
    const width = chip.offsetWidth + gap;
    const text = chip.querySelector<HTMLElement>('[data-summary-text]');
    const spare = Math.max(0, (text?.offsetWidth ?? 0) - MIN_VALUE_WIDTH);
    return { width, min: width - spare };
  });
  const shown = keep === undefined ? fitChips(sizes, available) : Math.min(keep, chips.length);
  chips.forEach((chip, index) => {
    // A chip that is shown may shrink, as far as its least, in proportion to the text it has to
    // give (flex weighs a shrink factor by the width, hence the division): a long value gives
    // way more than a short one. A hidden chip keeps its own width.
    const { width, min } = sizes[index]!;
    // (scaled up: factors that add up to less than 1 would leave part of the overflow in place)
    chip.style.flex = index < shown ? `0 ${((width - min) / width) * 1000} auto` : 'none';
    chip.style.minWidth = index < shown ? `${min - gap}px` : '';
  });
  return shown;
}

/**
 * Marks the chips of `row` whose two values are cut so short that the second no longer shows:
 * "High…" reads as one value, so such a chip says "High +1" instead (`[data-compact]`). Read with
 * the row as it is drawn, so after `layOut`'s count is on the page; from the end, each chip read
 * after the one before it has made room.
 */
function markCompact(row: HTMLElement) {
  const chips = [...row.querySelectorAll<HTMLElement>('[data-chip]:not([aria-hidden])')];
  for (const chip of chips) delete chip.dataset.compact;
  for (const chip of chips.reverse()) {
    const text = chip.querySelector<HTMLElement>('[data-two] [data-summary-text]');
    const second = text?.querySelector<HTMLElement>('span');
    if (!text || !second) continue;
    const first = text.scrollWidth - second.offsetWidth;
    if (text.clientWidth < first + MIN_SECOND_WIDTH) chip.dataset.compact = '';
  }
}

/** "+2": how many chips are hidden, after the last one shown; its menu has their fields. */
function HiddenChips({
  fields,
  onOpenChange,
}: {
  fields: ListFilterField[];
  onOpenChange: (open: boolean) => void;
}) {
  useClosedOnUnmount(onOpenChange);
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            aria-label={`${fields.length} more ${fields.length === 1 ? 'filter' : 'filters'}`}
            className={styles.hiddenCount}
          >
            +{fields.length}
          </Button>
        }
      />
      <DropdownMenuContent width="sm" align="start" aria-label="More filters">
        {fields.map((field) => (
          <FieldSubmenu key={field.id} field={field} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface ListFiltersProps {
  fields: ListFilterField[];
  /** removes every filter: "Clear" at the row's end, while any is set */
  onClear: () => void;
}

/**
 * The filters that are set, at the toolbar's start: a chip for each, in the fields' order, each
 * opening its own field's values. Filters are added from the `ListFilterButton` at the toolbar's
 * end, beside Display, which is why nothing here moves when one is.
 *
 * The row is one line. A chip is as wide as its text; when the row is short the chips shrink, their
 * text cut with "…"; and the chips that don't fit even so are hidden, from the end, and a "+2" after the last one shown says how many: its menu has those fields, each opening its values, so a hidden
 * filter is still two clicks away. A hidden chip stays in the row, unseen and out of its flow, so
 * its width can always be read: how many fit is counted from the page as it is, with nothing
 * remembered.
 *
 * While a filter is set, "Clear" sits at the row's end (before the toolbar's end group).
 */
export function ListFilters({ fields, onClear }: ListFiltersProps) {
  const set = fields.filter((field) => valuesOf(field).length > 0);
  const row = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(set.length);
  const [rowWidth, setRowWidth] = useState(0);
  // A menu of the row is open (a chip's, or the marker's). Ticking a value in it changes what the
  // chips say, and so which fit; a chip that hid then, or a marker that went, would take the open
  // menu with it. So the count is held until the menu closes.
  const [menuOpen, setMenuOpen] = useState(false);
  const shownNow = useRef(shown);
  // What the fit depends on, besides the row's width: which chips there are and what they say. A
  // value's label can arrive after its chip (a project's name, once the projects load).
  const chipsKey = set
    .map((field) => {
      const { text, more } = filterSummary(field);
      return `${field.id}:${text}:${more}`;
    })
    .join('|');

  useLayoutEffect(() => {
    const element = row.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setRowWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!row.current) return;
    const next = layOut(row.current, menuOpen ? shownNow.current : undefined);
    shownNow.current = next;
    setShown(next);
  }, [chipsKey, rowWidth, menuOpen]);

  // after the count above is drawn: the hidden chips out of the row, the marker in it
  useLayoutEffect(() => {
    if (row.current) markCompact(row.current);
  }, [shown, chipsKey, rowWidth, menuOpen]);

  const hidden = set.slice(shown);
  return (
    <div ref={row} className={styles.filters}>
      {set.map((field, index) => (
        <FilterChip
          key={field.id}
          field={field}
          hidden={index >= shown}
          onOpenChange={setMenuOpen}
        />
      ))}
      {hidden.length > 0 && <HiddenChips fields={hidden} onOpenChange={setMenuOpen} />}
      {set.length > 0 && (
        <Button
          variant="ghost"
          data-clear=""
          aria-label="Clear filters"
          className={styles.clear}
          onClick={onClear}
        >
          Clear
        </Button>
      )}
    </div>
  );
}

export interface ListFilterButtonProps extends ListFiltersProps {
  /** draws the menu open at first, for a picture of it */
  defaultOpen?: boolean;
}

/**
 * The Filter menu's content: an item for each field, showing what it is filtered to and opening
 * its values in a submenu, with a search row for a field that asks for one, and "Clear filters"
 * last while any is set.
 */
function FilterMenuContent({
  fields,
  onClear,
  align,
}: ListFiltersProps & { align: 'start' | 'end' }) {
  const anySet = fields.some((field) => valuesOf(field).length > 0);
  return (
    // the wider menu: a field's name ("Linked to") and two of its values fit on one line
    <DropdownMenuContent align={align} aria-label="Filter">
      <DropdownMenuGroup>
        <DropdownMenuLabel>Filter by</DropdownMenuLabel>
        {fields.map((field) => (
          <FieldSubmenu key={field.id} field={field} />
        ))}
      </DropdownMenuGroup>
      {anySet && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={None} onClick={onClear}>
            Clear filters
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  );
}

export interface ListFilterButtonProps extends ListFiltersProps {
  /** draws the menu open at first, for a picture of it */
  defaultOpen?: boolean;
}

/**
 * The Filter button, at the toolbar's end before Display: a button on the control surface with its
 * label. Its menu has an item for each field, showing what it is filtered to and opening its
 * values in a submenu. A field holds one value (radio buttons), or with `multiple` several,
 * meaning "any of these" (checkboxes); picking a value never closes the menu. The button is the
 * same whatever is set and the chips are drawn on their own row (`ListFilterRow`), so it never
 * moves and its menu stays under the pointer while values are ticked.
 */
export function ListFilterButton({ fields, defaultOpen, onClear }: ListFilterButtonProps) {
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger
        render={
          <Button icon={Filter} aria-label="Filter">
            Filter
          </Button>
        }
      />
      <FilterMenuContent fields={fields} onClear={onClear} align="end" />
    </DropdownMenu>
  );
}

export interface ListViewsProps<Value extends string = string> {
  /** the views, as plain words: Open, Upcoming, Completed, All */
  options: ListToolbarOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  /** what the group is called to a screen reader ("View", "Tab") */
  label?: string;
}

/**
 * The views at the top of a list page: plain words, the current one on the control surface. The
 * surface is one element shared between the words (Motion's `layoutId`), so choosing another
 * slides it there (200ms, `ease-move`); the list below changes at once. No counts: each group
 * counts its rows.
 */
export function ListViews<Value extends string = string>({
  options,
  value,
  onChange,
  label = 'View',
}: ListViewsProps<Value>) {
  const thumb = useId();
  return (
    <div role="group" aria-label={label} className={styles.views}>
      {options.map((option) => {
        const current = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={current}
            className={styles.view}
            onClick={() => onChange(option.value)}
          >
            {current && (
              <m.span
                layoutId={thumb}
                className={styles.thumb}
                transition={{ duration: DURATION['duration-medium'], ease: EASE['ease-move'] }}
                aria-hidden
              />
            )}
            <span className={styles.viewLabel}>
              {option.icon != null && renderIcon(option.icon, 14)}
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * A filter that is set, on the filters' row: a capsule on the control surface, "Project **Auth
 * Overhaul**" and its ×. Its words open the field's values straight away; its × removes it.
 */
function FilterRowChip({ field }: { field: ListFilterField }) {
  return (
    <span className={styles.rowChip} data-chip="" role="group" aria-label={`${field.label} filter`}>
      <Searchable field={field}>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button type="button" className={styles.rowChipValue}>
                {field.label} <FieldSummary field={field} className={styles.rowChipSummary} />
              </button>
            }
          />
          <DropdownMenuContent
            width={field.search === undefined ? 'sm' : 'lg'}
            align="start"
            aria-label={field.label}
          >
            <FieldValues field={field} />
          </DropdownMenuContent>
        </DropdownMenu>
      </Searchable>
      <IconButton
        size="xs"
        tone="muted"
        icon={Close}
        label={`Remove ${field.label} filter`}
        className={styles.rowChipRemove}
        onClick={() => (field.multiple ? field.onChange([]) : field.onChange(undefined))}
      />
    </span>
  );
}

/**
 * The filters that are set, on a row of their own under the views, only while any are: a chip
 * each, in the fields' order, then "+ Filter" (the Filter menu) and, at the row's end, "Clear".
 * The row wraps rather than hiding chips behind a count, so every filter is in view.
 */
export function ListFilterRow({ fields, onClear }: ListFiltersProps) {
  const set = fields.filter((field) => valuesOf(field).length > 0);
  if (set.length === 0) return null;
  return (
    <div role="group" aria-label="Filters" className={styles.filterRow}>
      {set.map((field) => (
        <FilterRowChip key={field.id} field={field} />
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button type="button" className={styles.ghost}>
              <Add size={12} aria-hidden /> Filter
            </button>
          }
        />
        <FilterMenuContent fields={fields} onClear={onClear} align="start" />
      </DropdownMenu>
      <button
        type="button"
        className={cn(styles.ghost, styles.rowClear)}
        aria-label="Clear filters"
        onClick={onClear}
      >
        Clear
      </button>
    </div>
  );
}

interface Choice<Value extends string> {
  options: ListToolbarOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
}

export interface ListDisplayProps<
  Layout extends string = string,
  GroupBy extends string = string,
  Sort extends string = string,
> {
  /** the layouts, as a switch at the popover's top: List and Board, List and Cards */
  layout: Choice<Layout>;
  /** the groupings, the first being "None"; leave out for a list with no groups */
  groupBy?: Choice<GroupBy>;
  /** what the list is sorted by, and which way; leave out for a layout that orders itself */
  sort?: Choice<Sort> & { dir: 'asc' | 'desc'; onDirChange: (dir: 'asc' | 'desc') => void };
  /** a line under the layout switch, for a layout with nothing else to set (the board) */
  note?: string;
  /** a narrow window: the button keeps its name and drops its value */
  compact?: boolean;
  /** draws the popover open at first, for a picture of it */
  defaultOpen?: boolean;
}

function ChoiceSelect<Value extends string>({
  label,
  choice,
}: {
  label: string;
  choice: Choice<Value>;
}) {
  return (
    <Select
      items={choice.options}
      value={choice.value}
      onValueChange={(next) => choice.onChange(next as Value)}
    >
      <SelectTrigger size="sm" aria-label={label} className={styles.select} />
      <SelectContent>
        {choice.options.map((option) => (
          <SelectItem key={option.value} value={option.value} icon={option.icon}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * How a list is drawn, at its toolbar's end: one "Display" button opening the layout, the grouping
 * and the sort with its direction. The button's value is what orders the page: the sort, or the
 * layout when it orders itself.
 */
export function ListDisplay<
  Layout extends string = string,
  GroupBy extends string = string,
  Sort extends string = string,
>({ layout, groupBy, sort, note, compact, defaultOpen }: ListDisplayProps<Layout, GroupBy, Sort>) {
  const value = sort
    ? sort.options.find((option) => option.value === sort.value)?.label
    : layout.options.find((option) => option.value === layout.value)?.label;
  return (
    <Popover defaultOpen={defaultOpen}>
      <PopoverTrigger
        render={
          <Button icon={Display} value={value} hideValue={compact}>
            Display
          </Button>
        }
      />
      <PopoverContent align="end" aria-label="Display">
        <div className={styles.display}>
          <ToggleGroup
            aria-label="Layout"
            value={layout.value}
            onValueChange={(next) => layout.onChange(next as Layout)}
            items={layout.options}
            className={styles.layouts}
          />
          {groupBy && (
            <div className={styles.row}>
              <span className={styles.rowLabel}>Group by</span>
              <ChoiceSelect label="Group by" choice={groupBy} />
            </div>
          )}
          {sort && (
            <div className={styles.row}>
              <span className={styles.rowLabel}>Sort by</span>
              <div className={styles.sort}>
                <ChoiceSelect label="Sort by" choice={sort} />
                <Button
                  variant="outline"
                  size="icon-sm"
                  icon={sort.dir === 'asc' ? SortAscending : SortDescending}
                  aria-label={sort.dir === 'asc' ? 'Ascending' : 'Descending'}
                  onClick={() => sort.onDirChange(sort.dir === 'asc' ? 'desc' : 'asc')}
                />
              </div>
            </div>
          )}
          {note && <span className={styles.note}>{note}</span>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
