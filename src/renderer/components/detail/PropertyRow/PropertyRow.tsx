import {
  Children,
  createContext,
  forwardRef,
  isValidElement,
  useContext,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import {
  Scheduled,
  Priority,
  ParentTask,
  Projects,
  PullRequest,
  Notes,
  Add,
  Calendar,
  ChevronDown,
  LinkTo,
} from '../../ui/icons';
import { SIZE } from '@renderer/styles/tokens';
import { Icon, renderIcon } from '../../ui/Icon';
import { cn } from '../../lib/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '../../ui/DropdownMenu';
import { DropdownMenuTrigger } from '../../ui/DropdownMenu';
import { EntityPill } from '../../entities/EntityPill';
import type { IconSource } from '../../ui/Icon';
import styles from './PropertyRow.module.css';

/** A property the "+ Add" menu offers while it is unset. */
export interface PropertyRowAddItem {
  /** passed to `onAdd`: `'priority'`, `'project'`, … */
  key: string;
  label: string;
  icon?: IconSource;
}

/** What a task can add, in menu order. Pass only the unset ones as `addItems`. */
export const TASK_ADD_ITEMS: PropertyRowAddItem[] = [
  { key: 'priority', label: 'Priority', icon: Priority },
  { key: 'due', label: 'Due date', icon: Calendar },
  { key: 'start', label: 'Start date', icon: Calendar },
  { key: 'project', label: 'Project', icon: Projects },
  { key: 'schedule', label: 'Schedule time', icon: Scheduled },
  { key: 'parent', label: 'Parent task', icon: ParentTask },
  { key: 'event', label: 'Event', icon: LinkTo },
  { key: 'pull-request', label: 'Pull request', icon: PullRequest },
  { key: 'task-note', label: 'Task note', icon: Notes },
];

export interface PropertyRowProps extends ComponentPropsWithoutRef<'div'> {
  /**
   * what the item is, first in the row, as `EntityPill`s that open their pickers. Tasks: status,
   * priority, `DateRange`, project. Projects: status, `DateRange`, progress.
   */
  properties: ReactNode;
  /**
   * what it connects to, after the properties on the same row where there is room: the
   * `SyncedBadge` first, then the event, the parent task and the pull request.
   */
  links?: ReactNode;
  /** a quiet note ending the links: "Synced 3 min ago", "Edits stay in DevBrain" */
  note?: ReactNode;
  /** a quiet label leading the links, after a link glyph: "Linked" */
  linksLabel?: ReactNode;
  /**
   * ends the row in a muted "+ Add" pill, after the links. `false` for synced tasks, whose fields
   * come from the provider. True by default.
   */
  addable?: boolean;
  /** the properties still unset, which the "+ Add" menu offers; no items, no pill */
  addItems?: PropertyRowAddItem[];
  /** called with the picked item's `key` */
  onAdd?: (key: string) => void;
}

/**
 * The pills under a task or project title, in place of a side Properties card: one row that
 * wraps, the properties first, then the links, ending in "+ Add". The links follow the properties
 * on the same line where there is room, so a short row leaves no line half empty.
 */
export const PropertyRow = forwardRef<HTMLDivElement, PropertyRowProps>(function PropertyRow(
  {
    properties,
    links,
    note,
    linksLabel,
    addable = true,
    addItems = TASK_ADD_ITEMS,
    onAdd,
    className,
    ...props
  },
  ref,
) {
  const hasLinks = Children.toArray(links).length > 0;
  return (
    <div ref={ref} className={cn(styles.rows, className)} {...props}>
      {/* two groups by name, one row to the eye: their pills flow together and wrap as one */}
      <div className={styles.part} role="group" aria-label="Properties">
        {properties}
      </div>
      {(hasLinks || note != null) && (
        <div className={styles.part} role="group" aria-label="Links">
          {linksLabel != null && (
            <span className={styles.linksLabel}>
              <Icon icon={LinkTo} size={12} />
              {linksLabel}
            </span>
          )}
          {links}
          {note != null && <span className={styles.note}>{note}</span>}
        </div>
      )}
      {addable && addItems.length > 0 && <PropertyAddMenu items={addItems} onAdd={onAdd} />}
    </div>
  );
});

export interface PropertyAddMenuProps {
  /** the properties still unset, in `TASK_ADD_ITEMS`' order */
  items: PropertyRowAddItem[];
  /** called with the picked item's `key` */
  onAdd?: (key: string) => void;
  /** its words: "Add" by default; "More" where it ends a list that offers the rest in its rows */
  label?: string;
  /** its glyph: `Add` by default */
  glyph?: IconSource;
  /** what it is read as: "Add property" by default */
  'aria-label'?: string;
}

/**
 * "+ Add": a muted pill opening a menu of the properties still unset. Ends a `PropertyRow`'s first
 * line, and a task page's rail. Nothing while every property is set.
 */
export function PropertyAddMenu({
  items,
  onAdd,
  label = 'Add',
  glyph = Add,
  'aria-label': ariaLabel = 'Add property',
}: PropertyAddMenuProps) {
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<EntityPill glyph={glyph} aria-label={ariaLabel} data-empty="" />}
      >
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent width="sm">
        {items.map((item) => (
          <DropdownMenuItem key={item.key} icon={item.icon} onClick={() => onAdd?.(item.key)}>
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface PropertyGroupProps extends Omit<ComponentPropsWithoutRef<'section'>, 'title'> {
  /** its name, a quiet label over it: "Properties", "Linked", "Linear" */
  label: string;
  /**
   * its name's heading level: 2 (the default) in a page's rail, beside the sections under the
   * page's title (its h1); 3 where the group sits under an h2
   */
  headingLevel?: 2 | 3;
  /**
   * `false`: no heading, drawn or hidden. The group stays a `section` named by its label
   * (`aria-label`), a region a screen reader finds by name. A `PropertyRail`'s groups, parted by its
   * hairlines instead
   */
  heading?: boolean;
}

/**
 * A named group of properties: its label in the secondary grey, a heading, then its `PropertyList`.
 * In a page's rail (`PropertyRail`) it draws no heading (`heading={false}`), named by its
 * `aria-label` alone.
 */
export function PropertyGroup({
  label,
  headingLevel = 2,
  heading = true,
  className,
  children,
  ...props
}: PropertyGroupProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section aria-label={label} className={cn(styles.group, className)} {...props}>
      {heading && <Heading className={styles.groupLabel}>{label}</Heading>}
      {children}
    </section>
  );
}

export interface PropertyValueProps extends ComponentPropsWithoutRef<'span'> {
  /** its glyph, 12px (16px among a rail's `plain` values): a status or priority icon, a date's calendar */
  glyph?: IconSource;
  /** a due date's tone (`dueTone`): the value and its glyph in `date-overdue` or `date-today` */
  tone?: 'today' | 'overdue';
  /**
   * a field its provider leaves unset, which DevBrain can't set ("No priority", "No dates"): its
   * words and glyph in the placeholder grey, regular, where a local task's row offers to set it
   */
  empty?: boolean;
}

/**
 * A value that can't be changed or opened here, in a rail (`PropertyList values="plain"`): a synced
 * task's status, priority and dates, which are its provider's. Among a `PropertyRow`'s pills the
 * same value is a read-only `EntityPill` (`interactive={false}`), so the rows read as a local
 * one's. Its glyph and words with no capsule, as the rail's values are. A status or priority icon
 * keeps its colour, as a pill's does; a plain glyph (a date's) is in the secondary grey.
 */
export const PropertyValue = forwardRef<HTMLSpanElement, PropertyValueProps>(function PropertyValue(
  { glyph, tone, empty = false, className, children, ...props },
  ref,
) {
  return (
    <span
      ref={ref}
      className={cn(styles.plainValue, className)}
      data-tone={tone}
      data-empty={empty ? '' : undefined}
      data-slot="property-value"
      {...props}
    >
      {isValidElement(glyph) ? (
        glyph
      ) : (
        <span className={styles.plainGlyph}>{renderIcon(glyph, 12)}</span>
      )}
      <span className={styles.plainText}>{children}</span>
    </span>
  );
});

export interface PropertyListProps extends ComponentPropsWithoutRef<'dl'> {
  /**
   * `rows` (the default, a sheet's): an 88px name, then the value beside it. `stacked` (a page's
   * rail, in its `PropertyRail`): each name over its value, so the value has the column's width
   */
  layout?: 'rows' | 'stacked';
  /**
   * `plain`: a pill among the values draws its 16px glyph and words alone, 13px medium, with no capsule until
   * it is pointed at or open (the hover fill), so a card of rows reads as a list of values, not a
   * stack of chips. A task page's rail. `pill` (the default) leaves the pills as they are
   */
  values?: 'pill' | 'plain';
  /**
   * `hidden`: the names are not drawn (they stay for a screen reader), each value starting at the
   * list's edge with its glyph saying what it is, and its name as its tooltip. A task page's rail,
   * whose values and offers name themselves ("Due Dec 18", "Add project"). `shown` by default
   */
  names?: 'shown' | 'hidden';
}

// whether the list a field is in hides its names: the field then names its value in a tooltip
const NamesHiddenContext = createContext(false);

/**
 * A sheet's (and a page's rail's) properties: each a `PropertyItem` or `PropertyField`, a name in
 * the secondary grey and its value. As rows (a sheet), the name in an 88px column beside the value;
 * stacked (a page's rail), the name over it. Where there is no room for the rail (a narrow page),
 * `PropertyRow` draws the same properties as pills.
 */
export function PropertyList({
  layout = 'rows',
  values = 'pill',
  names = 'shown',
  className,
  ...props
}: PropertyListProps) {
  return (
    <NamesHiddenContext.Provider value={names === 'hidden'}>
      <dl
        className={cn(
          styles.list,
          layout === 'stacked' && styles.stacked,
          values === 'plain' && styles.plainValues,
          names === 'hidden' && styles.namesHidden,
          className,
        )}
        data-layout={layout}
        data-values={values}
        data-names={names}
        {...props}
      />
    </NamesHiddenContext.Provider>
  );
}

export interface PropertyRailProps extends ComponentPropsWithoutRef<'div'> {
  /**
   * `compact`: 12px in, for a card of rows (a task's page), whose values need the width;
   * `default`: 16px
   */
  density?: 'default' | 'compact';
  /**
   * `none`: no card. No fill, no edge and no padding, so the rail is a plain column on the page,
   * its edges the content's own (a task's and a project's page). `card` (the default) draws it
   */
  surface?: 'card' | 'none';
}

/**
 * A detail page's rail as a card: its `PropertyGroup`s in one card, a hairline between them. The
 * card is `rail-card` outlined in `rail-card-edge`: the card ground in light, the field's fill in
 * the control's ring in dark. Its children are the groups, and only the groups.
 *
 * - A project's Overview: the groups' labels hidden, their lists stacked.
 * - A task's and a project's page: `surface="none"`, the rail flush to the page, a plain column of
 *   its Properties (the heading shown, `plain` values with their names hidden) and, for a synced
 *   item, a second group for where it comes from.
 */
export const PropertyRail = forwardRef<HTMLDivElement, PropertyRailProps>(function PropertyRail(
  { density = 'default', surface = 'card', className, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(styles.rail, className)}
      data-density={density}
      data-surface={surface}
      {...props}
    />
  );
});

export interface PropertyItemProps extends useRender.ComponentProps<'button'> {
  /** the property's name: "Status", "Due date" */
  label: ReactNode;
  /**
   * an unset value, which invites ("Add start date"): in the secondary grey, with no chevron
   */
  empty?: boolean;
  /** a due date's tone (`dueTone`): the value and its glyph in `date-overdue` or `date-today` */
  tone?: 'today' | 'overdue';
}

/**
 * One property: its name, then its value as a button with a row-shaped hover, its glyph or colour
 * inside, and a chevron at its end on hover, on focus and while its picker is open, saying it opens
 * something. Make it a picker's trigger through `render` on the trigger
 * (`<PopoverTrigger render={<PropertyItem label="Due date" />}>Jun 26</PopoverTrigger>`), or pass
 * `render` for another element.
 */
export const PropertyItem = forwardRef<HTMLButtonElement, PropertyItemProps>(function PropertyItem(
  { label, empty = false, tone, render, className, children, ...props },
  ref,
) {
  const value = useRender({
    defaultTagName: 'button',
    render,
    ref,
    props: mergeProps<'button'>(
      {
        type: 'button',
        className: cn(styles.value, empty && styles.empty, className),
        'data-tone': tone,
        children: (
          <>
            {children}
            {!empty && (
              <Icon icon={ChevronDown} size={SIZE['icon-sm']} className={styles.chevron} />
            )}
          </>
        ),
      } as useRender.ElementProps<'button'>,
      props,
    ),
  });
  return (
    <>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.cell}>{value}</dd>
    </>
  );
});

export interface PropertyFieldProps {
  /** the property's name */
  label: ReactNode;
  /** what the value is: a read-only value (its glyph, then its text), or a control of its own (a pill) */
  children: ReactNode;
  /** a due date's tone (`dueTone`): the value and its glyph in `date-overdue` or `date-today` */
  tone?: 'today' | 'overdue';
  /**
   * a control at the row's end for a value that opens what it names (a project, a linked note, a
   * pull request): the button that changes it, as an `IconButton` ("Change project"). Shown while
   * the row is pointed at or holds focus, while `actionActive` (its picker is open), and always
   * where there is no hover.
   */
  action?: ReactNode;
  actionActive?: boolean;
  className?: string;
}

/**
 * A property whose value is not a picker's button: a read-only value (a synced task's status,
 * its provider's), set where a `PropertyItem`'s text sits, or a control of its own, such as a pill
 * that opens a menu (a linked event, the time scheduled). Same name column and row as the items.
 * A value that opens what it names takes its change button as `action`: the value opens, the
 * button at the row's end changes it.
 */
export function PropertyField({
  label,
  children,
  tone,
  action,
  actionActive,
  className,
}: PropertyFieldProps) {
  const namesHidden = useContext(NamesHiddenContext);
  // unnamed, the value says what it is when pointed at
  const title = namesHidden && typeof label === 'string' ? label : undefined;
  return (
    <>
      <dt className={styles.label}>{label}</dt>
      <dd
        className={cn(styles.cell, styles.field, action != null && styles.withAction, className)}
        data-tone={tone}
      >
        {action != null || title ? (
          <span className={styles.fieldValue} title={title}>
            {children}
          </span>
        ) : (
          children
        )}
        {action != null && (
          <span className={styles.fieldAction} data-active={actionActive || undefined}>
            {action}
          </span>
        )}
      </dd>
    </>
  );
}
