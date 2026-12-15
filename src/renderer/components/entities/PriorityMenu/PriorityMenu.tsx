import type { ReactElement } from 'react';
import { DropdownMenu, DropdownMenuTrigger } from '../../ui/DropdownMenu';
import { PriorityIcon } from '../PriorityIcon';
import {
  usePickerOpen,
  ValueMenuContent,
  type ValueMenuContentProps,
  type ValueMenuOption,
} from '../StatusMenu';
import { type SettablePriority, TaskPriority } from '@common/types';
import { PRIORITIES, PRIORITY_LABELS } from '../../types';

// ⇧1, ⇧2, ⇧3 arrive as the shifted characters on a US layout
const SHIFTED = ['!', '@', '#'];

const PRIORITY_OPTIONS: ValueMenuOption<SettablePriority>[] = PRIORITIES.map((priority, index) => ({
  value: priority,
  label: PRIORITY_LABELS[priority],
  icon: <PriorityIcon priority={priority} decorative />,
  key: SHIFTED[index],
  shortcut: `⇧${index + 1}`,
}));

export interface PriorityMenuContentProps extends Omit<
  ValueMenuContentProps<SettablePriority>,
  'label' | 'options' | 'value'
> {
  /** the task's priority; the matching item is checked at its end (none for `NONE`) */
  priority: TaskPriority | undefined;
}

/**
 * The priority menu's popup: a "Priority" label, then High, Medium and Low with their
 * `PriorityIcon`s. The current priority is ticked; the others show ⇧1, ⇧2, ⇧3. No priority
 * (`NONE`, which only sync sets) is never offered, and ticks nothing.
 */
export function PriorityMenuContent({ priority, ...props }: PriorityMenuContentProps) {
  const value = priority === TaskPriority.NONE ? undefined : priority;
  return <ValueMenuContent label="Priority" options={PRIORITY_OPTIONS} value={value} {...props} />;
}

export interface PriorityMenuProps {
  priority: TaskPriority | undefined;
  onPriorityChange?: (priority: SettablePriority) => void;
  /** the element that opens the menu: a priority badge or icon button */
  trigger: ReactElement;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: PriorityMenuContentProps['side'];
  align?: PriorityMenuContentProps['align'];
}

/** A priority trigger and the menu it opens; picking (or ⇧1–⇧3) sets it and closes the menu. */
export function PriorityMenu({
  priority,
  onPriorityChange,
  trigger,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  side,
  align,
}: PriorityMenuProps) {
  const [open, setOpen] = usePickerOpen(openProp, defaultOpen, onOpenChange);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger render={trigger} />
      <PriorityMenuContent
        priority={priority}
        side={side}
        align={align}
        onPick={(picked) => {
          onPriorityChange?.(picked);
          setOpen(false);
        }}
      />
    </DropdownMenu>
  );
}
