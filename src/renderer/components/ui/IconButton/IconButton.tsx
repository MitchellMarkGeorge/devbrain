import { forwardRef, type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Button, type ButtonProps, type ButtonSize } from '../Button';
import type { IconSource } from '../Icon';
import { Tooltip, type TooltipProps } from '../Tooltip';
import { mergeClassName } from '../../lib/cn';
import styles from './IconButton.module.css';

export const iconButtonVariants = cva(styles.iconButton, {
  variants: {
    /**
     * `muted` rests in `muted-foreground` and lifts to `foreground` on hover or while open, whatever
     * the variant (a ghost icon button already does)
     */
    tone: { default: undefined, muted: styles.muted },
  },
  defaultVariants: { tone: 'default' },
});

const SIZES = { default: 'icon', sm: 'icon-sm' } satisfies Record<string, ButtonSize>;

export interface IconButtonProps
  extends
    Omit<ButtonProps, 'size' | 'icon' | 'trailingIcon' | 'value' | 'children' | 'aria-label'>,
    VariantProps<typeof iconButtonVariants> {
  /** the icon (`icon={Close}`, from `ui/icons`) or an icon node */
  icon: IconSource;
  /** what the button does ("Close", "More actions"): its accessible name and its tooltip */
  label: string;
  /** a circle: `default` 28px (a 14px icon), `sm` 24px (a 12px icon: the sidebar, panel headers, rows) */
  size?: keyof typeof SIZES;
  /**
   * The tooltip naming the button: its `label` by default, other content, or `false` for none
   * (when something nearby already names it).
   */
  tooltip?: boolean | ReactNode;
  tooltipSide?: TooltipProps['side'];
}

/**
 * A button that is only an icon: a circle of a button's height. It always has a name: `label` is
 * read out and shown in a tooltip. `ghost` by default, as icon buttons are in toolbars, panel
 * headers and rows; `default` puts it on the control surface (the title bar's sidebar toggle). Use it as a Base UI
 * trigger through `render`: `<Menu.Trigger render={<IconButton icon={More} label="More" />} />`.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    icon,
    label,
    size = 'default',
    variant = 'ghost',
    tone,
    tooltip = true,
    tooltipSide,
    className,
    ...props
  },
  ref,
) {
  const button = (
    <Button
      ref={ref}
      variant={variant}
      size={SIZES[size]}
      icon={icon}
      aria-label={label}
      className={mergeClassName(iconButtonVariants({ tone }), className)}
      {...props}
    />
  );
  if (tooltip === false) return button;
  return (
    <Tooltip content={tooltip === true ? label : tooltip} side={tooltipSide}>
      {button}
    </Tooltip>
  );
});
