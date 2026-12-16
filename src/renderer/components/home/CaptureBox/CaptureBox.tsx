import {
  forwardRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Calendar, Tasks, Time, Notes, Flag, Projects, Duration } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Badge, type BadgeProps } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ToggleGroup } from '../../ui/ToggleGroup';
import styles from './CaptureBox.module.css';

export type CaptureKind = 'task' | 'note' | 'event';

const KINDS = [
  { value: 'task', label: 'Task', icon: Tasks },
  { value: 'note', label: 'Note', icon: Notes },
  { value: 'event', label: 'Event', icon: Calendar },
];

const PLACEHOLDERS: Record<CaptureKind, string> = {
  task: 'What needs doing?',
  note: 'What’s it about?',
  event: 'What’s happening?',
};

/**
 * One of the box's detail pickers: an outline pill (`Badge interactive`) that opens its picker;
 * `muted` while its property is unset ("No project").
 */
export const CaptureBoxPicker = forwardRef<HTMLElement, BadgeProps>(
  function CaptureBoxPicker(props, ref) {
    return <Badge ref={ref} variant="outline" interactive {...props} />;
  },
);

/** The pickers a kind starts with, before anything is typed or picked. */
function DefaultPickers({ kind }: { kind: CaptureKind }) {
  if (kind === 'event') {
    return (
      <>
        <CaptureBoxPicker icon={Calendar}>Calendar</CaptureBoxPicker>
        <CaptureBoxPicker icon={Time}>Time</CaptureBoxPicker>
        <CaptureBoxPicker icon={Duration}>30 min</CaptureBoxPicker>
      </>
    );
  }
  return (
    <>
      <CaptureBoxPicker icon={Projects} muted>
        No project
      </CaptureBoxPicker>
      {kind === 'task' && (
        <>
          <CaptureBoxPicker icon={Calendar}>Today</CaptureBoxPicker>
          <CaptureBoxPicker icon={Flag} muted>
            Priority
          </CaptureBoxPicker>
        </>
      )}
    </>
  );
}

export interface CaptureBoxProps extends Omit<ComponentPropsWithoutRef<'div'>, 'onSubmit'> {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** what the box creates */
  kind?: CaptureKind;
  defaultKind?: CaptureKind;
  onKindChange?: (kind: CaptureKind) => void;
  /** Enter with text, or the Add button: create the task, note or event; the field clears */
  onSubmit?: (value: string, kind: CaptureKind) => void;
  /** the field's placeholder (by kind: "What needs doing?") */
  placeholder?: string;
  /**
   * the pill pickers under the field (`CaptureBoxPicker`s): project, due date and priority
   * for a task, calendar, time and length for an event. Defaults to the kind's empty pickers.
   */
  pickers?: ReactNode;
  /** the primary button's label, with Enter (↵) after it (by kind: "Add task", "Add note", "Add event") */
  submitLabel?: string;
  /** the one-line tip under the box */
  tip?: ReactNode;
}

/**
 * Home's composer: what to add (Task, Note, Event, as views), a free-text field, the kind's
 * pickers as pills and the Add button, the page's one primary. A panel of glass over the time of
 * day's light. It holds the slot an AI prompt will take later, at the same size. The caller reads
 * the text (a date, a time) and passes the pickers it filled.
 */
export const CaptureBox = forwardRef<HTMLDivElement, CaptureBoxProps>(function CaptureBox(
  {
    value: valueProp,
    defaultValue = '',
    onValueChange,
    kind: kindProp,
    defaultKind = 'task',
    onKindChange,
    onSubmit,
    placeholder,
    pickers,
    submitLabel,
    tip,
    className,
    ...props
  },
  ref,
) {
  const [ownValue, setOwnValue] = useState(defaultValue);
  const [ownKind, setOwnKind] = useState<CaptureKind>(defaultKind);
  const value = valueProp ?? ownValue;
  const kind = kindProp ?? ownKind;
  const setValue = (next: string) => {
    setOwnValue(next);
    onValueChange?.(next);
  };
  const submit = () => {
    if (!value.trim()) return;
    onSubmit?.(value.trim(), kind);
    setValue('');
  };
  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };
  return (
    <div ref={ref} className={cn(styles.root, className)} {...props}>
      <div className={styles.box}>
        <div className={styles.top}>
          <ToggleGroup
            variant="views"
            aria-label="Create"
            items={KINDS}
            value={kind}
            onValueChange={(next) => {
              setOwnKind(next as CaptureKind);
              onKindChange?.(next as CaptureKind);
            }}
          />
        </div>
        <div className={styles.field}>
          <input
            className={styles.input}
            value={value}
            placeholder={placeholder ?? PLACEHOLDERS[kind]}
            aria-label={`New ${kind}`}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={handleKey}
          />
        </div>
        <div className={styles.details}>
          <div className={styles.pickers}>{pickers ?? <DefaultPickers kind={kind} />}</div>
          <Button variant="primary" keys="↵" onClick={submit}>
            {submitLabel ?? `Add ${kind}`}
          </Button>
        </div>
      </div>
      {tip != null && <p className={styles.tip}>{tip}</p>}
    </div>
  );
});
