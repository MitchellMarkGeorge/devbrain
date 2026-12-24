import {
  forwardRef,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { Collapsible } from '@base-ui/react/collapsible';
import { AnimatePresence, m, useIsPresent } from 'motion/react';
import { DURATION, EASE } from '@renderer/styles/tokens';
import { Add, ChevronRight, Close, Meeting } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { cn } from '../../lib/cn';
import { ColourBar } from '../../ui/ColourBar';
import { useWorkspaceShell } from '../WorkspaceShell/context';
import { Icon, renderIcon, type IconSource } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Kbd } from '../../ui/Kbd';
import { ScrollArea } from '../../ui/ScrollArea';
import { Tooltip } from '../../ui/Tooltip';
import { cssColor, type Swatch } from '../../types';
import styles from './Sidebar.module.css';

export interface SidebarProps extends ComponentPropsWithoutRef<'nav'> {
  /**
   * A row pinned at the top, staying put while the rest scrolls: a `SidebarHeader` with the
   * workspace, or the settings' Back to app.
   */
  header?: ReactNode;
}

/**
 * The app's sidebar: `sidebar-width` on the canvas, its items capsules. Compose it from a
 * `SidebarHeader` (its `header`), `SidebarContent` (scrolling `SidebarGroup`s of `SidebarItem`s) and
 * `SidebarFooter`. Inside a `WorkspaceShell` the shell docks it, or hides it and opens it as a drawer.
 */
export const Sidebar = forwardRef<HTMLElement, SidebarProps>(function Sidebar(
  { header, className, children, 'aria-label': ariaLabel = 'Main', ...props },
  ref,
) {
  const shell = useWorkspaceShell();
  return (
    <nav
      ref={ref}
      aria-label={ariaLabel}
      data-drawer={shell.inDrawer ? '' : undefined}
      className={cn(styles.sidebar, className)}
      {...props}
    >
      {/* the header stays put above the scrolling rest, in the column's flow (not sticky) */}
      {header && <div className={styles.top}>{header}</div>}
      {/* everything else scrolls in it, with the thin scrollbar */}
      <ScrollArea className={styles.area} contentClassName={styles.scroller}>
        <div className={styles.body}>{children}</div>
      </ScrollArea>
    </nav>
  );
});

/**
 * The top row, passed as the sidebar's `header`: the workspace (a `WorkspaceButton`), taking the
 * row's width, then any `SidebarHeaderActions` at its end (the app has none: New is in the title bar).
 */
export const SidebarHeader = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function SidebarHeader({ className, ...props }, ref) {
    return <div ref={ref} className={cn(styles.header, className)} {...props} />;
  },
);

/** The header's actions at its end (28px `SidebarAction`s). */
export const SidebarHeaderActions = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function SidebarHeaderActions({ className, ...props }, ref) {
    return <div ref={ref} className={cn(styles.headerActions, className)} {...props} />;
  },
);

export interface SidebarActionProps extends Omit<useRender.ComponentProps<'button'>, 'children'> {
  icon: IconSource;
  /** what it does: its name and tooltip ("Search", "New task", "Settings") */
  label: string;
  /** its shortcut in the tooltip: "⌘K" */
  shortcut?: string;
  /** the current page (a footer action that is a link): filled, as a current item is */
  active?: boolean;
  /** where the tooltip opens: below in the header (default), above in the footer */
  tooltipSide?: 'top' | 'bottom';
}

/**
 * An icon-only action, a capsule named in a tooltip: in the header a 28px button beside the
 * workspace; in the footer (`SidebarFooterActions`: Trash, Settings, Help) 24px, after the sync
 * line. A `button` by default; pass `render={<a href="…" />}` for a page. Picking one in the
 * drawer closes it.
 */
export const SidebarAction = forwardRef<HTMLButtonElement, SidebarActionProps>(
  function SidebarAction(
    { icon, label, shortcut, active, tooltipSide = 'bottom', render, onClick, className, ...props },
    ref,
  ) {
    const shell = useWorkspaceShell();
    const element = useRender({
      ref,
      defaultTagName: 'button',
      render,
      props: mergeProps<'button'>(
        {
          className: cn(styles.action, className),
          type: render ? undefined : 'button',
          'aria-label': label,
          'aria-current': active ? 'page' : undefined,
          onClick: (event: MouseEvent<HTMLButtonElement>) => {
            onClick?.(event);
            if (shell.inDrawer && !event.defaultPrevented) shell.closeDrawer();
          },
          children: renderIcon(icon, 16),
          ...({ 'data-active': active ? '' : undefined } as object),
        },
        props,
      ),
    });
    return (
      <Tooltip content={<TooltipLabel label={label} shortcut={shortcut} />} side={tooltipSide}>
        {element}
      </Tooltip>
    );
  },
);

function TooltipLabel({ label, shortcut }: { label: string; shortcut?: string }) {
  if (!shortcut) return <>{label}</>;
  return (
    <span className={styles.tooltipLabel}>
      {label}
      <Kbd>{shortcut}</Kbd>
    </span>
  );
}

/**
 * The middle: the main navigation, Recents and Favorites. It scrolls with the footer, under the
 * pinned header, when the window is too short.
 */
export const SidebarContent = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function SidebarContent({ className, children, ...props }, ref) {
    return (
      <div ref={ref} className={cn(styles.content, className)} {...props}>
        <div className={styles.contentInner}>{children}</div>
      </div>
    );
  },
);

export interface SidebarGroupProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  /** the group label: "Favorites", "Recents"; a group without one is the main navigation */
  label?: string;
  /**
   * A "+" at the label's end, shown while the group is pointed at or focused: what it adds (its
   * name and tooltip, "Add to Favorites") and what it does. A labelled group only
   */
  add?: { label: string; onClick: () => void };
  /** clicking the label folds the group away (default `true`; a group without a label never folds) */
  collapsible?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

/**
 * A group of items, parted from the next by 20px of space. A labelled group (Favorites, Recents)
 * has a 26px label and folds away from it, its chevron (and its `add`) showing while the group is
 * pointed at; pass `collapsible={false}` to keep one open.
 */
export const SidebarGroup = forwardRef<HTMLDivElement, SidebarGroupProps>(function SidebarGroup(
  {
    label,
    add,
    collapsible = true,
    defaultOpen = true,
    open,
    onOpenChange,
    className,
    children,
    ...props
  },
  ref,
) {
  const menu = <SidebarMenu data-main={label ? undefined : ''}>{children}</SidebarMenu>;
  const addButton = add && (
    <Tooltip content={add.label} side="right">
      <button
        type="button"
        className={styles.groupAdd}
        aria-label={add.label}
        onClick={add.onClick}
      >
        <Icon icon={Add} size={14} />
      </button>
    </Tooltip>
  );

  if (collapsible && label) {
    return (
      <Collapsible.Root
        ref={ref}
        defaultOpen={defaultOpen}
        open={open}
        onOpenChange={onOpenChange}
        className={cn(styles.group, className)}
        {...props}
      >
        <div className={styles.groupHead}>
          <Collapsible.Trigger className={styles.groupLabel}>
            {label}
            <Icon icon={ChevronRight} size={12} className={styles.groupChevron} />
          </Collapsible.Trigger>
          {addButton}
        </div>
        <Collapsible.Panel className={styles.panel}>{menu}</Collapsible.Panel>
      </Collapsible.Root>
    );
  }
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cn(styles.group, className)}
      {...props}
    >
      {label && (
        <div className={styles.groupHead}>
          <SidebarGroupLabel aria-hidden>{label}</SidebarGroupLabel>
          {addButton}
        </div>
      )}
      {menu}
    </div>
  );
});

/** A group's 12px label, for groups composed by hand. */
export const SidebarGroupLabel = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function SidebarGroupLabel({ className, ...props }, ref) {
    return <div ref={ref} className={cn(styles.groupLabel, className)} {...props} />;
  },
);

/**
 * A line of 12px `muted-foreground` text in a group, in line with its label: what the
 * group would hold while it holds nothing ("What you open shows here.").
 */
export const SidebarHint = forwardRef<HTMLParagraphElement, ComponentPropsWithoutRef<'p'>>(
  function SidebarHint({ className, ...props }, ref) {
    return <p ref={ref} className={cn(styles.hint, className)} {...props} />;
  },
);

/** The list of items in a group. */
export const SidebarMenu = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function SidebarMenu({ className, ...props }, ref) {
    return <div ref={ref} className={cn(styles.menu, className)} {...props} />;
  },
);

export interface SidebarItemProps extends Omit<useRender.ComponentProps<'button'>, 'children'> {
  /** the page or item's name */
  children: string;
  /** an icon from `ui/icons` or a node, 16px */
  icon?: IconSource;
  /** the icon's colour: a project's folder in its swatch colour */
  iconColor?: Swatch | string;
  /** an event's calendar colour, drawn as a bar instead of an icon */
  bar?: Swatch | string;
  /** the current page: a chip (`nav-current`, edged by `shadow-nav-current`) */
  active?: boolean;
  /**
   * A quiet figure at the item's end (12px, tabular, never a badge): how many tasks are in focus,
   * the next meeting's time. Zero, `null` or an empty string draws nothing; a number past 99 reads
   * "99+"
   */
  meta?: ReactNode;
  /**
   * What the figure says, for a screen reader ("3 tasks in focus"): given, it is the item's
   * description and the figure is hidden from it, so the item stays named by its label alone
   * ("Focus")
   */
  metaLabel?: string;
}

/** A figure that says nothing (zero, empty) isn't drawn. */
function hasMeta(meta: ReactNode): boolean {
  return meta != null && meta !== false && meta !== '' && meta !== 0;
}

/**
 * A 30px sidebar item, a capsule: icon (or an event's bar), label, and a figure at its end
 * (`meta`). A `button` by default; pass `render={<a href="…" />}` for navigation. Picking one in
 * the drawer closes it.
 */
export const SidebarItem = forwardRef<HTMLButtonElement, SidebarItemProps>(function SidebarItem(
  { children, icon, iconColor, bar, active, meta, metaLabel, render, onClick, ...props },
  ref,
) {
  const shell = useWorkspaceShell();
  const figure = hasMeta(meta);
  const glyph = bar ? (
    <span className={styles.itemBar}>
      <ColourBar color={bar} height={16} />
    </span>
  ) : (
    icon && (
      <span
        className={styles.itemIcon}
        data-coloured={iconColor ? '' : undefined}
        style={{ '--item-icon-color': cssColor(iconColor) } as CSSProperties}
      >
        {renderIcon(icon, 16)}
      </span>
    )
  );

  const element = useRender({
    ref,
    defaultTagName: 'button',
    render,
    props: mergeProps<'button'>(
      {
        className: styles.item,
        type: render ? undefined : 'button',
        'aria-current': active ? 'page' : undefined,
        'aria-description': figure ? metaLabel : undefined,
        onClick: (event: MouseEvent<HTMLButtonElement>) => {
          onClick?.(event);
          if (shell.inDrawer && !event.defaultPrevented) shell.closeDrawer();
        },
        children: (
          <>
            {glyph}
            <span className={styles.itemLabel}>{children}</span>
            {figure && (
              <span className={styles.itemMeta} aria-hidden={metaLabel ? true : undefined}>
                {typeof meta === 'number' && meta > 99 ? '99+' : meta}
              </span>
            )}
          </>
        ),
        ...({ 'data-active': active ? '' : undefined } as object),
      },
      props,
    ),
  });

  return element;
});

export interface SidebarFooterProps extends ComponentPropsWithoutRef<'div'> {
  /** the one card the slot above the footer's row ever holds: a `SidebarUpNext`, or else a `SidebarUpdate` */
  card?: ReactNode;
}

/**
 * The bottom of the sidebar: a card while there is one (`card`: the meeting about to start, or an update ready to install), then
 * one row: `SidebarFooterActions` at its start, then the sync line (`SyncStatus`, only while a sync
 * needs attention) taking the room they leave. The actions never move as the line comes and goes.
 */
export const SidebarFooter = forwardRef<HTMLDivElement, SidebarFooterProps>(function SidebarFooter(
  { card, className, children, ...props },
  ref,
) {
  return (
    <div ref={ref} className={cn(styles.footer, className)} {...props}>
      {/* the card rises in and sinks away (SidebarCard): pass it, keyed by what it shows, or nothing */}
      <AnimatePresence>{card}</AnimatePresence>
      <div className={styles.footerRow}>{children}</div>
    </div>
  );
});

/** A div's props, less the handlers Motion's own take the names of. */
type MotionDivProps = Omit<
  ComponentPropsWithoutRef<'div'>,
  'title' | 'color' | 'onDrag' | 'onDragStart' | 'onDragEnd' | 'onAnimationStart'
>;

// what the card rises from and sinks back to: 6px down, faded; the exit a third quicker
const CARD_HIDDEN = { opacity: 0, y: 6 };
const CARD_ENTER = { duration: DURATION['duration-medium'], ease: EASE['ease-surface'] };
const CARD_EXIT = { duration: DURATION['duration-fast'], ease: EASE['ease-out'] };

/**
 * The surface and motion of the one card above the footer (`SidebarUpNext`, `SidebarUpdate`): a
 * raised card that rises in as it appears, and sinks away a third quicker as it goes.
 */
const SidebarCard = forwardRef<HTMLDivElement, MotionDivProps>(function SidebarCard(
  { className, ...props },
  ref,
) {
  // while it sinks away it is inert: out of the accessibility tree and giving up focus, so its
  // button can't be pressed once what it was for has gone
  const present = useIsPresent();
  const element = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (element.current) element.current.inert = !present;
  }, [present]);
  return (
    <m.div
      ref={(node: HTMLDivElement | null) => {
        element.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      className={cn(styles.card, className)}
      initial={CARD_HIDDEN}
      animate={{ opacity: 1, y: 0, transition: CARD_ENTER }}
      exit={{ ...CARD_HIDDEN, transition: CARD_EXIT }}
      {...props}
    />
  );
});

/** A card's title over its second line: pressing them opens what the card is about. */
function SidebarCardText({
  title,
  onOpen,
  children,
}: {
  title: string;
  onOpen?: () => void;
  children: ReactNode;
}) {
  const shell = useWorkspaceShell();
  return (
    <button
      type="button"
      className={styles.cardText}
      onClick={() => {
        onOpen?.();
        if (shell.inDrawer) shell.closeDrawer();
      }}
    >
      <span className={styles.cardTitle}>{title}</span>
      {children}
    </button>
  );
}

export interface SidebarUpNextProps extends MotionDivProps {
  /** the meeting's title */
  title: string;
  /** when, as the user reads it: "in 8 min · 9:30" */
  when: string;
  /** its calendar's colour, as a bar at the card's start */
  color: Swatch | string;
  /** pressing the card (its title and time): open the event */
  onOpen?: () => void;
  /** Join: open the meeting's link */
  onJoin?: () => void;
}

/**
 * The meeting about to start, the card above the footer (`SidebarFooter`'s `card`): a raised
 * card drawn as the page's cards are (the control surface's hover fill, its edge and drop), with
 * the event's colour bar, its title, when ("in 8m · 9:30 AM", amber: the card only shows within
 * the hour, when a meeting's countdown is) and Join (a default sm `Button`, as
 * Home's meeting rows have). It rises in as it appears, and sinks away a third quicker as it goes
 * (Motion, as React drops it: keep it in an `AnimatePresence`, as `SidebarFooter`'s `card` is).
 */
export const SidebarUpNext = forwardRef<HTMLDivElement, SidebarUpNextProps>(function SidebarUpNext(
  { title, when, color, onOpen, onJoin, ...props },
  ref,
) {
  return (
    <SidebarCard ref={ref} {...props}>
      <span className={styles.upNextBar} style={{ background: cssColor(color) }} />
      <SidebarCardText title={title} onOpen={onOpen}>
        <span className={styles.upNextWhen}>{when}</span>
      </SidebarCardText>
      <Button size="sm" icon={Meeting} onClick={onJoin}>
        Join
      </Button>
    </SidebarCard>
  );
});

export interface SidebarUpdateProps extends MotionDivProps {
  /** the version waiting to be installed: "1.3.0" */
  version: string;
  /** DevBrain is closing to install it: Restart can't be pressed again, and the × goes */
  restarting?: boolean;
  /** pressing the card (its title and version): open the update in Settings */
  onOpen?: () => void;
  /** Restart: quit, install and open again */
  onRestart?: () => void;
  /** ×: put the card away for this version; it still installs when DevBrain quits */
  onDismiss?: () => void;
}

/**
 * A new version downloaded and waiting for a restart, in the meeting card's place above the footer
 * (`SidebarFooter`'s `card`, where a meeting about to start goes first): "Update ready" over its
 * version, Restart and a ×. It shows only once nothing is left to wait for, never while checking or
 * downloading, and rises and sinks as the meeting card does.
 */
export const SidebarUpdate = forwardRef<HTMLDivElement, SidebarUpdateProps>(function SidebarUpdate(
  { version, restarting, onOpen, onRestart, onDismiss, ...props },
  ref,
) {
  return (
    <SidebarCard ref={ref} {...props}>
      <SidebarCardText title={restarting ? 'Restarting…' : 'Update ready'} onOpen={onOpen}>
        <span className={styles.updateVersion}>Version {version}</span>
      </SidebarCardText>
      <div className={styles.updateActions}>
        <Button size="sm" disabled={restarting} onClick={onRestart}>
          Restart
        </Button>
        {!restarting && (
          <IconButton
            size="sm"
            tone="muted"
            icon={Close}
            label="Dismiss"
            tooltipSide="top"
            onClick={onDismiss}
          />
        )}
      </div>
    </SidebarCard>
  );
});

/** The footer's icon actions (Trash, Settings, Help: `SidebarAction`s), at the row's start. */
export const SidebarFooterActions = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function SidebarFooterActions({ className, ...props }, ref) {
    return <div ref={ref} className={cn(styles.footerActions, className)} {...props} />;
  },
);
