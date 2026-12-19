import {
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Menu } from '@base-ui/react/menu';
import { Separator } from '@base-ui/react/separator';
import { cva, type VariantProps } from 'class-variance-authority';
import { Check, ChevronRight, Search } from '../icons';
import { cn, mergeClassName } from '../../lib/cn';
import { useAriaKeyShortcuts, useFormatKeys } from '../../lib/platform';
import { Icon, renderIcon, type IconSource } from '../Icon';
import { ScrollArea } from '../ScrollArea';
import styles from './DropdownMenu.module.css';

export { styles as menuStyles };

export const menuPopupVariants = cva(styles.popup, {
  variants: {
    /**
     * 224px menus, 200px for short ones (status, sort, filter), 240px for pickers with a search,
     * 320px for pickers whose rows carry a date (Link to), the trigger's width (Select) or the
     * content's
     */
    width: {
      default: styles.widthDefault,
      sm: styles.widthSm,
      lg: styles.widthLg,
      xl: styles.widthXl,
      trigger: styles.widthTrigger,
      auto: styles.widthAuto,
    },
  },
  defaultVariants: { width: 'default' },
});

export const menuItemVariants = cva(styles.item, {
  variants: {
    variant: { default: undefined, destructive: styles.destructive },
    inset: { true: styles.inset },
  },
  defaultVariants: { variant: 'default' },
});

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;
export const DropdownMenuRadioGroup = Menu.RadioGroup;
export const DropdownMenuSub = Menu.SubmenuRoot;

type PositionerProps = Pick<
  Menu.Positioner.Props,
  'side' | 'align' | 'sideOffset' | 'alignOffset' | 'anchor'
>;

export interface DropdownMenuContentProps
  extends Menu.Popup.Props, PositionerProps, VariantProps<typeof menuPopupVariants> {}

/**
 * What a menu's surface scrolls: its items, in a ScrollArea whose thin scrollbar is drawn over the
 * edge. The surface caps its height (`menu-max-height`, or the room the window has). DropdownMenu,
 * ContextMenu, Select and Command all draw their content in one; a picker scrolls only its
 * `DropdownMenuList` in one, below its search row.
 */
export function MenuScrollArea({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <ScrollArea className={cn(styles.scroll, className)} contentClassName={styles.viewport}>
      {children}
    </ScrollArea>
  );
}

/**
 * The menu's popup, portalled and positioned 4px from its trigger, or from `anchor` for a menu
 * opened without one (a controlled `DropdownMenu` whose button also does something else).
 */
/**
 * Where a menu's content is drawn: in a `DropdownMenuFilter` (`filter`: the popup lays out as a
 * picker), in a picker's popup (`picker`: its `DropdownMenuList` is what scrolls) or elsewhere.
 */
const MenuLayoutContext = createContext<'filter' | 'picker' | null>(null);

export function DropdownMenuContent({
  side = 'bottom',
  align = 'start',
  sideOffset = 4,
  alignOffset,
  anchor,
  width,
  className,
  children,
  ...props
}: DropdownMenuContentProps) {
  return (
    <Menu.Portal>
      <Menu.Positioner
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        anchor={anchor}
        className={styles.positioner}
        data-light-dismiss=""
      >
        <Menu.Popup className={mergeClassName(menuPopupVariants({ width }), className)} {...props}>
          <MenuContentLayout>{children}</MenuContentLayout>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  );
}

/**
 * A menu's items scroll in the surface; a picker's (a menu in a `DropdownMenuFilter`) are a column
 * with the search row at its top and only the `DropdownMenuList` scrolling, so the row stays put.
 * Its submenus, if any, are menus again.
 */
function MenuContentLayout({ children }: { children: ReactNode }) {
  const picker = useContext(MenuLayoutContext) === 'filter';
  return (
    <MenuLayoutContext.Provider value={picker ? 'picker' : null}>
      {picker ? (
        <div className={styles.picker}>{children}</div>
      ) : (
        <MenuScrollArea>{children}</MenuScrollArea>
      )}
    </MenuLayoutContext.Provider>
  );
}

/**
 * A submenu's popup: opens beside its item, overlapping the menu by 6px, its first item's top in
 * line with the item's.
 */
export function DropdownMenuSubContent({
  side = 'right',
  align = 'start',
  sideOffset = -2,
  alignOffset = -4,
  ...props
}: DropdownMenuContentProps) {
  return (
    <DropdownMenuContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      {...props}
    />
  );
}

export interface DropdownMenuPanelProps extends Omit<
  DropdownMenuContentProps,
  'children' | 'width'
> {
  /** the control, given `close`, which closes the whole menu (after a date is picked) */
  children: (close: () => void) => ReactNode;
}

// keys the control keeps: the menu's own (arrows, typeahead, ← to leave a submenu) would move
// through its items or close the submenu while the user types or moves through a calendar. Esc
// still closes the menu and Tab still leaves it
function keepKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
}

/**
 * A submenu's popup that holds a control rather than items: the date picker of "Pick a date… ›".
 * The control keeps its keys from the menu, and `close` (passed to `children`) closes the whole
 * menu, as picking an item does. Opened from the keyboard, focus goes to the control's first field
 * or button; opened by pointing, it stays in the menu until the control is clicked.
 */
export function DropdownMenuPanel({ children, className, ...props }: DropdownMenuPanelProps) {
  const body = useRef<HTMLDivElement>(null);
  // the unseen item, kept as state (a callback ref) so `close` reads no ref while rendering
  const [closer, setCloser] = useState<HTMLElement | null>(null);
  const close = useCallback(() => closer?.click(), [closer]);
  return (
    <DropdownMenuSubContent
      width="auto"
      className={mergeClassName(styles.panel, className)}
      {...props}
    >
      <div ref={body} className={styles.panelBody} onKeyDown={keepKeys}>
        {children(close)}
      </div>
      {/* the menu's one item, unseen: closing goes through an item's click, and the keyboard,
          which opens a submenu on its first item, is passed on from it to the control */}
      <Menu.Item
        ref={setCloser}
        label=""
        aria-hidden
        className={styles.panelCloser}
        onFocus={() => body.current?.querySelector<HTMLElement>('input, button')?.focus()}
      />
    </DropdownMenuSubContent>
  );
}

interface ItemContentProps {
  /**
   * a 16px leading icon in `muted-foreground`: an icon from `ui/icons`, or a node such as a `StatusIcon`,
   * `PriorityIcon` or a project's coloured folder
   */
  icon?: IconSource;
  /** a shortcut on the right: "⌘D", "⇧2", "F", "↵" */
  shortcut?: ReactNode;
  /** plain text on the right that is not a key: a picker row's day, "Tue, Nov 24" */
  meta?: ReactNode;
}

/**
 * An icon component is drawn muted; a node (a `StatusIcon`, a coloured folder) keeps its own colour in
 * a 16px slot.
 */
export function renderMenuIcon(icon: IconSource | undefined): ReactNode {
  if (isValidElement(icon)) return <span className={styles.iconSlot}>{icon}</span>;
  return renderIcon(icon, 16);
}

function ItemContent({
  icon,
  shortcut,
  meta,
  children,
}: ItemContentProps & { children?: ReactNode }) {
  return (
    <>
      {renderMenuIcon(icon)}
      <span className={styles.itemLabel}>{children}</span>
      {meta != null && <span className={styles.meta}>{meta}</span>}
      {shortcut != null && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
    </>
  );
}

/** The tick on the right of a checked item; it stands in for the item's shortcut. */
function Tick() {
  return <Icon icon={Check} size={16} />;
}

export interface DropdownMenuItemProps
  extends Menu.Item.Props, ItemContentProps, VariantProps<typeof menuItemVariants> {}

/** A menu item: icon, label, shortcut. `destructive` items ("Move to trash") go last. */
export function DropdownMenuItem({
  icon,
  shortcut,
  meta,
  variant,
  inset,
  className,
  children,
  ...props
}: DropdownMenuItemProps) {
  const keyShortcuts = useAriaKeyShortcuts();
  return (
    <Menu.Item
      data-variant={variant ?? 'default'}
      aria-keyshortcuts={keyShortcuts(shortcut)}
      className={mergeClassName(menuItemVariants({ variant, inset }), className)}
      {...props}
    >
      <ItemContent icon={icon} shortcut={shortcut} meta={meta}>
        {children}
      </ItemContent>
    </Menu.Item>
  );
}

/**
 * How a checkbox or radio item shows it is chosen. `tick` (the default): a tick on the right while
 * it is, in place of its shortcut. `control`: a checkbox or a radio button before its icon, drawn
 * whether chosen or not, for a menu that stays open while several things are set in it (a list's
 * filters), where the control says the item can be ticked and what kind of choice it is.
 */
export type MenuItemIndicator = 'tick' | 'control';

export interface DropdownMenuCheckboxItemProps extends Menu.CheckboxItem.Props, ItemContentProps {
  indicator?: MenuItemIndicator;
}

/**
 * An item that toggles (a filter's values): icon, label, and a tick on the right while checked,
 * in place of its shortcut; or with `indicator="control"` a checkbox before its icon.
 */
export function DropdownMenuCheckboxItem({
  icon,
  shortcut,
  indicator = 'tick',
  className,
  children,
  ...props
}: DropdownMenuCheckboxItemProps) {
  const keyShortcuts = useAriaKeyShortcuts();
  return (
    <Menu.CheckboxItem
      aria-keyshortcuts={keyShortcuts(shortcut)}
      className={mergeClassName(menuItemVariants(), className)}
      {...props}
    >
      {indicator === 'control' && (
        <Menu.CheckboxItemIndicator keepMounted className={styles.checkControl}>
          <Icon icon={Check} size={12} />
        </Menu.CheckboxItemIndicator>
      )}
      <ItemContent icon={icon} shortcut={shortcut}>
        {children}
      </ItemContent>
      {indicator === 'tick' && (
        <Menu.CheckboxItemIndicator className={styles.tick}>
          <Tick />
        </Menu.CheckboxItemIndicator>
      )}
    </Menu.CheckboxItem>
  );
}

export interface DropdownMenuRadioItemProps extends Menu.RadioItem.Props, ItemContentProps {
  indicator?: MenuItemIndicator;
}

/**
 * One choice of a `DropdownMenuRadioGroup` (sort by, group by, a status): ticked on the right
 * while chosen, in place of its shortcut; or with `indicator="control"` a radio button before its
 * icon. Picking one closes the menu unless `closeOnClick` is false.
 */
export function DropdownMenuRadioItem({
  icon,
  shortcut,
  meta,
  indicator = 'tick',
  closeOnClick = true,
  className,
  children,
  ...props
}: DropdownMenuRadioItemProps) {
  const keyShortcuts = useAriaKeyShortcuts();
  // picking a value closes the menu, as an item does (Base UI keeps it open by default)
  return (
    <Menu.RadioItem
      closeOnClick={closeOnClick}
      aria-keyshortcuts={keyShortcuts(shortcut)}
      className={mergeClassName(menuItemVariants(), className)}
      {...props}
    >
      {indicator === 'control' && (
        <Menu.RadioItemIndicator keepMounted className={styles.radioControl} />
      )}
      <ItemContent icon={icon} shortcut={shortcut} meta={meta}>
        {children}
      </ItemContent>
      {indicator === 'tick' && (
        <Menu.RadioItemIndicator className={styles.tick}>
          <Tick />
        </Menu.RadioItemIndicator>
      )}
    </Menu.RadioItem>
  );
}

export interface DropdownMenuSubTriggerProps extends Menu.SubmenuTrigger.Props {
  icon?: IconSource;
  inset?: boolean;
  /** the current value, muted before the chevron ("Status  2 ›" in a filter menu) */
  value?: ReactNode;
}

/** Opens a submenu ("Link to ›"), with a chevron on the right. */
export function DropdownMenuSubTrigger({
  icon,
  inset,
  value,
  className,
  children,
  ...props
}: DropdownMenuSubTriggerProps) {
  return (
    <Menu.SubmenuTrigger
      className={mergeClassName(menuItemVariants({ inset }), className)}
      {...props}
    >
      {renderMenuIcon(icon)}
      <span className={styles.itemLabel}>{children}</span>
      {value != null && <span className={styles.value}>{value}</span>}
      <Icon icon={ChevronRight} className={styles.chevron} />
    </Menu.SubmenuTrigger>
  );
}

/** A group's 12px label ("Sort by", "Order"); put it inside a `DropdownMenuGroup`. */
export function DropdownMenuLabel({ className, ...props }: Menu.GroupLabel.Props) {
  return <Menu.GroupLabel className={mergeClassName(styles.label, className)} {...props} />;
}

export function DropdownMenuSeparator({ className, ...props }: Separator.Props) {
  return <Separator className={mergeClassName(styles.separator, className)} {...props} />;
}

/**
 * Makes the menu (or submenu) it wraps a picker: wrap the `DropdownMenu` or `DropdownMenuSub`,
 * then put a `DropdownMenuSearch` and a `DropdownMenuList` of items in its popup. The search row
 * stays at the top while the list scrolls below it.
 */
export function DropdownMenuFilter(props: Menu.FilterProvider.Props) {
  return (
    <MenuLayoutContext.Provider value="filter">
      <Menu.FilterProvider {...props} />
    </MenuLayoutContext.Provider>
  );
}

/**
 * The items a `DropdownMenuSearch` filters: in a picker's popup, what scrolls, edge to edge below
 * the search row's line.
 */
export function DropdownMenuList(props: Menu.List.Props) {
  const list = <Menu.List {...props} />;
  if (useContext(MenuLayoutContext) !== 'picker') return list;
  return <MenuScrollArea className={styles.list}>{list}</MenuScrollArea>;
}

export type DropdownMenuSearchProps = Menu.Input.Props;

/**
 * Figma's `MenuSearch`: a search row at the top of a picker menu (ProjectPicker), 36px over a
 * `border-strong` line, then 4px to the first item. Typing filters the `DropdownMenuList`'s
 * items by their text; ↑ ↓ and Enter still drive the menu. Needs a `DropdownMenuFilter`.
 */
export function DropdownMenuSearch({ className, ...props }: DropdownMenuSearchProps) {
  return (
    <div className={styles.search}>
      <Icon icon={Search} />
      <Menu.Input
        autoComplete="off"
        spellCheck={false}
        className={mergeClassName(styles.searchInput, className)}
        {...props}
      />
    </div>
  );
}

/** Shown in place of the list when the search matches nothing. */
export function DropdownMenuEmpty({ className, ...props }: Menu.Empty.Props) {
  return <Menu.Empty className={mergeClassName(styles.empty, className)} {...props} />;
}

/**
 * An item's shortcut, written as on macOS: a text child reads "Ctrl+D" on Windows and Linux. It is
 * hidden from screen readers, so the item's name is its label alone: the item carries the key as
 * its `aria-keyshortcuts`.
 */
export function DropdownMenuShortcut({ className, children, ...props }: ComponentProps<'span'>) {
  const formatKeys = useFormatKeys();
  return (
    <span className={cn(styles.shortcut, className)} aria-hidden {...props}>
      {typeof children === 'string' ? formatKeys(children) : children}
    </span>
  );
}
