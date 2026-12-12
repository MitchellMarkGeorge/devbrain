import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { ChevronDown } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Badge, type BadgeProps } from '../../ui/Badge';
import styles from './EntityPill.module.css';

export type SplitPillProps = ComponentPropsWithoutRef<'span'>;

/**
 * A relation as one capsule with two buttons: the pill, which opens the item (a project, a parent
 * task, a linked note), and a chevron after it, which changes it (its picker, or a menu of what
 * can be done to the link). Each is one click. Give the group an `aria-label` ("Project").
 *
 * ```tsx
 * <SplitPill aria-label="Project">
 *   <EntityPill entity={project} onClick={open} />
 *   <ProjectMenu trigger={<SplitPillChevron aria-label="Change project" />} />
 * </SplitPill>
 * ```
 */
export function SplitPill({ className, ...props }: SplitPillProps) {
  return <span role="group" className={cn(styles.split, className)} {...props} />;
}

export type SplitPillChevronProps = Omit<BadgeProps, 'icon' | 'children'>;

/** The chevron that ends a `SplitPill`: a menu's or picker's trigger. Name it (`aria-label`). */
export const SplitPillChevron = forwardRef<HTMLElement, SplitPillChevronProps>(
  function SplitPillChevron({ className, ...props }, ref) {
    return (
      <Badge
        ref={ref}
        variant="outline"
        interactive
        icon={ChevronDown}
        className={cn(styles.chevron, className)}
        {...props}
      />
    );
  },
);
