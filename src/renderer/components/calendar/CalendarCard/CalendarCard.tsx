import { forwardRef, useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Close, Delete } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Kbd } from '../../ui/Kbd';
import { PopoverClose } from '../../ui/Popover';
import { renderIcon, type IconSource } from '../../ui/Icon';
import styles from './CalendarCard.module.css';

export interface CalendarCardProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  /** before the title: an event's `ColourBar` (16px), a task's `StatusIcon` (14px) */
  glyph: ReactNode;
  title: ReactNode;
  /**
   * the lines under the title, a paragraph each, one under the other: when, how soon and whether
   * it repeats, for an event ("Today, 10:30 – 11:00 AM", "**In 1h 44m**", "Every Monday"); a
   * task's status, due date and time scheduled. One that is null, false or '' is left out. A
   * `<b>` in a line is drawn in the today colour, or the overdue red with `data-tone="overdue"`
   */
  when?: readonly ReactNode[];
  /** the rows: `CalendarCardRow`s (who, the calendar, its task and note; a task's key, project…) */
  children?: ReactNode;
  /** the foot's actions at its start: Join; Mark done and Schedule */
  actions?: ReactNode;
  /** opens the item's full sheet: "Open ↵" in the foot */
  onOpen?: () => void;
  /** closes the card: the × in the header (Esc and a click elsewhere close it too, as a popover) */
  onClose?: () => void;
  /**
   * drawn in a `Popover` (as the calendar draws it): the × is the popover's `PopoverClose`, which
   * closes it through its `onOpenChange`, rather than calling `onClose`. Base UI traps focus in a
   * popover (`modal="trap-focus"`) only when it holds a Close part.
   */
  inPopover?: boolean;
  /**
   * the destructive trash before ×, named by `deleteLabel`: deletes an event, unschedules a task's
   * time. Left out where there's nothing to remove (a synced event, a task on its due day)
   */
  onDelete?: () => void;
  /** what the trash does, its tooltip and accessible name: "Delete event", "Unschedule" */
  deleteLabel?: string;
  /**
   * the title's `id`, for the popover around the card to be named by it (`aria-labelledby`);
   * one of its own otherwise
   */
  titleId?: string;
}

/**
 * The card an event or a task on the calendar opens beside itself when clicked: a look, without
 * docking anything. Its glyph and title with its trash (when it can be removed) and ×; when, a line to each fact; its rows; then its
 * actions and "Open ↵". The page puts it in a `Popover` anchored to the block, which gives it the
 * overlay's glass and its movement.
 */
export const CalendarCard = forwardRef<HTMLDivElement, CalendarCardProps>(function CalendarCard(
  {
    glyph,
    title,
    when,
    actions,
    onOpen,
    onClose,
    inPopover = false,
    onDelete,
    deleteLabel = 'Delete',
    titleId: titleIdProp,
    className,
    children,
    ...props
  },
  ref,
) {
  const ownTitleId = useId();
  const titleId = titleIdProp ?? ownTitleId;
  const lines = (when ?? []).filter((line) => line != null && line !== false && line !== '');
  return (
    <div
      ref={ref}
      role="group"
      aria-labelledby={titleId}
      className={cn(styles.card, className)}
      {...props}
    >
      <div className={styles.head}>
        <span className={styles.glyph}>{glyph}</span>
        <span id={titleId} className={styles.title}>
          {title}
        </span>
        {onDelete && (
          <IconButton
            variant="destructive-ghost"
            icon={Delete}
            label={deleteLabel}
            size="sm"
            onClick={onDelete}
          />
        )}
        {onClose &&
          (inPopover ? (
            <PopoverClose render={<IconButton icon={Close} label="Close" size="sm" />} />
          ) : (
            <IconButton icon={Close} label="Close" size="sm" onClick={onClose} />
          ))}
      </div>
      {lines.length > 0 && (
        <div className={styles.when}>
          {lines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      )}
      {children != null && <div className={styles.rows}>{children}</div>}
      {(actions != null || onOpen) && (
        <div className={styles.foot}>
          {actions}
          <span className={styles.spacer} />
          {onOpen && (
            // named "Open", with ↵ as its key, not "Open ↵"
            <Button variant="ghost" size="sm" aria-keyshortcuts="Enter" onClick={onOpen}>
              Open
              <Kbd aria-hidden>↵</Kbd>
            </Button>
          )}
        </div>
      )}
    </div>
  );
});

export interface CalendarCardRowProps extends ComponentPropsWithoutRef<'div'> {
  /** a 14px icon in the secondary grey (`Attendees`, `Notes`), or a node (a status, a dot) */
  icon: IconSource;
}

/** One of a card's rows, 28px: its icon, then what it says. */
export const CalendarCardRow = forwardRef<HTMLDivElement, CalendarCardRowProps>(
  function CalendarCardRow({ icon, className, children, ...props }, ref) {
    return (
      <div ref={ref} className={cn(styles.row, className)} {...props}>
        <span className={styles.rowIcon}>{renderIcon(icon, 14)}</span>
        <span className={styles.rowText}>{children}</span>
      </div>
    );
  },
);
