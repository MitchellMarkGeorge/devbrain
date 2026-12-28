import { forwardRef, useEffect, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { More, Favorite } from '../../ui/icons';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/DropdownMenu';
import { IconButton } from '../../ui/IconButton';
import { ScrollArea } from '../../ui/ScrollArea';
import { useWorkspaceShell } from '../WorkspaceShell/context';
import styles from './Page.module.css';

export interface PageProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  /**
   * Where you are, in a few words: "Tasks", a task's or note's title. Inside a `WorkspaceShell` it
   * shows in the title bar's search field (which opens search) and, after the workspace's name,
   * names the window ("Acme › Tasks"); elsewhere it isn't drawn. A page still loading leaves it out, and the field reads "Search or jump to…"
   */
  title?: string;
  /**
   * The page's actions, 8px apart: a detail page's `PageFavoriteButton` and `PageMenuButton`.
   * Inside a `WorkspaceShell` they go at the title bar's end (so they stay put while the page
   * scrolls, and take no room in the page); elsewhere the page draws them in a 48px bar at its top.
   * Toolbars (status, filters, Display) go in a `PageToolbar` in the page instead.
   */
  actions?: ReactNode;
}

/**
 * A page in a `WorkspaceShell`: its title, in the title bar's search field; its actions, at the
 * title bar's end; and everything else (a `PageToolbar` and a `PageContent`, or a layout of the
 * page's own) in a flex column as tall as the page, which never scrolls itself. Every page renders
 * one. The actions are still the page's own JSX, so they can use the page's state; the shell only
 * gives them a place. What scrolls is the page's to say: a list or grid page's content fills the
 * height and scrolls itself, and a Home or document page's `PageContent` is the page's scroller.
 */
export const Page = forwardRef<HTMLDivElement, PageProps>(function Page(
  { title, actions, className, children, ...props },
  ref,
) {
  const { titleBarContainer, locationContainer, workspaceName } = useWorkspaceShell();
  // in a shell, the page is the panel under the title bar, actions or not
  const inShell = titleBarContainer !== null;
  // the window's title (Electron's, for the Window menu and Mission Control) follows the page's,
  // after the workspace's name, which the title bar leaves to the sidebar: "Acme › Tasks"
  const windowTitle = title && workspaceName ? `${workspaceName} › ${title}` : title;
  useEffect(() => {
    if (inShell && windowTitle) document.title = windowTitle;
  }, [inShell, windowTitle]);
  const bar = actions && <div className={styles.actions}>{actions}</div>;
  return (
    <div
      ref={ref}
      data-slot="page"
      data-in-shell={inShell ? '' : undefined}
      className={cn(styles.page, className)}
      {...props}
    >
      {inShell && bar ? createPortal(bar, titleBarContainer) : bar}
      {title && locationContainer && createPortal(<span>{title}</span>, locationContainer)}
      {children}
    </div>
  );
});

export interface PageFavoriteButtonProps {
  favorite: boolean;
  onFavoriteChange?: (favorite: boolean) => void;
}

/** The detail page's star: adds the page to the sidebar's Favorites. */
export function PageFavoriteButton({ favorite, onFavoriteChange }: PageFavoriteButtonProps) {
  return (
    <IconButton
      tone="muted"
      icon={Favorite}
      label={favorite ? 'Unfavorite' : 'Favorite'}
      aria-pressed={favorite}
      data-favorite={favorite ? '' : undefined}
      className={styles.favorite}
      onClick={() => onFavoriteChange?.(!favorite)}
    />
  );
}

export interface PageMenuButtonProps {
  /** the "…" menu's items (`DropdownMenuItem`s), in the README's order: the page's own, then Copy as Markdown, then Move to trash */
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** The detail page's "…" menu, aligned to the actions' right edge. */
export function PageMenuButton({ children, open, defaultOpen, onOpenChange }: PageMenuButtonProps) {
  return (
    <DropdownMenu open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger render={<IconButton tone="muted" icon={More} label="More actions" />} />
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface PageToolbarProps extends ComponentPropsWithoutRef<'div'> {
  /** the left side: which items are shown (Status, the filters, a search field) */
  start?: ReactNode;
  /** the right side: how the items are drawn (Display) */
  end?: ReactNode;
}

/**
 * The toolbar row at the page's top: 32px controls 8px apart, the left group and the right group
 * pushed apart, 12px above the content. In compact windows the toolbar buttons hide their values
 * (`Button value`), which is the buttons' own job.
 */
export const PageToolbar = forwardRef<HTMLDivElement, PageToolbarProps>(function PageToolbar(
  { start, end, className, children, ...props },
  ref,
) {
  return (
    <div ref={ref} className={cn(styles.toolbar, className)} {...props}>
      {start && <div className={cn(styles.group, styles.start)}>{start}</div>}
      {children}
      {end && <div className={cn(styles.group, styles.end)}>{end}</div>}
    </div>
  );
});

export const pageContentVariants = cva(styles.content, {
  variants: {
    /**
     * `list`: rows 8px in from the sides (Tasks, Focus, Notes, Trash). `grid`: cards 24px in (Notes cards,
     * Projects). Both fill the height and scroll nothing themselves: the list or grid in them does.
     * `home`: Home's 800px column (`home-max-width`), centred across the page and, where it fits,
     * down it. `document`: a note or a task: a 720px column (`content-max-width`) centred 48px
     * under the header. `settings`: a Settings section's 640px column (`settings-max-width`), the
     * same way, with room under its last card. All three are the page's scroller.
     */
    layout: {
      list: styles.list,
      grid: styles.grid,
      home: styles.home,
      document: styles.document,
      settings: styles.settings,
    },
  },
  defaultVariants: { layout: 'list' },
});

export interface PageContentProps
  extends ComponentPropsWithoutRef<'div'>, VariantProps<typeof pageContentVariants> {
  /**
   * `document` only: the column is at least the page's height, as a flex column, so the last thing
   * in it can take the rest (`flex: 1`): a note's text, which a click anywhere below then focuses.
   */
  fill?: boolean;
}

/**
 * The page's one scroller: the first `ScrollArea` in the `Page` (a Home or document `PageContent`,
 * a list, the board, a project's Overview). `document.querySelector` finds the outermost, as an
 * element comes before what is in it. The app's router scrolls it to the top on a new page.
 */
export const PAGE_SCROLLER_SELECTOR = '[data-slot="page"] [data-scroll-viewport]';

/**
 * The page under its header and toolbar, filling the height left. Workspace pages use the full
 * width; document pages cap their column and centre it (README "Page widths"), so on a wide window
 * the margins grow. `list` and `grid` pass the height on to the list or grid in them, which
 * scrolls itself. `home`, `document` and `settings` keep their own height and are the page's scroller: a
 * `ScrollArea` whose scrollbar is drawn over the page's right edge, its scrolling element carrying
 * `data-slot="page-scroll"`. The class and props go on the area; its padding and column are inside
 * it. A `fill` document's column reaches the foot of the page.
 */
export const PageContent = forwardRef<HTMLDivElement, PageContentProps>(function PageContent(
  { layout, fill = false, className, children, ...props },
  ref,
) {
  if (layout === 'document' || layout === 'home' || layout === 'settings') {
    return (
      <ScrollArea
        ref={ref}
        className={cn(styles.scroll, className)}
        contentClassName={cn(
          pageContentVariants({ layout }),
          fill && layout === 'document' && styles.fill,
        )}
        viewportProps={{ 'data-slot': 'page-scroll' } as object}
        {...props}
      >
        <div className={styles.column}>{children}</div>
      </ScrollArea>
    );
  }
  return (
    <div ref={ref} className={cn(pageContentVariants({ layout }), className)} {...props}>
      {children}
    </div>
  );
});
