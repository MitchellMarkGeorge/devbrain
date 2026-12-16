import { Select as BaseSelect } from '@base-ui/react/select';
import { cva, type VariantProps } from 'class-variance-authority';
import { Check, ChevronDown } from '../icons';
import { cn, mergeClassName } from '../../lib/cn';
import { buttonVariants } from '../Button';
import {
  DropdownMenuSeparator,
  menuItemVariants,
  menuPopupVariants,
  MenuScrollArea,
  menuStyles,
  type DropdownMenuContentProps,
} from '../DropdownMenu';
import { Icon, renderIcon, type IconSource } from '../Icon';
import { SIZE } from '@renderer/styles/tokens';
import styles from './Select.module.css';

/** Picks one value from a list (sort and option pickers). Pass `items` to label the value. */
export const Select = BaseSelect.Root;
export const SelectGroup = BaseSelect.Group;

/** The trigger is a default `Button` (the control surface, a capsule) with a chevron at its end. */
export const selectTriggerVariants = cva(styles.trigger, {
  variants: {
    size: {
      default: buttonVariants({ variant: 'default' }),
      sm: cn(buttonVariants({ variant: 'default', size: 'sm' }), styles.sizeSm),
    },
  },
  defaultVariants: { size: 'default' },
});

export interface SelectTriggerProps
  extends BaseSelect.Trigger.Props, VariantProps<typeof selectTriggerVariants> {
  placeholder?: string;
}

/**
 * A default button showing the chosen value (or the placeholder), with a down chevron at its end;
 * it opens the choices as a menu.
 */
export function SelectTrigger({
  size,
  placeholder,
  className,
  children,
  ...props
}: SelectTriggerProps) {
  return (
    <BaseSelect.Trigger
      className={mergeClassName(selectTriggerVariants({ size }), className)}
      {...props}
    >
      {children ?? <BaseSelect.Value className={styles.value} placeholder={placeholder} />}
      <BaseSelect.Icon className={styles.icon}>
        <Icon icon={ChevronDown} size={SIZE['icon-sm']} />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

export const SelectValue = BaseSelect.Value;

export interface SelectContentProps
  extends
    BaseSelect.Popup.Props,
    Pick<DropdownMenuContentProps, 'side' | 'align' | 'sideOffset' | 'width'> {}

/** The list of choices, on the menu surface and at least as wide as the trigger. */
export function SelectContent({
  side = 'bottom',
  align = 'start',
  sideOffset = 4,
  width = 'trigger',
  className,
  children,
  ...props
}: SelectContentProps) {
  return (
    <BaseSelect.Portal>
      <BaseSelect.Positioner
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignItemWithTrigger={false}
        className={menuStyles.positioner}
        data-light-dismiss=""
      >
        <BaseSelect.Popup
          className={mergeClassName(menuPopupVariants({ width }), className)}
          {...props}
        >
          <MenuScrollArea>
            <BaseSelect.List className={styles.list}>{children}</BaseSelect.List>
          </MenuScrollArea>
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

export interface SelectItemProps extends BaseSelect.Item.Props {
  icon?: IconSource;
}

/** A choice, ticked on the right while chosen, as a dropdown menu's checked items are. */
export function SelectItem({ icon, className, children, ...props }: SelectItemProps) {
  return (
    <BaseSelect.Item className={mergeClassName(menuItemVariants(), className)} {...props}>
      {renderIcon(icon, 16)}
      <BaseSelect.ItemText className={menuStyles.itemLabel}>{children}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className={menuStyles.tick}>
        <Icon icon={Check} size={16} />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}

export function SelectGroupLabel({ className, ...props }: BaseSelect.GroupLabel.Props) {
  return (
    <BaseSelect.GroupLabel className={mergeClassName(menuStyles.label, className)} {...props} />
  );
}

export const SelectSeparator = DropdownMenuSeparator;
