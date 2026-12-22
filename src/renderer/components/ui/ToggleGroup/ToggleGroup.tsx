import {
  createContext,
  forwardRef,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ToggleGroup as BaseToggleGroup } from '@base-ui/react/toggle-group';
import { Toggle } from '@base-ui/react/toggle';
import { m } from 'motion/react';
import { cva, type VariantProps } from 'class-variance-authority';
import { DURATION, EASE, SIZE } from '@renderer/styles/tokens';
import { cn, mergeClassName } from '../../lib/cn';
import { mergeRefs } from '../../lib/merge-refs';
import { renderIcon, type IconSource } from '../Icon';
import styles from './ToggleGroup.module.css';

// scrolls the nearest scroller only (the group), not the page: `container` is in Chromium since
// 140 (Electron 45 ships newer), not yet in TypeScript's DOM types
const CHOSEN_INTO_VIEW: ScrollIntoViewOptions & { container?: 'all' | 'nearest' } = {
  inline: 'nearest',
  block: 'nearest',
  container: 'nearest',
};

export const toggleGroupVariants = cva(styles.group, {
  variants: {
    /**
     * `default` is the segmented control: a capsule track, the current item a thumb on it.
     * `views` are plain words with the current one on the control surface: the views that lead a
     * page (Open, Upcoming…), a dialog's scopes.
     */
    variant: { default: styles.segmented, views: styles.views },
    size: { default: undefined, sm: styles.sizeSm },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

export interface ToggleGroupItemData {
  value: string;
  label?: ReactNode;
  icon?: IconSource;
  iconColor?: string;
  /** a result count after the label */
  count?: number;
}

export interface ToggleGroupProps
  extends
    Omit<BaseToggleGroup.Props<string>, 'value' | 'defaultValue' | 'onValueChange' | 'multiple'>,
    VariantProps<typeof toggleGroupVariants> {
  /** the chosen item; one item is always chosen */
  value?: string;
  /** the item chosen at first (defaults to the first of `items`) */
  defaultValue?: string;
  onValueChange?: (value: string, details: BaseToggleGroup.ChangeEventDetails) => void;
  /**
   * a name for the thumb, when the group is drawn again somewhere else as its value changes (a
   * page's tabs, in each tab's own header): the thumb then slides from the group that left
   */
  thumbId?: string;
  /** the items, as data; or pass `ToggleGroupItem` children */
  items?: ToggleGroupItemData[];
}

/** What an item needs from its group to draw the thumb: one per group, on the chosen item. */
interface ThumbContext {
  /** the thumb's `layoutId`, unique to the group, so Motion slides it from item to item */
  id: string;
  current: string | undefined;
  variant: 'default' | 'views';
}

const Thumb = createContext<ThumbContext | null>(null);

// the thumb slides as a segmented control's (150ms) or a view's surface (200ms) does: motion.md
const SLIDE = {
  default: { duration: DURATION['duration-normal'], ease: EASE['ease-out'] },
  views: { duration: DURATION['duration-medium'], ease: EASE['ease-move'] },
} as const;

/**
 * An immediate choice from a short set: list/board, 12/24 hour, a calendar range, a page's views.
 * One item is always chosen, and its thumb slides to the item chosen next. Name the group with
 * `aria-label`.
 */
export const ToggleGroup = forwardRef<HTMLDivElement, ToggleGroupProps>(function ToggleGroup(
  {
    variant,
    size,
    value,
    defaultValue,
    onValueChange,
    thumbId,
    items,
    className,
    children,
    ...props
  },
  ref,
) {
  const ownId = useId();
  const id = thumbId ?? ownId;
  const [uncontrolled, setUncontrolled] = useState(defaultValue ?? items?.[0]?.value);
  const current = value ?? uncontrolled;
  const group = useRef<HTMLDivElement>(null);
  const groupRef = useMemo(() => mergeRefs(group, ref), [ref]);
  // views short of room scroll sideways (their CSS): keep the chosen one in view
  useLayoutEffect(() => {
    const element = group.current;
    if (variant !== 'views' || !element || element.scrollWidth <= element.clientWidth) return;
    element.querySelector<HTMLElement>('[data-pressed]')?.scrollIntoView(CHOSEN_INTO_VIEW);
  }, [variant, current]);
  return (
    <Thumb.Provider value={{ id, current, variant: variant ?? 'default' }}>
      <BaseToggleGroup<string>
        ref={groupRef}
        data-slot="toggle-group"
        data-variant={variant ?? 'default'}
        data-size={size ?? 'default'}
        value={current != null ? [current] : []}
        onValueChange={(next, details) => {
          // a segmented control never ends up with nothing chosen
          const chosen = next[0];
          if (chosen == null) return;
          if (value === undefined) setUncontrolled(chosen);
          onValueChange?.(chosen, details);
        }}
        className={mergeClassName(toggleGroupVariants({ variant, size }), className)}
        {...props}
      >
        {items?.map((item) => (
          <ToggleGroupItem
            key={item.value}
            value={item.value}
            icon={item.icon}
            iconColor={item.iconColor}
            count={item.count}
          >
            {item.label}
          </ToggleGroupItem>
        ))}
        {children}
      </BaseToggleGroup>
    </Thumb.Provider>
  );
});

export interface ToggleGroupItemProps extends Toggle.Props<string> {
  value: string;
  icon?: IconSource;
  iconColor?: string;
  count?: number;
}

/** One item of a `ToggleGroup`. Icon-only items are named by their `value` unless given an `aria-label`. */
export const ToggleGroupItem = forwardRef<HTMLButtonElement, ToggleGroupItemProps>(
  function ToggleGroupItem({ value, icon, iconColor, count, className, children, ...props }, ref) {
    const thumb = useContext(Thumb);
    const iconOnly = children == null || children === false;
    const chosen = thumb != null && thumb.current === value;
    return (
      <Toggle<string>
        ref={ref}
        data-slot="toggle-group-item"
        value={value}
        aria-label={iconOnly ? value : undefined}
        className={mergeClassName(cn(styles.item, iconOnly && styles.iconOnly), className)}
        {...props}
      >
        {chosen && (
          <m.span
            layoutId={thumb.id}
            className={styles.thumb}
            transition={SLIDE[thumb.variant]}
            aria-hidden
          />
        )}
        {renderIcon(icon, SIZE['icon-button'], iconColor)}
        {children != null && children !== false && <span className={styles.label}>{children}</span>}
        {count != null && <span className={styles.count}>{count}</span>}
      </Toggle>
    );
  },
);
