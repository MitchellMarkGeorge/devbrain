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
  onAdd: (draft: TaskDraft) => void;
  /** a class for the trigger alone: a list whose rows hang past the column hangs it with them */
  triggerClassName?: string;
}

/**
 * "+ Add subtask" ending a list, opening a `TaskComposer` with the new task's priority and due date
 * as pills that open their pickers. They keep what was picked for the next one while it stays
 * open, and start again from `defaults` when it opens.
 */
export function TaskDraftComposer({
  label,
  placeholder,
  defaults = {},
  description = true,
  inDialog = false,
  onAdd,
  triggerClassName,
}: TaskDraftComposerProps) {
  const [open, setOpen] = useState(false);
  const [priority, setPriority] = useState<SettablePriority>(TaskPriority.LOW);
  const [dueDate, setDueDate] = useState<Date | null>(null);

  if (!open) {
    return (
      <TaskComposerTrigger
        className={triggerClassName}
        onClick={() => {
          setPriority(defaults.priority ?? TaskPriority.LOW);
          setDueDate(defaults.dueDate ? fromDateString(defaults.dueDate) : null);
          setOpen(true);
        }}
      >
        {label}
      </TaskComposerTrigger>
    );
  }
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
      onCancel={() => setOpen(false)}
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
