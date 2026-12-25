import { useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from '../Button';
import { Radio, RadioGroup } from '../Radio';
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  type DialogFinalFocus,
} from '../Dialog';
import { Field } from '../Field';
import { Input } from '../Input';
import styles from './ConfirmDialog.module.css';

/** its body's layout and its action's tint, for a dialog laid out as it is (the calendar's ScopeDialog) */
export { styles as confirmDialogStyles };

export interface ConfirmDialogProps {
  /** a question naming the thing: "Delete task forever?", "Disconnect Linear?" */
  title: ReactNode;
  /** what happens, to it and to what links to it */
  description: ReactNode;
  /** adds "This can't be undone." under the description */
  irreversible?: boolean;
  /** the action's label, repeating what opened the dialog: "Delete forever", "Disconnect" */
  actionLabel: ReactNode;
  /**
   * `destructive` (the default) for what loses something: the destructive button, tinted at rest,
   * and Enter doesn't confirm. `primary` for an action that loses nothing (Restore, Convert, Move
   * to trash): the primary button with ↵, which Enter presses
   */
  tone?: 'destructive' | 'primary';
  onConfirm?: () => void;
  /** keeps the action disabled (an option still to choose) */
  actionDisabled?: boolean;
  cancelLabel?: ReactNode;
  /**
   * a name to type before the action enables ("SurveyMonkey"): adds the "Type “…” to confirm"
   * field
   */
  confirmText?: string;
  /** more of the body, under the header: a `ConfirmDialogChoices` or `ConfirmDialogItems` */
  children?: ReactNode;
  /** the element that opens it; leave it out and control `open` */
  trigger?: ReactElement;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** once the opening or closing animation has finished (`useModals` removes the dialog then) */
  onOpenChangeComplete?: (open: boolean) => void;
  /** where focus goes when it closes; see `Dialog` */
  finalFocus?: DialogFinalFocus;
}

/**
 * A confirmation (an `AlertDialog`: no ×, it closes through its buttons or Esc): a title, the
 * consequence, "This can't be undone." when it can't, optional choices or a name to type, then
 * Cancel and the action at the end of the last row: the destructive button, tinted at rest, or for
 * an action that loses nothing (`tone="primary"`) the primary one, which Enter presses.
 */
export function ConfirmDialog({
  title,
  description,
  irreversible,
  actionLabel,
  tone = 'destructive',
  onConfirm,
  actionDisabled,
  cancelLabel = 'Cancel',
  confirmText,
  children,
  trigger,
  open,
  defaultOpen,
  onOpenChange,
  onOpenChangeComplete,
  finalFocus,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  const mismatch = confirmText != null && typed !== confirmText;
  const action = useRef<HTMLButtonElement>(null);
  const primary = tone === 'primary';
  // a primary confirmation opens with focus on its action and takes Enter wherever focus is
  // (but on Cancel, or in a field), as a dialog's primary does; a destructive one opens on Cancel
  // and never fires from a key pressed by habit
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!primary || event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    // Cancel, or a field, keeps Enter; on the action itself it is pressed here rather than left to
    // the button, whose own Enter the app's key handling can swallow (preventDefault here also
    // stops the button's, so it never fires twice)
    const target = event.target as HTMLElement;
    const other = target.closest('button, input, textarea');
    if (other && other !== action.current) return;
    event.preventDefault();
    action.current?.click();
  };
  return (
    <AlertDialog
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={(next) => {
        if (!next) setTyped('');
        onOpenChange?.(next);
      }}
      onOpenChangeComplete={onOpenChangeComplete}
      finalFocus={finalFocus}
    >
      {trigger && <AlertDialogTrigger render={trigger} />}
      <AlertDialogContent onKeyDown={onKeyDown} initialFocus={primary ? action : undefined}>
        <div className={styles.body}>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription render={<div />} className={styles.description}>
              <p>{description}</p>
              {irreversible && <p>This can't be undone.</p>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {children}
          {confirmText != null && (
            <Field label={`Type “${confirmText}” to confirm`} className={styles.field}>
              <Input
                value={typed}
                onChange={(event) => setTyped(event.currentTarget.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>{cancelLabel}</AlertDialogClose>
          <AlertDialogClose
            ref={action}
            render={
              primary ? (
                <Button variant="primary" keys="↵" />
              ) : (
                <Button variant="destructive" className={styles.action} />
              )
            }
            disabled={actionDisabled || mismatch}
            onClick={onConfirm}
          >
            {actionLabel}
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface ConfirmDialogChoice<Value extends string> {
  value: Value;
  label: ReactNode;
  /** what this choice does, counted: "Deletes 6 tasks and 1 project." */
  description?: ReactNode;
}

export interface ConfirmDialogChoicesProps<Value extends string> {
  /** the question over the cards ("Synced items") */
  label: ReactNode;
  choices: readonly ConfirmDialogChoice<Value>[];
  value?: Value;
  defaultValue?: Value;
  onValueChange?: (value: Value) => void;
  className?: string;
}

/**
 * The choice a confirmation asks for (what happens to synced items on disconnect): a label over
 * radio cards, each with a 14px name and a 12px consequence. The chosen card takes the `ring`
 * outline.
 */
export function ConfirmDialogChoices<Value extends string>({
  label,
  choices,
  value,
  defaultValue,
  onValueChange,
  className,
}: ConfirmDialogChoicesProps<Value>) {
  return (
    <div className={cn(styles.choices, className)}>
      <div className={styles.choicesLabel}>{label}</div>
      <RadioGroup
        value={value}
        defaultValue={defaultValue}
        onValueChange={(next) => onValueChange?.(next as Value)}
        className={styles.cards}
        aria-label={typeof label === 'string' ? label : undefined}
      >
        {choices.map((choice) => (
          <label key={choice.value} className={styles.card}>
            <Radio value={choice.value} />
            <span className={styles.cardText}>
              <span className={styles.cardLabel}>{choice.label}</span>
              {choice.description != null && (
                <span className={styles.cardDescription}>{choice.description}</span>
              )}
            </span>
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

export interface ConfirmDialogItem {
  /** stable across renders: the row's id */
  key: string;
  /** a 16px glyph saying what kind of thing it is (a task's status, a note) */
  icon: ReactNode;
  label: ReactNode;
}

export interface ConfirmDialogItemsProps {
  /** what happens to them, counted: "Also moves 3 subtasks and 1 note" */
  label: ReactNode;
  items: readonly ConfirmDialogItem[];
  /** rows shown before "and 4 more" (6) */
  max?: number;
  className?: string;
}

/**
 * The other things a confirmation's action reaches (a task's subtasks and notes, moved to the
 * trash with it): a label over a list of rows, each a 16px icon and a one-line title, the first
 * `max` of them, then "and N more".
 */
export function ConfirmDialogItems({ label, items, max = 6, className }: ConfirmDialogItemsProps) {
  const shown = items.slice(0, max);
  const more = items.length - shown.length;
  return (
    <div className={cn(styles.choices, className)}>
      <div className={styles.choicesLabel}>{label}</div>
      <ul className={styles.items}>
        {shown.map((item) => (
          <li key={item.key} className={styles.item}>
            <span className={styles.itemIcon}>{item.icon}</span>
            <span className={styles.itemLabel}>{item.label}</span>
          </li>
        ))}
        {more > 0 && <li className={styles.more}>and {more} more</li>}
      </ul>
    </div>
  );
}
