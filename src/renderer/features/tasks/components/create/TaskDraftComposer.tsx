import { useState } from 'react';
import { fromDateString, toDateString } from '@common/dates';
import { TaskPriority, type DateString, type SettablePriority } from '@common/types';
import { PriorityIcon, TaskComposer, TaskComposerTrigger, useFormat } from '@renderer/components';
import { DatePill, PriorityPill } from '../menus/pickers';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

/** A task typed into a `TaskDraftComposer`: added at once (a task page) or drafted (a dialog). */
export interface TaskDraft {
  title: string;
  description?: string;
  priority: SettablePriority;
  /** null: no due date */
  dueDate: DateString | null;
}

export interface TaskDraftComposerProps {
  /** the trigger and the primary button: "Add subtask", "Add task" */
  label: string;
  /** the title's placeholder: "Subtask title" */
  placeholder: string;
  /** what a new one starts with, each time the composer opens: core's low priority, a due date */
  defaults?: { priority?: SettablePriority; dueDate?: DateString | null };
  /** a description in the rich text editor, as the task's page and dialog write it; `true` by default */
  description?: boolean;
  /** in a create dialog: its add button `default`, the dialog's Create being its primary */
  inDialog?: boolean;
  /** whether the composer is open, when the parent holds it (New task's "…" opens it too) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onAdd: (draft: TaskDraft) => void;
}

/**
 * "+ Add subtask" ending a list, opening a `TaskComposer` with the new task's priority and due date
 * as pills that open their pickers. They keep what was picked for the next one while it stays
 * open, and start again from `defaults` when it opens.
 */
export function TaskDraftComposer({
  label,
  open: controlledOpen,
  onOpenChange,
  ...composer
}: TaskDraftComposerProps) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };

  if (!open) {
    return <TaskComposerTrigger onClick={() => setOpen(true)}>{label}</TaskComposerTrigger>;
  }
  return <OpenComposer label={label} onClose={() => setOpen(false)} {...composer} />;
}

/** The composer while it is open: mounted each time it opens, so its picks start from `defaults`. */
function OpenComposer({
  label,
  placeholder,
  defaults = {},
  description = true,
  inDialog = false,
  onAdd,
  onClose,
}: Omit<TaskDraftComposerProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const [priority, setPriority] = useState<SettablePriority>(defaults.priority ?? TaskPriority.LOW);
  const [dueDate, setDueDate] = useState<Date | null>(
    defaults.dueDate ? fromDateString(defaults.dueDate) : null,
  );

  return (
    <TaskComposer
      entityPill={WorkspaceEntityPill}
      placeholder={placeholder}
      submitLabel={label}
      description={description}
      submitVariant={inDialog ? 'default' : 'primary'}
      pills={
        <>
          <PriorityPill value={priority} onChange={setPriority} />
          <DatePill value={dueDate} onChange={setDueDate} />
        </>
      }
      onSubmit={({ title, description }) => {
        onAdd({ title, description, priority, dueDate: dueDate ? toDateString(dueDate) : null });
      }}
      onCancel={onClose}
    />
  );
}

/**
 * What was picked for a drafted task, for its `DraftTaskRow`'s `meta`: its priority glyph when it
 * isn't core's low, then its due date.
 */
export function TaskDraftMeta({ draft }: { draft: TaskDraft }) {
  const { formatDate } = useFormat();
  return (
    <>
      {draft.priority !== TaskPriority.LOW && <PriorityIcon priority={draft.priority} size={14} />}
      {draft.dueDate && <span>{formatDate(draft.dueDate)}</span>}
    </>
  );
}
