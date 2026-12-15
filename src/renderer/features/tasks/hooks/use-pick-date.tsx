import { DatePicker, Popover, PopoverContent, useFormat } from '@renderer/components';
import { useModals } from '@renderer/app/modals';

export interface PickDateOptions {
  /** the popover's name: "Due date", "Start date" */
  label: string;
  /** the date set now, chosen in the month */
  value?: Date | null;
  /** the date picked, or null from "Clear" */
  onPick: (date: Date | null) => void;
}

/**
 * Opens the date picker beside where a menu was: a date submenu's "Pick a date…". The menu closes
 * as its item is clicked, so the picker is shown with `useModals` and placed at the item's box as
 * it was then. Returns the function that opens it, given the item clicked.
 */
export function usePickDate() {
  const modals = useModals();
  const { now } = useFormat();
  return (from: Element, { label, value, onPick }: PickDateOptions) => {
    const box = from.getBoundingClientRect();
    const anchor = { getBoundingClientRect: () => box };
    modals.open((props) => {
      const pick = (date: Date | null) => {
        onPick(date);
        props.onOpenChange(false);
      };
      return (
        <Popover
          open={props.open}
          onOpenChange={props.onOpenChange}
          onOpenChangeComplete={props.onOpenChangeComplete}
        >
          <PopoverContent
            size="auto"
            anchor={anchor}
            aria-label={label}
            finalFocus={props.finalFocus}
          >
            <DatePicker
              value={value ?? undefined}
              today={now}
              onChange={(date) => pick(date ?? null)}
              onClear={value ? () => pick(null) : undefined}
            />
          </PopoverContent>
        </Popover>
      );
    });
  };
}
