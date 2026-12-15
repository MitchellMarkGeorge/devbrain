import { SortDescending, SortAscending, None, Filter, Display, Close, Add } from '../../ui/icons';
import { isValidElement, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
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
  /**
   * a CSS colour for an icon from `ui/icons` (`var(--status-overdue)` for Overdue), in the menus
   * and the chip alike; a node (a `StatusIcon`) keeps its own
   */
  color?: string;
}

/** An option's icon in its colour: an icon component tinted, a node as it is. */
function optionIcon(option: ListToolbarOption, size: number): IconSource {
  if (option.color === undefined || option.icon == null || isValidElement(option.icon)) {
    return option.icon;
  }
  return renderIcon(option.icon, size, option.color);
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
  /**
   * the app answers the search row rather than the menu filtering `options` itself: for values
   * the app loads a page of (projects), it searches for what is typed and passes what it found as
   * `options`, the values filtered to among them so they keep their labels. With `onQueryChange`.
   */
  query?: string;
  onQueryChange?: (query: string) => void;
  /** a search the app is answering hasn't answered yet: the empty list says "Searching…" */
  searching?: boolean;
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

/** A field's summary, in a chip or a menu: the text is cut with "…" before "+2" is. */
function FieldSummary({ field, className }: { field: ListFilterField; className?: string }) {
  const { text, more } = filterSummary(field);
  return (
    <span className={cn(styles.summary, className)}>
      <span className={styles.summaryText}>{text}</span>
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
          icon={optionIcon(option, 16)}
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
          icon={optionIcon(option, 16)}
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
      <DropdownMenuEmpty>{field.searching ? 'Searching…' : 'No matches'}</DropdownMenuEmpty>
    </>
  );
}

/** Makes the menu or submenu inside it searchable, for a field with a search row. */
function Searchable({ field, children }: { field: ListFilterField; children: ReactNode }) {
  if (field.search === undefined) return children;
  // the app answers what is typed: the menu shows its options as they are
  if (field.onQueryChange !== undefined) {
    return (
      <DropdownMenuFilter
        value={field.query ?? ''}
        onValueChange={field.onQueryChange}
        filter={null}
        autoHighlight
      >
        {children}
      </DropdownMenuFilter>
    );
  }
  // typing in the search row filters this field's values only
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

export interface ListFiltersProps {
  fields: ListFilterField[];
  /** removes every filter: "Clear" at the row's end, while any is set */
  onClear: () => void;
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

/**
 * The glyphs a chip draws before its value, each in a 12px box: one per value its words name (two
 * for "High, Medium", one for "High +2"), none for a value without a glyph or whose glyph is the
 * field's own icon (Source's Synced), so no icon is drawn twice.
 */
function ChipGlyphs({ field }: { field: ListFilterField }) {
  const values = valuesOf(field);
  const picked = field.options.filter((option) => values.includes(option.value));
  const named = picked.length <= 2 ? picked : picked.slice(0, 1);
  const glyphs = named.filter((option) => option.icon != null && option.icon !== field.icon);
  if (glyphs.length === 0) return null;
  return (
    <span className={styles.rowChipGlyphs} aria-hidden>
      {glyphs.map((option) => (
        <span key={option.value} className={styles.rowChipGlyph}>
          {renderIcon(optionIcon(option, 12), 12)}
        </span>
      ))}
    </span>
  );
}

/**
 * A filter that is set, on the filters' row: a capsule on the control surface, the field's icon
 * and name, a thin line, the value's glyphs and words, then its ×: "[icon] Project │ [glyph] **Auth
 * Overhaul**". All but the × is one button, opening the field's values; the × removes it. The
 * icons and the line are decorative: the button is named "Project Auth Overhaul", as its words.
 */
function FilterRowChip({ field }: { field: ListFilterField }) {
  return (
    <span className={styles.rowChip} data-chip="" role="group" aria-label={`${field.label} filter`}>
      <Searchable field={field}>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button type="button" className={styles.rowChipValue}>
                <span className={styles.rowChipField}>
                  {renderIcon(field.icon, 12)}
                  {field.label}
                </span>{' '}
                <span className={styles.rowChipLine} aria-hidden />
                <span className={styles.rowChipSummary}>
                  <ChipGlyphs field={field} />
                  <FieldSummary field={field} className={styles.rowChipWords} />
                </span>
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
        size="sm"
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
