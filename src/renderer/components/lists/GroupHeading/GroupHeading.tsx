import { forwardRef, type ComponentProps, type CSSProperties } from 'react';
import { ChevronDown, Circle, Add } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { ColourBar } from '../../ui/ColourBar';
import { Icon, renderIcon, type IconSource } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { cssColor, type Swatch } from '../../types';
import styles from './GroupHeading.module.css';

export interface GroupHeadingProps extends Omit<ComponentProps<'div'>, 'children' | 'color'> {
  /** the group's title: "Overdue", "Mitchell / Jesse 1:1", a project's name */
  label: string;
  /** muted text after the title, for an event's time ("Today, 10:00 AM"); keep it short */
  subtitle?: string;
  /** the group's icon (an icon from `ui/icons` or a node such as a StatusIcon); a circle by default */
  icon?: IconSource;
  /**
   * the group's colour: a swatch name or a CSS colour (`var(--status-overdue)`). It colours an icon
   * component, never the band. Leave it out for a neutral group (Not started, No priority, a note).
   */
  color?: Swatch | string;
  /** an event's calendar colour, drawn as a bar instead of an icon */
  bar?: Swatch | string;
  /** how many items the group holds */
  count?: number;
  collapsed?: boolean;
  /** shows the chevron as a button that collapses or expands the group */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** the "+" at the far right (hidden while collapsed); leave it out where a group is a date */
  onAddTask?: () => void;
}

/**
 * A group in the grouped list: a 32px neutral band (`group-band`), inset and rounded like the rows,
 * with a chevron, a 14px icon in the group's colour, the title, an optional muted subtitle, the
 * count, and an optional "+" on hover (none for date groups). In a grouped `TaskList` it sticks to the top of the list while its group scrolls.
 */
export const GroupHeading = forwardRef<HTMLDivElement, GroupHeadingProps>(function GroupHeading(
  {
    label,
    subtitle,
    icon = Circle,
    color: groupColor,
    bar,
    count,
    collapsed = false,
    onCollapsedChange,
    onAddTask,
    className,
    style,
    ...props
  },
  ref,
) {
  const color = cssColor(bar ?? groupColor);
  const vars = (color ? { '--group-color': color } : {}) as CSSProperties;
  // one chevron, turned a quarter while the group is folded, so the change animates
  const chevron = <Icon icon={ChevronDown} size={14} />;

  return (
    <div
      ref={ref}
      role="heading"
      aria-level={3}
      data-collapsed={collapsed ? '' : undefined}
      data-tinted={color ? '' : undefined}
      className={cn(styles.heading, className)}
      style={{ ...vars, ...style }}
      {...props}
    >
      {onCollapsedChange ? (
        <button
          type="button"
          className={styles.chevron}
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
          onClick={() => onCollapsedChange(!collapsed)}
        >
          {chevron}
        </button>
      ) : (
        <span className={styles.chevron} aria-hidden>
          {chevron}
        </span>
      )}
      <span className={styles.icon} aria-hidden>
        {bar ? <ColourBar color={bar} height={12} /> : renderIcon(icon, 14)}
      </span>
      <span className={styles.label}>{label}</span>
      {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
      {count != null && <span className={styles.count}>{count}</span>}
      {onAddTask && !collapsed && (
        <IconButton
          className={styles.add}
          icon={Add}
          label={`Add task to ${label}`}
          size="sm"
          tone="muted"
          tooltip="Add task"
          onClick={onAddTask}
        />
      )}
    </div>
  );
});
