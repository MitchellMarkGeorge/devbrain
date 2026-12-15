import {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Toolbar } from '@base-ui/react/toolbar';
import { AnimatePresence, m, useIsPresent } from 'motion/react';
import { cva, type VariantProps } from 'class-variance-authority';
import { More, Close } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { useAriaKeyShortcuts } from '../../lib/platform';
import { renderIcon, type IconSource } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/DropdownMenu';
import { DURATION, EASE } from '@renderer/styles/tokens';
import styles from './SelectionBar.module.css';

export const selectionBarVariants = cva(styles.bar, {
  variants: {
    /** sticks to the bottom of its scrolling list; `false` sits where it is placed */
    floating: { true: styles.floating, false: undefined },
  },
  defaultVariants: { floating: true },
});

export interface SelectionBarProps
  extends
    Omit<
      ComponentProps<'div'>,
      | 'children'
      | 'onAnimationStart'
      | 'onAnimationEnd'
      | 'onAnimationIteration'
      | 'onDrag'
      | 'onDragStart'
      | 'onDragEnd'
    >,
    VariantProps<typeof selectionBarVariants> {
  /**
   * whether it shows (default true): it rises 12px from the foot as this turns true, and fades
   * out as it turns false, showing what it last showed until it has gone. Keep it mounted and drive
   * this, rather than mounting it only while rows are selected, so it can animate out.
   */
  open?: boolean;
  /** how many rows are selected */
  count: number;
  /**
   * the list's own actions, each a `SelectionBarAction` (tasks: Status, Priority, Due, Move;
   * projects: Status, Due, Favorite; notes: Move, Favorite, Trash), alone or as a menu's trigger
   */
  actions?: ReactNode;
  /**
   * clears the selection (the × button, and Esc with focus on the bar); the page puts focus back
   * on its list, as the bar is going
   */
  onClear?: () => void;
  /** the "more" menu's items (`DropdownMenuItem`s); without them the button calls `onMore` */
  more?: ReactNode;
  onMore?: () => void;
  /** false leaves the "more" button out, for a bar whose actions are all shown (Trash's) */
  showMore?: boolean;
}

export interface SelectionBarActionProps extends Omit<ComponentProps<'button'>, 'children'> {
  icon: IconSource;
  label: string;
  /** the key that does the same from the list ("S"), shown quietly after the label */
  keys?: string;
}

/**
 * One of a selection bar's actions: a ghost capsule with its icon, its label and its key. Pass it
 * as a menu's trigger (`<DropdownMenuTrigger render={<SelectionBarAction … />} />`) for an action
 * that opens a picker. It is a button of the bar's toolbar (Base UI's `Toolbar.Button`), so it
 * only works inside a `SelectionBar`.
 */
export const SelectionBarAction = forwardRef<HTMLButtonElement, SelectionBarActionProps>(
  function SelectionBarAction({ icon, label, keys, className, ...props }, ref) {
    const keyShortcuts = useAriaKeyShortcuts();
    // the key is the button's `aria-keyshortcuts`, not part of its name ("Status", not "Status S")
    return (
      <Toolbar.Button
        ref={ref}
        aria-keyshortcuts={keyShortcuts(keys)}
        className={cn(styles.action, className)}
        {...props}
      >
        {renderIcon(icon, 14)}
        {label}
        {keys && (
          <kbd className={styles.keys} aria-hidden>
            {keys}
          </kbd>
        )}
      </Toolbar.Button>
    );
  },
);

// what it rises from and sinks back to: 12px down, faded; the exit a third quicker
const HIDDEN = { opacity: 0, y: 12 };
const ENTER = { duration: DURATION['duration-medium'], ease: EASE['ease-out'] };
const EXIT = { duration: DURATION['duration-fast'], ease: EASE['ease-out'] };

type LeavingProps = Omit<
  SelectionBarProps,
  'open' | 'count' | 'actions' | 'more' | 'onMore' | 'showMore' | 'floating'
> & { children: ReactNode };

/**
 * The bar's capsule: it rises in, and sinks back once React has dropped it. While it leaves it is
 * inert: out of the accessibility tree and giving up focus (the Clear button just clicked has it),
 * which aria-hidden can't do; the page puts focus back on its list.
 *
 * It is Base UI's `Toolbar` (drawn as Motion's `m.div`): one Tab stop, ← → moving between its
 * buttons (wrapping), the one last focused keeping the stop. Esc on it clears the
 * selection, as Esc in the list does.
 */
const Leaving = forwardRef<HTMLDivElement, LeavingProps>(function Leaving(
  { children, onClear, onKeyDown, ...props },
  ref,
) {
  const present = useIsPresent();
  const element = useRef<HTMLDivElement | null>(null);
  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      element.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  useLayoutEffect(() => {
    if (element.current) element.current.inert = !present;
  }, [present]);
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    // keys in a menu it opened (portalled, but within it in React's tree) are the menu's
    if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    if (event.key === 'Escape' && onClear && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      onClear();
    }
  };
  return (
    <Toolbar.Root
      ref={setRef}
      aria-label="Selected tasks"
      onKeyDown={handleKeyDown}
      render={
        <m.div
          initial={HIDDEN}
          animate={{ opacity: 1, y: 0, transition: ENTER }}
          exit={{ ...HIDDEN, transition: EXIT }}
        />
      }
      {...props}
    >
      {children}
    </Toolbar.Root>
  );
});

/**
 * The bar that floats over the bottom of a list while rows are selected: a capsule of glass with
 * the count, then the list's own actions (`SelectionBarAction`s) with their keys, a "more" menu
 * and clear. It rises in as the first row is picked and only its count changes after; it leaves
 * once the selection is cleared and React has dropped it (Motion's `AnimatePresence`).
 */
export const SelectionBar = forwardRef<HTMLDivElement, SelectionBarProps>(function SelectionBar(
  {
    open = true,
    count,
    actions,
    onClear,
    more,
    onMore,
    showMore = true,
    floating,
    className,
    ...props
  },
  ref,
) {
  // the bar's own buttons are its toolbar's too, so ← → reach them
  const moreButton = (
    <Toolbar.Button
      render={<IconButton icon={More} label="More actions" className={styles.iconAction} />}
      onClick={more ? undefined : onMore}
    />
  );
  return (
    <AnimatePresence>
      {open && (
        <Leaving
          ref={ref}
          className={cn(selectionBarVariants({ floating }), className)}
          onClear={onClear}
          {...props}
        >
          <span className={styles.count} aria-live="polite">
            {count} selected
          </span>
          {actions}
          {!showMore ? null : more ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={moreButton} />
              <DropdownMenuContent side="top" align="end" sideOffset={8}>
                {more}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            moreButton
          )}
          <Toolbar.Button
            render={
              <IconButton icon={Close} label="Clear selection" className={styles.iconAction} />
            }
            onClick={onClear}
          />
        </Leaving>
      )}
    </AnimatePresence>
  );
});
