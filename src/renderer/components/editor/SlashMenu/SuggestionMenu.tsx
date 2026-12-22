import {
  Fragment,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { cn } from '../../lib/cn';
import { motionIsOff } from '../../lib/use-leaving';
import { DURATION } from '@renderer/styles/tokens';
import { menuStyles } from '../../ui/DropdownMenu';
import { ScrollArea } from '../../ui/ScrollArea';
import styles from './SlashMenu.module.css';

// how long the popup is marked as arriving: an overlay's arrival, and a little
const ARRIVAL_MS = DURATION['duration-normal'] * 1000 + 50;

/** What an editor calls while its suggestion menu is open: the keys it should pass on. */
export interface SuggestionMenuHandle {
  /**
   * Handles ↑, ↓, Enter and Tab for the menu while the caret stays in the editor. Returns true
   * when it used the key, so the editor skips it.
   */
  onKeyDown: (event: KeyboardEvent | ReactKeyboardEvent) => boolean;
}

export interface SuggestionGroup<Item> {
  label: string;
  items: Item[];
}

export interface SuggestionMenuProps<Item> extends Omit<
  ComponentPropsWithoutRef<'div'>,
  'onSelect' | 'children'
> {
  groups: SuggestionGroup<Item>[];
  getKey: (item: Item) => string;
  /** an item's content inside its row */
  renderItem: (item: Item) => ReactNode;
  onSelect?: (item: Item) => void;
  /** the editor's handle on the menu's keys */
  handleRef?: Ref<SuggestionMenuHandle>;
  /** shown when no group has items */
  empty?: ReactNode;
  /** the first item highlighted at first, while it isn't controlled; the first item by default */
  defaultHighlighted?: string;
  /**
   * The highlighted item's key, for an owner that draws something for it (the slash menu's size
   * picker beside Table). null, or a key no longer in the list, highlights the first item. Leave
   * it out for the menu to keep its own.
   */
  highlighted?: string | null;
  /** ↑, ↓ or the pointer moved the highlight; the new key */
  onHighlightedChange?: (key: string) => void;
  /**
   * The highlighted item's element id, each time it changes (undefined with no items). The caret
   * stays in the editor, so the editor's element carries it as `aria-activedescendant` (and the
   * list's `id` as `aria-controls`) for a screen reader to announce the item.
   */
  onActiveDescendantChange?: (id: string | undefined) => void;
}

/**
 * The item highlighted for `highlighted`: that one while it is in `keys`, otherwise the first
 * (undefined with no items). An owner of `highlighted` reads it the same way.
 */
export function resolveHighlighted(
  keys: readonly string[],
  highlighted: string | null | undefined,
): string | undefined {
  return highlighted != null && keys.includes(highlighted) ? highlighted : keys[0];
}

/**
 * A popover list the editor drives while you type ("/hea", "@pkce"): groups under labels, one
 * item highlighted. The caret stays in the editor, which passes ↑, ↓ and Enter on through
 * `handleRef`. Pointing at an item highlights it; clicking picks it.
 */
export function SuggestionMenu<Item>({
  groups,
  getKey,
  renderItem,
  onSelect,
  handleRef,
  empty = 'No results',
  defaultHighlighted,
  highlighted: controlled,
  onHighlightedChange,
  onActiveDescendantChange,
  className,
  ...props
}: SuggestionMenuProps<Item>) {
  const id = useId();
  const visible = groups.filter((group) => group.items.length > 0);
  const flat = visible.flatMap((group) => group.items);
  const keys = flat.map(getKey);
  const [own, setOwn] = useState(defaultHighlighted ?? keys[0]);
  const current = resolveHighlighted(keys, controlled === undefined ? own : controlled);
  const setHighlighted = (key: string) => {
    if (controlled === undefined) setOwn(key);
    onHighlightedChange?.(key);
  };
  const list = useRef<HTMLDivElement>(null);

  // keeps the highlighted item in view as ↑ and ↓ move it
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('[data-highlighted]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const activeId = current ? `${id}-${current}` : undefined;
  useEffect(() => {
    onActiveDescendantChange?.(activeId);
  }, [activeId, onActiveDescendantChange]);

  useImperativeHandle(handleRef, () => ({
    onKeyDown(event) {
      if (flat.length === 0) return false;
      const index = Math.max(0, keys.indexOf(current ?? ''));
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlighted(keys[(index + step + keys.length) % keys.length]);
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        onSelect?.(flat[index]);
        return true;
      }
      return false;
    },
  }));

  return (
    // the menu's surface; its items scroll in a ScrollArea, whose scrollbar is drawn over the
    // edge, so a long list takes no width for one
    <div className={cn(menuStyles.popup, styles.menu, className)}>
      <ScrollArea
        className={styles.scroll}
        viewportRef={list}
        contentClassName={styles.viewport}
        viewportProps={{
          // the caret stays in the editor: the list never takes focus, even while it overflows
          tabIndex: -1,
          // a listbox only while it has options: with none it is the empty text (a status), and
          // keeps just its id, which the editor points at
          ...(visible.length > 0
            ? { role: 'listbox', 'aria-activedescendant': activeId, ...props }
            : { id: props.id }),
        }}
      >
        {visible.length === 0 && (
          // named as the list it stands in for ("Mention: No results")
          <div role="status" aria-label={props['aria-label']} className={styles.empty}>
            {empty}
          </div>
        )}
        {visible.map((group, groupIndex) => (
          <Fragment key={group.label}>
            {/* a line between the groups, drawn only: a listbox holds options and groups alone */}
            {groupIndex > 0 && <div aria-hidden className={menuStyles.separator} />}
            <div role="group" aria-label={group.label}>
              <div className={menuStyles.label} aria-hidden>
                {group.label}
              </div>
              {group.items.map((item) => {
                const key = getKey(item);
                const on = key === current;
                return (
                  <div
                    key={key}
                    id={`${id}-${key}`}
                    role="option"
                    aria-selected={on}
                    data-highlighted={on ? '' : undefined}
                    className={menuStyles.item}
                    onPointerMove={() => setHighlighted(key)}
                    // keeps the caret in the editor
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onSelect?.(item)}
                  >
                    {renderItem(item)}
                  </div>
                );
              })}
            </div>
          </Fragment>
        ))}
      </ScrollArea>
    </div>
  );
}

/** A point to place a popup against without an element of its own: the caret, in the editor. */
export interface SuggestionAnchor {
  getBoundingClientRect: () => DOMRect;
  /** the element it sits in (the editor's), whose scrolling moves it */
  contextElement?: Element;
}

export interface SuggestionPopupProps {
  /** where the typed "/" or "@" is: the popup opens under it, or above when there's no room */
  anchor: SuggestionAnchor;
  /**
   * A press outside the popup, with its event. The editor closes the menu, unless the press was in
   * its own text, where typing goes on.
   */
  onOutsidePress?: (event: Event) => void;
  /**
   * the editor has closed the menu: it leaves as every overlay does (fading back toward the
   * caret in `duration-fast`), inert, and `onClosed` is called once it has, for the editor to
   * remove it. At once with motion off.
   */
  closing?: boolean;
  onClosed?: () => void;
  children: ReactNode;
}

/**
 * Holds a `SuggestionMenu` on the page while it is open: a Base UI popover against `anchor`, 4px
 * under it and kept 8px inside the window, no taller than the room it has (its
 * `--available-height`, which the menu's height reads). It never takes focus, since the caret
 * stays in the editor. Being a Base UI popup, it belongs to the dialog or sheet the editor is in,
 * wherever it is drawn: a press in it is not a press outside that dialog, and Esc closes the
 * innermost first.
 *
 * The editor opens and closes it, so Base UI never sees it change (it is mounted open, and stays
 * open until unmounted) and gives it no starting or ending style. Its motion is the overlay
 * family's all the same, from this component: the menu arrives from its stylesheet's
 * `@starting-style` while the popup is `data-arriving`, and leaves while it is `data-closing`.
 */
export function SuggestionPopup({
  anchor,
  onOutsidePress,
  closing,
  onClosed,
  children,
}: SuggestionPopupProps) {
  // arriving until the arrival has run: after it, a part drawn anew inside (the menu, when the
  // size picker joins it) is simply there
  const [arriving, setArriving] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setArriving(false), ARRIVAL_MS);
    return () => clearTimeout(timer);
  }, []);
  // closing: gone once the menu has faded, or at once where no transition runs
  const closed = useRef(onClosed);
  useLayoutEffect(() => {
    closed.current = onClosed;
  });
  useLayoutEffect(() => {
    if (closing && motionIsOff()) closed.current?.();
  }, [closing]);
  return (
    <BasePopover.Root
      open
      modal={false}
      onOpenChange={(open, details) => {
        if (closing) return;
        if (!open && details.reason === 'outside-press') onOutsidePress?.(details.event);
      }}
    >
      <BasePopover.Portal>
        <BasePopover.Positioner
          anchor={anchor}
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          positionMethod="fixed"
          className={styles.positioner}
        >
          <BasePopover.Popup
            // the list inside is the menu, named by the editor; this is only where it is drawn
            role="presentation"
            initialFocus={false}
            finalFocus={false}
            className={styles.popup}
            data-arriving={arriving ? '' : undefined}
            data-closing={closing ? '' : undefined}
            onTransitionEnd={(event) => {
              // the menu's own fade, not a part's inside it (a scrollbar's)
              const menu =
                event.target instanceof Element && event.target.matches(`.${styles.menu}`);
              if (closing && menu && event.propertyName === 'opacity') onClosed?.();
            }}
          >
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
