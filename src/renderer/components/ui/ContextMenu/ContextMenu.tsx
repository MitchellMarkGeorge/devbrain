import type { ReactElement, ReactNode } from 'react';
import { ContextMenu as BaseContextMenu } from '@base-ui/react/context-menu';
import { mergeClassName } from '../../lib/cn';
import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  menuPopupVariants,
  MenuScrollArea,
  menuStyles,
  type DropdownMenuContentProps,
} from '../DropdownMenu';

export const ContextMenu = BaseContextMenu.Root;

export interface ContextMenuTriggerProps extends BaseContextMenu.Trigger.Props {
  /**
   * The element that is the area, keeping its own layout: a list's region, a board, a row. It
   * must take a ref and spread its props onto its element.
   */
  render: NonNullable<BaseContextMenu.Trigger.Props['render']>;
}

/**
 * The area that opens the menu on right-click (or long press): a list, a board, a row. It draws no
 * element of its own: `render` is the area, `<ContextMenuTrigger render={<TaskRow … />} />`.
 */
export function ContextMenuTrigger(props: ContextMenuTriggerProps) {
  return <BaseContextMenu.Trigger {...props} />;
}

export interface ItemContextMenuProps {
  /**
   * The item: a row or a card. As a trigger's `render`, it must take a ref and spread its props
   * onto its element.
   */
  render: ReactElement;
  /** the item's menu items, drawn only while the menu is open; with none, the item has no menu */
  menu?: ReactNode;
  /** the menu's width (`ContextMenuContent`'s) */
  width?: ContextMenuContentProps['width'];
}

/**
 * One item with its own right-click menu: a list's row, a board's card. Each item of a list is its
 * own trigger, so a right-click between or below them opens nothing. With no `menu` it draws
 * `render` as it is.
 */
export function ItemContextMenu({ render, menu, width }: ItemContextMenuProps) {
  if (menu == null || menu === false) return render;
  return (
    <ContextMenu>
      <ContextMenuTrigger render={render} />
      <ContextMenuContent width={width}>{menu}</ContextMenuContent>
    </ContextMenu>
  );
}

export type ContextMenuContentProps = Omit<DropdownMenuContentProps, 'side' | 'sideOffset'>;

/** The menu, opened at the pointer. */
export function ContextMenuContent({
  align = 'start',
  alignOffset,
  width,
  className,
  children,
  ...props
}: ContextMenuContentProps) {
  return (
    <BaseContextMenu.Portal>
      <BaseContextMenu.Positioner
        align={align}
        alignOffset={alignOffset}
        className={menuStyles.positioner}
        data-light-dismiss=""
      >
        <BaseContextMenu.Popup
          className={mergeClassName(menuPopupVariants({ width }), className)}
          {...props}
        >
          <MenuScrollArea>{children}</MenuScrollArea>
        </BaseContextMenu.Popup>
      </BaseContextMenu.Positioner>
    </BaseContextMenu.Portal>
  );
}

// a context menu's items are the dropdown menu's
export const ContextMenuItem = DropdownMenuItem;
export const ContextMenuCheckboxItem = DropdownMenuCheckboxItem;
export const ContextMenuRadioGroup = DropdownMenuRadioGroup;
export const ContextMenuRadioItem = DropdownMenuRadioItem;
export const ContextMenuGroup = DropdownMenuGroup;
export const ContextMenuLabel = DropdownMenuLabel;
export const ContextMenuSeparator = DropdownMenuSeparator;
export const ContextMenuShortcut = DropdownMenuShortcut;
export const ContextMenuSub = DropdownMenuSub;
export const ContextMenuSubTrigger = DropdownMenuSubTrigger;
export const ContextMenuSubContent = DropdownMenuSubContent;
