import { forwardRef, type CSSProperties, type ReactNode } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import { ColourBar } from '../ColourBar';
import { renderIcon, type IconSource } from '../Icon';
import { cssColor, type Swatch } from '../../types';
import styles from './Badge.module.css';

export const badgeVariants = cva(styles.badge, {
  variants: {
    /**
     * `outline` is the DevBrain pill used everywhere (projects, status, dates, counts): a capsule
     * on the control surface. `default`, `secondary` and `destructive` (a red tint) are 20px
     * filled tags, rarely needed. `subtle` is a quiet tint with no edge, for a fact that sits beside
     * controls and must not be taken for one: the Focus page's days, beside its period views.
     */
    variant: {
      outline: styles.outline,
      subtle: styles.subtle,
      default: styles.default,
      secondary: styles.secondary,
      destructive: styles.destructive,
    },
    /**
     * the pill's height: `default` 24px (`control-sm`: a dialog's properties, a page's links),
     * `sm` 22px (`pill-sm`: in a list row or a card, inside the 36px row)
     */
    size: { default: undefined, sm: styles.sizeSm },
  },
  defaultVariants: { variant: 'outline', size: 'default' },
});

export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

export interface BadgeProps
  extends Omit<useRender.ComponentProps<'span'>, 'prefix'>, VariantProps<typeof badgeVariants> {
  /** a 12px glyph before the label: an icon from `ui/icons` or a node (`<StatusIcon size={12} />`) */
  icon?: IconSource;
  /** the icon's colour, for an icon component `icon` (a swatch name or a CSS colour) */
  iconColor?: Swatch | string;
  /** an event's calendar colour, drawn as a 3px bar before the label */
  barColor?: Swatch | string;
  /** quiet words that lead the pill, before its glyph: "Due", "Linked to" */
  prefix?: ReactNode;
  /**
   * a quiet count that ends the pill, after its label: "+2" more times. Kept whole when a narrow
   * column cuts the label, which ends in "…" before it
   */
  suffix?: ReactNode;
  /** the label in `badge-foreground`: unset "+ Add …" pills */
  muted?: boolean;
  /**
   * renders a `button` (with hover and press states). A badge given `onClick` is one too. A badge
   * that opens a menu or popover is the trigger: `<Menu.Trigger render={<Badge interactive />}>`.
   */
  interactive?: boolean;
}

/**
 * shadcn's Badge as DevBrain's pill: a capsule on the control surface, 24px (22px in rows). Labels truncate at 240px with "…": show the full name in
 * a Tooltip. Unset properties are muted "+ Add …" pills, never blanks.
 */
export const Badge = forwardRef<HTMLElement, BadgeProps>(function Badge(
  {
    variant,
    size,
    icon,
    iconColor,
    barColor,
    prefix,
    suffix,
    muted,
    interactive,
    render,
    className,
    style,
    children,
    ...props
  },
  ref,
) {
  const isButton = interactive || props.onClick != null;
  const vars = {
    ...(iconColor && { '--badge-icon-color': cssColor(iconColor) }),
  } as CSSProperties;
  return useRender({
    defaultTagName: isButton ? 'button' : 'span',
    render,
    ref,
    props: mergeProps<'span'>(
      {
        'data-slot': 'badge',
        'data-variant': variant ?? 'outline',
        'data-size': size ?? 'default',
        className: cn(badgeVariants({ variant, size }), iconColor && styles.tinted, className),
        style: { ...vars, ...style },
        title: typeof children === 'string' ? children : undefined,
        ...(isButton && !render && { type: 'button' }),
        children: (
          <>
            {prefix != null && <span className={styles.prefix}>{prefix}</span>}
            {barColor && <ColourBar color={barColor} />}
            {renderIcon(icon, 12)}
            <span data-slot="badge-label" className={cn(styles.text, muted && styles.muted)}>
              {children}
            </span>
            {suffix != null && <span className={styles.suffix}>{suffix}</span>}
          </>
        ),
      } as useRender.ElementProps<'span'>,
      props,
    ),
  });
});
