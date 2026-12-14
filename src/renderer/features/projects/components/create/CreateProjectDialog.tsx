import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ProjectId } from '@common/ids';
import { toDateString } from '@common/dates';
import { ProjectStatus } from '@common/types';
import {
  Button,
  CreateDialogBody,
  CreateDialogContent,
  CreateDialogDescription,
  CreateDialogFooter,
  CreateDialogProperties,
  CreateDialogTitleInput,
  Dialog,
  DialogClose,
  DraftTaskList,
  DraftTaskRow,
  toast,
} from '@renderer/components';
import { ipc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import type { RichTextEditorHandle } from '@renderer/editor/RichTextEditor';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { SWATCH_HEX } from '@renderer/shared/lib/workspace/colors';
import { DatePill } from '@renderer/features/tasks/components/menus/pickers';
import {
  TaskDraftComposer,
  TaskDraftMeta,
  type TaskDraft,
} from '@renderer/features/tasks/components/create/TaskDraftComposer';
import { ProjectColourTile } from '../colour';
import { ProjectStatusPill } from '../ProjectStatusPill';
import styles from './CreateProjectDialog.module.css';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

export interface CreateProjectDialogProps extends ModalProps {
  /** the project was created: the caller opens it */
  onCreated?: (id: ProjectId) => void;
}

/**
 * New project, laid out as the project's Overview is: a page to write. Its tile (the colour), the
 * name, the properties as pills (status, start and due dates), then the description in the rich
 * text editor, filling the dialog ("a project brief, or ideas"), and its first tasks typed ahead in
 * a `DraftTaskList` under it. One `projects.create` creates the project and its tasks together
 * (C4). ⌘↵, or Enter in the name, creates it, then the project opens.
 */
export function CreateProjectDialog({ onCreated, ...modal }: CreateProjectDialogProps) {
  const showError = useMutationErrorToast();
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  // the description's editor, read when the item is made
  const descriptionRef = useRef<RichTextEditorHandle>(null);
  const [status, setStatus] = useState(ProjectStatus.NOT_STARTED);
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [color, setColor] = useState(SWATCH_HEX.blue);
  const [tasks, setTasks] = useState<TaskDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const canCreate = title.trim().length > 0 && !saving;

  async function create() {
    if (!canCreate) return;
    setSaving(true);
    try {
      const project = await ipc.projects.create.mutate({
        title: title.trim(),
        description: descriptionRef.current?.markdown().trim() || undefined,
        status,
        // the days picked, as core stores them
        startDate: startDate ? toDateString(startDate) : undefined,
        dueDate: dueDate && toDateString(dueDate),
        color,
        tasks,
      });
      toast({ tone: 'success', title: 'Project created', description: project.title });
      modal.onOpenChange(false);
      onCreated?.(project.id);
    } catch (error) {
      showError(error, 'Couldn’t create the project');
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create();
  }

  // ⌘↵ anywhere in the dialog creates, but where the editor took it (a table's next row)
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.defaultPrevented) {
      event.preventDefault();
      create();
    }
  }

  return (
    <Dialog {...modal}>
      <CreateDialogContent
        size="document"
        aria-label="New project"
        initialFocus={titleRef}
        onKeyDown={onKeyDown}
      >
        {/* the form is the scope's element: the dialog's column, which the footer ends */}
        <KeyScope name="dialog" render={<form onSubmit={onSubmit} />}>
          <CreateDialogBody className={styles.body}>
            <div className={styles.tile}>
              <ProjectColourTile color={color} onChange={setColor} />
            </div>
            <CreateDialogTitleInput
              ref={titleRef}
              placeholder="Project name"
              aria-label="Name"
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
            <CreateDialogProperties className={styles.properties}>
              <ProjectStatusPill status={status} onChange={setStatus} />
              <DatePill
                value={startDate}
                onChange={setStartDate}
                placeholder="Start date"
                prefix="Starts"
              />
              <DatePill value={dueDate} onChange={setDueDate} prefix="Due" />
            </CreateDialogProperties>
            <CreateDialogDescription
              entityPill={WorkspaceEntityPill}
              className={styles.description}
              fill
              placeholder="Write a description, a project brief, or collect ideas…"
              ref={descriptionRef}
            />
            <DraftTaskList
              className={styles.tasks}
              label="Tasks"
              count={tasks.length}
              adder={
                // the project's brief is just above: a task's title, priority and date
                <TaskDraftComposer
                  label="Add task"
                  placeholder="Task title"
                  description={false}
                  inDialog
                  onAdd={(draft) => setTasks((list) => [...list, draft])}
                />
              }
            >
              {tasks.map((draft, index) => (
                <DraftTaskRow
                  key={`${index}:${draft.title}`}
                  title={draft.title}
                  meta={<TaskDraftMeta draft={draft} />}
                  onRemove={() => setTasks((list) => list.filter((_, i) => i !== index))}
                />
              ))}
            </DraftTaskList>
          </CreateDialogBody>
          <CreateDialogFooter>
            <DialogClose render={<Button type="button" />}>Cancel</DialogClose>
            <Button type="submit" variant="primary" keys="⌘↵" disabled={!canCreate}>
              Create project
            </Button>
          </CreateDialogFooter>
        </KeyScope>
      </CreateDialogContent>
    </Dialog>
  );
}
