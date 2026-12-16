import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import { renderIcon, type IconSource } from '../Icon';
import styles from './EmptyState.module.css';

export const emptyStateVariants = cva(styles.empty, {
  variants: {
    /** `page`: centred where the content would be, a little above the middle; `inline`: where it is put */
    placement: { page: styles.page, inline: undefined },
  },
  defaultVariants: { placement: 'page' },
});

export interface EmptyStateProps
  extends Omit<ComponentPropsWithoutRef<'div'>, 'title'>, VariantProps<typeof emptyStateVariants> {
  /**
   * for a read that failed: the icon (`Error`), 20px in a 40px tile on the control surface, so a
   * failure never looks like an empty list
   */
  icon?: IconSource;
  /** an `EmptyIllustration`, for nothing to show (nothing yet, nothing matching, nothing found) */
  illustration?: ReactNode;
  /** what isn't here: "No open tasks", "Trash is empty", "No tasks match these filters" */
  title: ReactNode;
  /** one line on how it gets here, or what to try */
  description?: ReactNode;
  /** one action, a default button with its keys: "New task C", "Clear filters" */
  action?: ReactNode;
}

/**
 * An empty page or section: the drawing for nothing to show (or, for a read that failed, its icon
 * in a 40px tile on the control surface), the title (14px medium), one line in the secondary grey
 * and one action, centred.
 */
export const EmptyState = forwardRef<HTMLDivElement, EmptyStateProps>(function EmptyState(
  { icon, illustration, title, description, action, placement, className, ...props },
  ref,
) {
  return (
    <div ref={ref} className={cn(emptyStateVariants({ placement }), className)} {...props}>
      {illustration ??
        (icon != null && (
          <span className={styles.tile} aria-hidden>
            {renderIcon(icon, 20)}
          </span>
        ))}
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      {action}
    </div>
  );
});
