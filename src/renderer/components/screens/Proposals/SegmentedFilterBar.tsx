/**
 * A proposal for the filters' row (`ListFilterRow`): the filters that are set in a bar of their
 * own, each a squared chip in segments. See docs/design-system/proposals/segmented-filter-bar.md.
 * Not used by the app.
 */
import { cn } from '../../lib/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/DropdownMenu';
import { renderIcon } from '../../ui/Icon';
import { Add, Close } from '../../ui/icons';
import {
  FieldSummary,
  FieldValues,
  FilterMenuContent,
  Searchable,
  type ListFilterField,
  type ListFiltersProps,
} from '../../lists/ListToolbar/ListToolbar';
import styles from './SegmentedFilterBar.module.css';

function isSet(field: ListFilterField): boolean {
  return field.multiple ? field.value.length > 0 : field.value !== undefined;
}

/** "is" for one value, "is any of" for several: words between the field and its value. */
function operatorOf(field: ListFilterField): string {
  return field.multiple && field.value.length > 1 ? 'is any of' : 'is';
}

/**
 * A filter that is set: "[icon] Field │ Value │ ×" in one squared chip, the lines its full
 * height. The field and the value are one button, opening the field's values; the × removes the
 * filter. With `operator`, "is" or "is any of" has a segment of its own between them.
 */
function SegmentedChip({ field, operator }: { field: ListFilterField; operator: boolean }) {
  return (
    <span className={styles.chip} data-chip="" role="group" aria-label={`${field.label} filter`}>
      <Searchable field={field}>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button type="button" className={styles.value}>
                <span className={styles.segment}>
                  {renderIcon(field.icon, 12)}
                  {field.label}
                </span>{' '}
                {operator && (
                  <>
                    <span className={cn(styles.segment, styles.operator)}>
                      {operatorOf(field)}
                    </span>{' '}
                  </>
                )}
                <span className={cn(styles.segment, styles.summary)}>
                  <FieldSummary field={field} />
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
      <button
        type="button"
        className={styles.remove}
        aria-label={`Remove ${field.label} filter`}
        onClick={() => (field.multiple ? field.onChange([]) : field.onChange(undefined))}
      >
        <Close size={12} aria-hidden />
      </button>
    </span>
  );
}

export interface SegmentedFilterBarProps extends ListFiltersProps {
  /** draws "is" (or "is any of") between each field and its value */
  operator?: boolean;
}

/**
 * The filters that are set, in a bar under the views, only while any are: a chip each, in the
 * fields' order, then "+" (the Filter menu) and, at the bar's end, "Clear". The bar wraps.
 */
export function SegmentedFilterBar({ fields, onClear, operator = false }: SegmentedFilterBarProps) {
  const set = fields.filter(isSet);
  if (set.length === 0) return null;
  return (
    <div role="group" aria-label="Filters" className={styles.bar}>
      <div className={styles.chips}>
        {set.map((field) => (
          <SegmentedChip key={field.id} field={field} operator={operator} />
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button type="button" className={styles.add} aria-label="Add filter">
                <Add size={14} aria-hidden />
              </button>
            }
          />
          <FilterMenuContent fields={fields} onClear={onClear} align="start" />
        </DropdownMenu>
      </div>
      <button type="button" className={styles.clear} aria-label="Clear filters" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}
