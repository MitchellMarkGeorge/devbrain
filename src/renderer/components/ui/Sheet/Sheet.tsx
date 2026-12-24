import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Drawer } from '@base-ui/react/drawer';
import { AnimatePresence, m, useIsPresent, useReducedMotionConfig } from 'motion/react';
import { DURATION, EASE } from '@renderer/styles/tokens';
import { cva, type VariantProps } from 'class-variance-authority';
import { Expand, Close } from '../icons';
import { cn, mergeClassName } from '../../lib/cn';
import { usePlatform } from '../../lib/platform';
import { tabbables, tabLeaves } from '../../lib/tabbable';
import { IconButton } from '../IconButton';
import { ScrollArea, type ScrollAreaProps } from '../ScrollArea';
import { cssColor, type Swatch } from '../../types';
import styles from './Sheet.module.css';

export const sheetVariants = cva(styles.popup, {
  variants: {
    /**
     * `docked`: a full-height column on the right, beside the page (the default).
     * `overlay`: floats over the page with a backdrop, for compact windows.
     */
    variant: { docked: styles.docked, overlay: styles.overlay },
    /** 380px (`sheet-width`) for task and event details, 480px for an event's note */
    size: { default: undefined, wide: styles.sizeWide },
  },
  defaultVariants: { variant: 'docked', size: 'default' },
});

type SheetVariant = NonNullable<VariantProps<typeof sheetVariants>['variant']>;

const SheetVariantContext = createContext<SheetVariant>('docked');

export interface SheetProps extends Drawer.Root.Props {
  variant?: SheetVariant;
}

/**
 * The details panel for a task or an event. Docked, it doesn't trap focus or close on outside
 * clicks (the page beside it stays usable), and Tab past its last control wraps to its header;
 * as an `overlay` it is modal. It doesn't close on a
 * swipe, so a drag in it selects text: ×, Esc or the page's Back close it.
 * ```tsx
 * <Sheet open={open} onOpenChange={setOpen}>
 *   <SheetContent>
 *     <SheetHeader onOpenAsPage={openPage}>Task details</SheetHeader>
 *     <SheetBody>…</SheetBody>
 *   </SheetContent>
 * </Sheet>
 * ```
 */
export function Sheet({ variant = 'docked', ...props }: SheetProps) {
  const docked = variant === 'docked';
  return (
    <SheetVariantContext.Provider value={variant}>
      <Drawer.Root
        swipeDirection="right"
        modal={!docked}
        disablePointerDismissal={docked}
        {...props}
      />
    </SheetVariantContext.Provider>
  );
}

export const SheetTrigger = Drawer.Trigger;
export const SheetClose = Drawer.Close;

export interface SheetContentProps extends Drawer.Popup.Props {
  size?: VariantProps<typeof sheetVariants>['size'];
  /**
   * Portal into this element (a layout column that is `position: relative`) instead of the
   * window, so the page beside a docked sheet narrows rather than sitting under it.
   */
  container?: HTMLElement | RefObject<HTMLElement | null> | null;
}

export function SheetContent({
  size,
  container,
  className,
  children,
  onKeyDown,
  ...props
}: SheetContentProps) {
  const variant = useContext(SheetVariantContext);
  const platform = usePlatform();
  // Docked, the sheet is non-modal and opened from the URL, with no trigger to go back to: Tab
  // past its last control would land back in its middle. It wraps to its first (the header's)
  // instead; Shift+Tab still leaves for the page, and Esc closes it.
  const wrapTab: SheetContentProps['onKeyDown'] = (event) => {
    onKeyDown?.(event);
    if (variant !== 'docked' || event.defaultPrevented || event.key !== 'Tab') return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const popup = event.currentTarget;
    if (!tabLeaves(popup, event.target as Element, false)) return;
    const first = tabbables(popup)[0];
    if (!first) return;
    event.preventDefault();
    first.focus();
  };
  return (
    <Drawer.Portal container={container}>
      {variant === 'overlay' && <Drawer.Backdrop className={styles.backdrop} />}
      <Drawer.Viewport
        className={styles.viewport}
        data-contained={container ? '' : undefined}
        data-platform={platform}
      >
        <Drawer.Popup
          // a docked sheet's column opens while its sheet is open (WorkspaceShell)
          data-sheet=""
          // no swipe to dismiss: a drag across the sheet selects its text (× and Esc close it)
          data-base-ui-swipe-ignore=""
          className={mergeClassName(sheetVariants({ variant, size }), className)}
          onKeyDown={wrapTab}
          {...props}
        >
          {children}
        </Drawer.Popup>
      </Drawer.Viewport>
    </Drawer.Portal>
  );
}

export interface SheetHeaderProps extends Omit<ComponentProps<'div'>, 'title'> {
  /**
   * the item's own actions, between the name and "open as page": its "…" menu (a
   * `DropdownMenu` on a muted `IconButton`), or a trashed item's Delete forever and Restore
   */
  actions?: ReactNode;
  /** shows the "open as page" button */
  onOpenAsPage?: () => void;
}

/**
 * The 44px bar at the top (`sheet-header-height`): the panel's name ("Task", "Event"), then the
 * item's `actions`, "open as page" and close, 28px icon buttons. It stays put while the body
 * scrolls.
 */
export function SheetHeader({
  actions,
  onOpenAsPage,
  className,
  children,
  ...props
}: SheetHeaderProps) {
  return (
    <div className={cn(styles.header, className)} {...props}>
      <SheetTitle>{children}</SheetTitle>
      {actions}
      {onOpenAsPage && (
        <IconButton tone="muted" icon={Expand} label="Open as page" onClick={onOpenAsPage} />
      )}
      <Drawer.Close render={<IconButton tone="muted" icon={Close} label="Close" />} />
    </div>
  );
}

export function SheetTitle({ className, ...props }: Drawer.Title.Props) {
  return <Drawer.Title className={mergeClassName(styles.title, className)} {...props} />;
}

export const SheetDescription = Drawer.Description;

/**
 * The panel's content under the header: 16px in from the sides, its groups 20px apart. It scrolls
 * on its own under the header, with the thin `ScrollArea` scrollbar.
 */
export interface SheetBodyProps extends Omit<ScrollAreaProps, 'className' | 'contentClassName'> {
  /** joins the content's class (its padding and gaps) */
  className?: string;
}

export function SheetBody({ className, children, ...props }: SheetBodyProps) {
  return (
    <ScrollArea
      className={styles.bodyArea}
      contentClassName={cn(styles.body, className)}
      {...props}
    >
      {children}
    </ScrollArea>
  );
}

export interface SheetFooterProps {
  /**
   * whether it shows: it opens up from the sheet's foot as this turns true, and closes as it turns
   * false. Keep it mounted and drive this, so it can animate out.
   */
  open: boolean;
  /** what is unsaved, at the bar's start: "Event changed". Read out */
  status?: ReactNode;
  className?: string;
  children?: ReactNode;
  'data-testid'?: string;
}

const FOOTER_CLOSED = { height: 0, opacity: 0 };
const FOOTER_ENTER = { duration: DURATION['duration-medium'], ease: EASE['ease-surface'] };
const FOOTER_EXIT = { duration: DURATION['duration-fast'], ease: EASE['ease-out'] };

/**
 * The bar at the sheet's foot, after its body, for unsaved changes only: what is unsaved at its
 * start, then Discard and Save (small buttons, `Save` the primary). It stays put while the body
 * scrolls, and is there only while something is unsaved: it rises from the foot as the body gives
 * it room, and goes back once React has dropped it (Motion's `AnimatePresence`).
 */
export function SheetFooter({ open, ...props }: SheetFooterProps) {
  return <AnimatePresence initial={false}>{open && <FooterBar {...props} />}</AnimatePresence>;
}

// while it leaves it is inert, showing what it last showed
function FooterBar({ status, className, children, ...props }: Omit<SheetFooterProps, 'open'>) {
  const present = useIsPresent();
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (element.current) element.current.inert = !present;
  }, [present]);
  // Motion drops only transforms under reduced motion, and this is a height
  const reduced = useReducedMotionConfig() ?? false;
  const at = (transition: typeof FOOTER_ENTER | typeof FOOTER_EXIT) =>
    reduced ? { duration: 0 } : transition;
  return (
    <m.div
      ref={element}
      // the toasts move up from it (Toast.module.css), and back as it leaves
      data-sheet-footer={present ? '' : undefined}
      className={styles.footerRoom}
      initial={FOOTER_CLOSED}
      animate={{ height: 'auto', opacity: 1, transition: at(FOOTER_ENTER) }}
      exit={{ ...FOOTER_CLOSED, transition: at(FOOTER_EXIT) }}
      {...props}
    >
      <div className={cn(styles.footer, className)}>
        <span role="status" className={styles.footerStatus}>
          {status}
        </span>
        {children}
      </div>
    </m.div>
  );
}

export interface SheetItemTitleProps extends ComponentProps<'h2'> {
  /** an event's calendar colour, drawn as a 3px bar before the title */
  barColor?: Swatch | string;
}

/**
 * The task's or event's name, first in the body and the largest text in the sheet: 20px semibold
 * in `foreground-strong`.
 */
export function SheetItemTitle({
  barColor,
  className,
  style,
  children,
  ...props
}: SheetItemTitleProps) {
  const vars = barColor ? ({ '--sheet-bar-color': cssColor(barColor) } as CSSProperties) : {};
  return (
    <h2 className={cn(styles.itemTitle, className)} style={{ ...vars, ...style }} {...props}>
      {barColor && <span className={styles.itemBar} aria-hidden />}
      {children}
    </h2>
  );
}

export type SheetItemTitleInputProps = Omit<ComponentProps<'textarea'>, 'rows'>;

/**
 * The title edited in place, inside a `SheetItemTitle`: a field that reads as the title (no box,
 * no ring: the caret alone shows it's being edited) and wraps a long title onto more lines, as the
 * page's title does, rather than cutting it at the sheet's width. It grows with its text
 * (`field-sizing: content`). One line of text: Enter doesn't break the line (the `onKeyDown` given
 * still runs, to save), and a pasted line break becomes a space.
 */
export function SheetItemTitleInput({
  className,
  onKeyDown,
  onChange,
  ...props
}: SheetItemTitleInputProps) {
  return (
    <textarea
      rows={1}
      className={cn(styles.itemTitleInput, className)}
      onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter') event.preventDefault();
        onKeyDown?.(event);
      }}
      onChange={(event) => {
        const field = event.currentTarget;
        if (/[\r\n]/.test(field.value)) field.value = field.value.replace(/[\r\n]+/g, ' ');
        onChange?.(event);
      }}
      {...props}
    />
  );
}

/**
 * The item's name with the one quiet line that belongs to it (a synced item's `SourcePill`, a note's "Edited
 * 3h ago"), 8px apart, so the two read as one group.
 */
export function SheetItemHead({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn(styles.itemHead, className)} {...props} />;
}

/**
 * Something beside the item, set apart from its properties as a soft `muted` card under the head:
 * the event a note is for.
 */
export function SheetCard({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn(styles.card, className)} {...props} />;
}

/** The `border` hairline between the properties and the description. */
export function SheetDivider({ className, ...props }: ComponentProps<'hr'>) {
  return <hr className={cn(styles.divider, className)} {...props} />;
}
