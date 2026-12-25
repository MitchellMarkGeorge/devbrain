import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { useWindowFrame } from '../../lib/platform';
import { CaptionButtons, WindowStart } from '../WindowBar';
import styles from './AppShell.module.css';

export interface AppShellProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  /** the mark above the title: a `Logomark` (40px), or a workspace's tile */
  logo?: ReactNode;
  /** "Welcome to DevBrain" (30px semibold) */
  title?: ReactNode;
  /** one line under the title */
  description?: ReactNode;
  /** pinned to the window's foot: "What's a workspace?" */
  footer?: ReactNode;
  /** the way back, at the content's top left: a ghost "Back" button */
  back?: ReactNode;
  /**
   * `panel` (the default): the content on a panel lifted off the canvas, as a workspace's page is
   * (the splash, which a workspace's window replaces, and the error pages); `plain`: the whole
   * window in the page's colour, with no panel (onboarding, which stands on its own)
   */
  surface?: 'panel' | 'plain';
}

/**
 * The window outside a workspace (splash, Welcome, Create workspace, errors): no sidebar, the title
 * bar's start alone in a draggable top strip (the traffic lights on macOS, the menu button on
 * Windows, whose caption buttons sit at its right), and one centred column: the mark, the title, a
 * line, then the content (a `WorkspaceList`, buttons, a form), with an optional footer link. The
 * column and the footer sit on a panel lifted off the canvas, as a `WorkspaceShell`'s page does,
 * or, `plain`, on the window itself.
 * Inside a workspace the window is a `WorkspaceShell`.
 */
export const AppShell = forwardRef<HTMLDivElement, AppShellProps>(function AppShell(
  { logo, title, description, footer, back, surface = 'panel', className, children, ...props },
  ref,
) {
  const frame = useWindowFrame();
  return (
    <div
      ref={ref}
      data-platform={frame.platform}
      data-surface={surface}
      className={cn(styles.screen, className)}
      {...props}
    >
      {/* on Linux the system frame's title bar is above the page, so there is no strip */}
      {frame.platform !== 'linux' && (
        <div className={styles.titleBar} data-drag-region>
          <WindowStart />
          {frame.platform === 'windows' && frame.controls === 'drawn' && (
            <CaptionButtons className={styles.captionButtons} />
          )}
        </div>
      )}
      {/* the panel: scrolls inside itself, so the strip and the canvas stay put */}
      <div className={styles.panel}>
        {back && <div className={styles.back}>{back}</div>}
        <main className={styles.column}>
          {(logo || title || description) && (
            <header className={styles.header}>
              {logo}
              {title && <h1 className={styles.title}>{title}</h1>}
              {description && <p className={styles.description}>{description}</p>}
            </header>
          )}
          {children}
        </main>
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </div>
  );
});
