import { forwardRef, type ReactNode } from 'react';
import { Button as BaseButton } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { mergeClassName } from '../../lib/cn';
import { ariaKeyShortcuts, useFormatKeys, usePlatform } from '../../lib/platform';
import { SIZE } from '@renderer/styles/tokens';
import { renderIcon, type IconSource } from '../Icon';
import { Tooltip } from '../Tooltip';
import styles from './Button.module.css';

export const buttonVariants = cva(styles.button, {
  variants: {
    /**
     * `default` is the control surface (most buttons); `primary` the text colour filled, one per
     * view; `ghost` no surface until pointed at; `destructive` red text on the control surface,
     * tinted red on hover; `destructive-ghost` red text with no surface; `link` text alone.
     */
    variant: {
      default: styles.default,
      primary: styles.primary,
      ghost: styles.ghost,
      destructive: styles.destructive,
      'destructive-ghost': styles.destructiveGhost,
      link: styles.link,
    },
    /** capsules: `sm` 24px, `default` 28px, `lg` 32px; `icon` and `icon-sm` are circles of 28 and 24 */
    size: {
      default: undefined,
      sm: styles.sizeSm,
      lg: styles.sizeLg,
      icon: styles.sizeIcon,
      'icon-sm': styles.sizeIconSm,
    },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>['size']>;

export interface ButtonProps
  extends Omit<BaseButton.Props, 'value'>, VariantProps<typeof buttonVariants> {
  /** leads the label: an icon from `ui/icons` (sized to the button) or a node */
  icon?: IconSource;
  trailingIcon?: IconSource;
  /**
   * the button's shortcut, after its label in the secondary grey ("New task C", "Create task ⌘↵").
   * Written as on macOS: it reads "Ctrl+Enter" on Windows and Linux, and is the button's
   * `aria-keyshortcuts`.
   */
  keys?: string;
  /**
   * a toolbar button's current choice, after the label: "Filter  Assigned to me". The label then
   * reads as a muted, regular-weight name (Figma's `ToolbarButton`).
   */
  value?: ReactNode;
  /**
   * hides `value` but keeps the label's toolbar look: the compact toolbar of a narrow window shows
   * just "Filter" and "Sort". The value moves to the button's tooltip, and stays readable to screen
   * readers.
   */
  hideValue?: boolean;
  /**
   * the choice in `value` is set away from its default (a filter is on). While `hideValue` hides
   * the value, the button draws pressed, so a compact toolbar still shows that a filter is on.
   */
  active?: boolean;
}

const SMALL_SIZES: ButtonSize[] = ['sm', 'icon-sm'];

/**
 * A button on the control surface: a capsule, as everything a click acts on is. Use `render` where
 * shadcn uses `asChild` (`<Menu.Trigger render={<Button />}>`), with `nativeButton={false}` for a
 * non-button element. Icon-only buttons are `IconButton`s, which always have a label.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant,
    size,
    icon,
    trailingIcon,
    keys,
    value,
    hideValue,
    active,
    className,
    children,
    ...props
  },
  ref,
) {
  const platform = usePlatform();
  const formatKeys = useFormatKeys();
  const iconSize = SMALL_SIZES.includes(size ?? 'default') ? SIZE['icon-sm'] : SIZE['icon-button'];
  const valueHidden = hideValue === true && value != null && value !== '';
  const button = (
    <BaseButton
      ref={ref}
      data-slot="button"
      data-variant={variant ?? 'default'}
      data-size={size ?? 'default'}
      data-pressed={valueHidden && active ? '' : undefined}
      aria-keyshortcuts={keys ? ariaKeyShortcuts(keys, platform) : undefined}
      className={mergeClassName(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {renderIcon(icon, iconSize)}
      {value != null ? (
        <>
          <span className={styles.label}>{children}</span>
          <span className={hideValue ? styles.hiddenValue : styles.value}>{value}</span>
        </>
      ) : (
        children
      )}
      {renderIcon(trailingIcon, iconSize)}
      {keys && (
        <span className={styles.keys} aria-hidden>
          {formatKeys(keys)}
        </span>
      )}
    </BaseButton>
  );
  if (!valueHidden) return button;
  return <Tooltip content={value}>{button}</Tooltip>;
});
