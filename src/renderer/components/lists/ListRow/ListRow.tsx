import { forwardRef, useId, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { isFromNestedControl } from '../../lib/nested-control';
import { useLeaving } from '../../lib/use-leaving';
import { Checkbox } from '../../ui/Checkbox';
import { useShiftClick } from '../../lib/selection';
import styles from './ListRow.module.css';

export interface ListRowProps extends Omit<ComponentProps<'div'>, 'title' | 'onSelect'> {
  /** the 14px glyph in the 24px slot where a task row's status icon sits */
  icon?: ReactNode;
  /** the name, in `foreground-strong` */
  title: ReactNode;
  /** pills right after the title (a synced task's key) */
  titlePills?: ReactNode;
  /** a one-line excerpt after the title, in `muted-foreground`, cut with "…" */
  excerpt?: ReactNode;
  /** pills and other parts on the right, before `meta` */
  children?: ReactNode;
  /** the quiet text that ends the row ("2h ago", "Due Jul 1"), right-aligned */
  meta?: ReactNode;
  /** buttons after the meta text that show while the row is pointed at or focused (Restore, Delete) */
  actions?: ReactNode;
  /** the width the meta text is aligned in, so columns line up from row to row (default 60px, as a task row's date) */
  metaWidth?: number;
  /** the row is selected */
  selected?: boolean;
  /** something in the list is selected: the checkbox shows on every row */
  selecting?: boolean;
  /** joins a selected row to the selected row above or below into one block */
  joinPrev?: boolean;
  joinNext?: boolean;
  /** a static hover or focus, for pictures of the row */
  state?: 'hover' | 'focus';
  /**
   * the row is leaving its list (moved to trash, restored, filtered out by an edit): its height
   * closes up as it fades, then `onLeft` is called for the list to drop it
   */
  leaving?: boolean;
  onLeft?: () => void;
  /** the row was just added: it opens to its height as it fades in */
  entering?: boolean;
  /** dims the title and icon (a deleted item in Trash) */
  muted?: boolean;
  /**
   * no selection strip: the icon 8px in, as `TaskRow`'s `compact`, for a short list that doesn't
   * select (a project Overview's notes). Leave out `onSelect` with it.
   */
  compact?: boolean;
  /**
   * toggles selection (the checkbox, or `x` on the focused row); `range` when Shift was held on the
   * checkbox. Without it there is no checkbox
   */
  onSelect?: (range: boolean) => void;
  /** opens the item (a click on the row, or Enter) */
  onOpen?: () => void;
}

/**
 * The strokeless 36px row every list shares with `TaskRow`: a selection checkbox in the 32px strip
 * on the left (on hover, focus and while selecting), a glyph, the title and an optional excerpt,
 * then pills and a quiet meta text on the right. `NoteRow`, `ProjectRow` and Trash's rows are
 * built on it.
 */
export const ListRow = forwardRef<HTMLDivElement, ListRowProps>(function ListRow(
  {
    icon,
    title,
    titlePills,
    excerpt,
    children,
    meta,
    metaWidth = 60,
    actions,
    selected,
    selecting,
    joinPrev,
    joinNext,
    state,
    muted,
    compact = false,
    leaving,
    onLeft,
    entering,
    onSelect,
    onOpen,
    className,
    onClick,
    onKeyDown,
    onTransitionEnd,
    ...props
  },
  ref,
) {
  const shiftClick = useShiftClick();
  const handleLeft = useLeaving(leaving, onLeft);
  const titleId = useId();
  const metaId = useId();
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.target !== event.currentTarget) return;
    if (event.key.toLowerCase() === 'x' && onSelect) {
      event.preventDefault();
      onSelect(false);
    } else if (event.key === 'Enter' && onOpen) {
      event.preventDefault();
      onOpen();
    }
  }

  return (
    <div
      ref={ref}
      role="row"
      tabIndex={0}
      // named by its title, not everything it holds (its excerpt, its pills); the meta text
      // ("2h ago") describes it
      aria-labelledby={titleId}
      aria-describedby={meta != null ? metaId : undefined}
      aria-selected={onSelect ? !!selected : undefined}
      data-selected={selected ? '' : undefined}
      data-selecting={selecting ? '' : undefined}
      data-join-prev={joinPrev ? '' : undefined}
      data-join-next={joinNext ? '' : undefined}
      data-state={state}
      data-muted={muted ? '' : undefined}
      data-leaving={leaving ? '' : undefined}
      data-entering={entering ? '' : undefined}
      // out of reach while it leaves: not focusable, not clickable, not read. `inert`, not
      // `aria-hidden`, which may not hide the element focus is in (React 18 passes it as it is)
      {...(leaving ? { inert: '' } : null)}
      onTransitionEnd={(event) => {
        onTransitionEnd?.(event);
        handleLeft(event);
      }}
      className={cn(styles.row, compact && styles.compact, className)}
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented && onOpen && !isFromNestedControl(event)) onOpen();
      }}
      {...props}
    >
      {/* one cell holding the whole row, as a grid's row needs a cell; it fills the row and is the
          grid that lays out its parts */}
      <div role="gridcell" className={styles.cell}>
        {onSelect && (
          <Checkbox
            className={styles.check}
            checked={!!selected}
            onPointerDown={shiftClick.onPointerDown}
            onCheckedChange={(_, details) => onSelect(shiftClick.range(details.event))}
            tabIndex={-1}
            aria-label={typeof title === 'string' ? `Select ${title}` : 'Select'}
          />
        )}
        {icon != null && <span className={styles.icon}>{icon}</span>}
        <div className={styles.main}>
          <span id={titleId} className={styles.title}>
            {title}
          </span>
          {titlePills}
          {excerpt != null && <span className={styles.excerpt}>{excerpt}</span>}
        </div>
        {(children != null || meta != null || actions != null) && (
          <div className={styles.side}>
            {children}
            {meta != null && (
              <span id={metaId} className={styles.meta} style={{ minWidth: metaWidth }}>
                {meta}
              </span>
            )}
            {actions != null && <span className={styles.actions}>{actions}</span>}
          </div>
        )}
      </div>
    </div>
  );
});
