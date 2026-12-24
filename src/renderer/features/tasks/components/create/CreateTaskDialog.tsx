import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Time, More, Close } from '@renderer/components/ui/icons';
import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import {
  type SettablePriority,
  TaskPriority,
  TaskStatus,
  type ProjectSummary,
  type TaskSummary,
  type OriginalStart,
} from '@common/types';
import {
  Button,
  CreateDialogBody,
  CreateDialogContent,
  CreateDialogDescription,
  CreateDialogExpand,
  CreateDialogField,
  CreateDialogFieldList,
  CreateDialogFields,
  CreateDialogFooter,
  CreateDialogProperties,
  CreateDialogTitleInput,
  Dialog,
  DialogClose,
  DraftTaskList,
  DraftTaskRow,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EntityPill,
  Icon,
  IconButton,
  toast,
  useFormat,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import type { RichTextEditorHandle } from '@renderer/editor/RichTextEditor';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { defaultDueDate } from '@renderer/shared/lib/task-defaults';
import { fromDateString, toDateString } from '@common/dates';
import { DayPill, TimePill } from '@renderer/features/calendar/components/pickers';
import { onDay } from '@renderer/features/calendar/lib/planning';
import { DatePill, PriorityPill, ProjectPill, StatusPill } from '../menus/pickers';
import { TaskDraftComposer, TaskDraftMeta, type TaskDraft } from './TaskDraftComposer';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

/** Time scheduled for the task being made: a stretch of the calendar to work on it in. */
export interface ScheduledDraft {
  start: Date;
  end: Date;
}

/** how long "Schedule time" puts on the calendar at first: an hour, from the next one */
const SCHEDULED_MINUTES = 60;

function nextHour(now: Date): ScheduledDraft {
  const start = new Date(now);
  start.setHours(start.getHours() + 1, 0, 0, 0);
  return { start, end: new Date(start.getTime() + SCHEDULED_MINUTES * 60_000) };
}

/** Where the dialog was opened from, filling in its properties. */
export interface CreateTaskDefaults {
  /** ⌘K's "New task" with what was searched */
  title?: string;
  status?: TaskStatus;
  priority?: SettablePriority;
  /** null: no due date, over the setting's default */
  dueDate?: Date | null;
  projectId?: ProjectId | null;
  linkedEventId?: EventId;
  /** with `linkedEventId` of a series: the meeting's original start (an EventRef) */
  linkedEventOriginalStart?: OriginalStart;
  linkedNoteId?: NoteId;
  /** time to schedule for the task as it is made: the calendar's New, Scheduled task */
  scheduled?: ScheduledDraft;
}

export interface CreateTaskDialogProps extends ModalProps {
  /**
   * a subtask's dialog: "Subtask of" this task, whose project, link and due date it starts with
   * where the settings say a subtask takes them (`tasks.subtaskInheritanceRules`)
   */
  parent?: TaskSummary;
  defaults?: CreateTaskDefaults;
  /** the task was created: "Open" in its toast */
  onOpenTask?: (id: TaskId) => void;
}

/**
 * New task, or new subtask (Figma `7175:39512`, `7175:41654`): the title, a description, the
 * properties as pills (a subtask's parent, then status, priority, due date, project), then "…" for the start date, time scheduled on the calendar (a row under the pills:
 * its day, start and end, and a × that takes it off; there from the start when the calendar
 * opened the dialog) and subtasks typed ahead. Its defaults come from the
 * settings (`tasks.defaultPriority`, `tasks.defaultDueDate`) and from where it was opened. A
 * subtask starts with its parent's project and due date where `tasks.subtaskInheritanceRules` says it takes
 * them, each changed or cleared like any other; its link is left to core, which gives it the
 * parent's by the same setting. The due date is optional. ⌘↵ or Enter in the title creates it; with "Create more" on, the dialog stays
 * open, empty, for the next one, its scheduled time moved to follow the one just made.
 */
export function CreateTaskDialog({
  parent,
  defaults = {},
  onOpenTask,
  ...modal
}: CreateTaskDialogProps) {
  const settings = useQuery(trpc.settings.get.queryOptions()).data;
  const { now } = useFormat();
  // the current minute, for the hour Schedule time starts from
  const { now: minute } = useFormat('minute');
  const showError = useMutationErrorToast();
  const titleRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState(defaults.title ?? '');
  // the description's editor, read when the item is made
  const descriptionRef = useRef<RichTextEditorHandle>(null);
  const [status, setStatus] = useState(defaults.status ?? TaskStatus.NOT_STARTED);
  const [priority, setPriority] = useState<SettablePriority>(
    defaults.priority ?? settings?.tasks.defaultPriority ?? TaskPriority.LOW,
  );
  // a subtask's parent, read for what the subtask takes from it; its page or sheet, which opened
  // the dialog, has read it already
  const inherits = settings?.tasks.subtaskInheritanceRules;
  const parentTask = useQuery({
    ...trpc.tasks.get.queryOptions({ id: parent?.id as TaskId }),
    enabled: parent !== undefined,
  }).data;
  // the due date picked (null: none); until one is, where it was opened from says it, then a
  // subtask's parent (when it takes its due date), then the setting's default
  const [pickedDue, setPickedDue] = useState<{ date: Date | null } | null>(null);
  const [settingDue] = useState(() => defaultDueDate(settings?.tasks.defaultDueDate, now));
  const parentDue = parent && inherits?.dueDate ? parentTask?.dueDate : undefined;
  const dueDate = pickedDue
    ? pickedDue.date
    : defaults.dueDate !== undefined
      ? defaults.dueDate
      : parentDue
        ? fromDateString(parentDue)
        : settingDue;
  const setDueDate = (date: Date | null) => setPickedDue({ date });
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [showStart, setShowStart] = useState(false);
  // the project picked, as its pill draws it; until one is, the default's (`defaults.projectId`),
  // read on its own so the pill names it whatever its status
  const [picked, setPicked] = useState<{ project: ProjectSummary | null } | null>(null);
  const defaultProject = useQuery({
    ...trpc.projects.get.queryOptions({ id: defaults.projectId! }),
    enabled: !!defaults.projectId && picked === null,
  });
  // a subtask starts in its parent's project, when it takes it
  const parentProject = parent && inherits?.project ? (parentTask?.project ?? null) : null;
  const projectId = picked
    ? (picked.project?.id ?? null)
    : (defaults.projectId ?? parentProject?.id ?? null);
  const project = picked ? picked.project : (defaultProject.data ?? parentProject);
  const [scheduled, setScheduled] = useState<ScheduledDraft | null>(defaults.scheduled ?? null);
  const [subtasks, setSubtasks] = useState<TaskDraft[]>([]);
  // the subtasks' composer, which "…", Add subtasks opens at once
  const [composingSubtask, setComposingSubtask] = useState(false);
  const [createMore, setCreateMore] = useState(false);
  // laid out as a page (Expand), with room for the description
  const [expanded, setExpanded] = useState(false);
  // how many "Create more" has made: the description's editor is made anew for each next one
  const [made, setMade] = useState(0);
  const [saving, setSaving] = useState(false);

  const kind = parent ? 'subtask' : 'task';
  // core refuses time that ends before it starts
  const validTimes = !scheduled || scheduled.end.getTime() > scheduled.start.getTime();
  const canCreate = title.trim().length > 0 && validTimes && !saving;

  async function create() {
    if (!canCreate) return;
    setSaving(true);
    const fields = {
      title: title.trim(),
      description: descriptionRef.current?.markdown().trim() || undefined,
      status,
      priority,
      // the days picked, as core stores them
      dueDate: dueDate && toDateString(dueDate),
      startDate: startDate ? toDateString(startDate) : undefined,
    };
    try {
      const task = parent
        ? // the project as its pill shows it; the link is left out, so core gives it the parent's
          // where the setting says so
          await ipc.tasks.createSubtask.mutate({ parentTaskId: parent.id, ...fields, projectId })
        : await ipc.tasks.create.mutate({
            ...fields,
            projectId: projectId ?? undefined,
            linkedEventId: defaults.linkedEventId,
            linkedEventOriginalStart: defaults.linkedEventOriginalStart,
            linkedNoteId: defaults.linkedNoteId,
          });
      // The task is there once it is made, whatever becomes of its subtasks: one that can't be
      // added is said so, and the rest still are. Said as "couldn't create the task", with the
      // dialog left open, Create made the task a second time.
      let subtaskError: unknown = null;
      let notAdded = 0;
      for (const subtask of subtasks) {
        try {
          await ipc.tasks.createSubtask.mutate({ parentTaskId: task.id, ...subtask });
        } catch (error) {
          subtaskError = error;
          notAdded += 1;
        }
      }
      if (notAdded > 0) {
        showError(
          subtaskError,
          `The ${kind} was created, but ${notAdded === 1 ? 'a subtask' : `${notAdded} subtasks`} couldn’t be added`,
        );
      }
      if (scheduled) {
        try {
          await ipc.timeBlocks.create.mutate({
            taskId: task.id,
            startAt: scheduled.start,
            endAt: scheduled.end,
          });
        } catch (error) {
          // the task is there all the same: it is said, so it is not made a second time
          showError(error, `The ${kind} was created, but its time couldn’t be scheduled`);
        }
      }
      toast({
        tone: 'success',
        title: parent ? 'Subtask created' : 'Task created',
        description: task.title,
        action: onOpenTask && { label: 'Open', onClick: () => onOpenTask(task.id) },
      });
      if (createMore) {
        setTitle('');
        setMade((count) => count + 1);
        setSubtasks([]);
        // the next one's time follows this one's
        if (scheduled) {
          const length = scheduled.end.getTime() - scheduled.start.getTime();
          setScheduled({
            start: scheduled.end,
            end: new Date(scheduled.end.getTime() + length),
          });
        }
        titleRef.current?.focus();
      } else {
        modal.onOpenChange(false);
      }
    } catch (error) {
      showError(error, `Couldn’t create the ${kind}`);
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create();
  }

  // ⌘↵ anywhere in the dialog creates, but where the description took it (a table's next row)
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.defaultPrevented) {
      event.preventDefault();
      create();
    }
  }

  return (
    <Dialog {...modal}>
      <CreateDialogContent
        size={expanded ? 'document' : 'task'}
        aria-label={parent ? 'New subtask' : 'New task'}
        initialFocus={titleRef}
        onKeyDown={onKeyDown}
      >
        <CreateDialogExpand expanded={expanded} onExpandedChange={setExpanded} />
        {/* the form is the scope's element: the dialog's column, which the footer ends */}
        <KeyScope name="dialog" render={<form onSubmit={onSubmit} />}>
          <CreateDialogBody>
            <CreateDialogFields>
              <CreateDialogTitleInput
                ref={titleRef}
                placeholder={parent ? 'Subtask title' : 'Task title'}
                aria-label="Title"
                value={title}
                onChange={(event) => setTitle(event.currentTarget.value)}
              />
              {/* keyed by the tasks made: "Create more" starts the next with an empty one */}
              <CreateDialogDescription
                entityPill={WorkspaceEntityPill}
                key={made}
                // collapsed, a table's controls fit the dialog's narrow margins
                compact={!expanded}
                // expanded, it fills the page under the properties
                fill={expanded}
                ref={descriptionRef}
              />
            </CreateDialogFields>
            <CreateDialogProperties
              more={
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<IconButton size="sm" tone="muted" icon={More} label="More fields" />}
                  />
                  <DropdownMenuContent align="end" width="sm">
                    <DropdownMenuItem disabled={showStart} onClick={() => setShowStart(true)}>
                      Add start date
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={scheduled !== null}
                      onClick={() => setScheduled(nextHour(minute))}
                    >
                      Schedule time
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={composingSubtask}
                      onClick={() => setComposingSubtask(true)}
                    >
                      Add subtasks
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            >
              {parent && (
                <EntityPill
                  prefix="Subtask of"
                  entity={{ type: 'parent', title: parent.title, status: parent.status }}
                />
              )}
              <StatusPill value={status} onChange={setStatus} />
              <PriorityPill value={priority} onChange={setPriority} />
              {(showStart || startDate) && (
                <DatePill
                  value={startDate}
                  onChange={setStartDate}
                  placeholder="Start date"
                  prefix="Starts"
                />
              )}
              <DatePill value={dueDate} onChange={setDueDate} prefix="Due" />
              <ProjectPill value={project} onChange={(next) => setPicked({ project: next })} />
            </CreateDialogProperties>
            {scheduled && (
              <CreateDialogFieldList>
                <CreateDialogField icon={Time} label="Scheduled" data-testid="task-scheduled-time">
                  <DayPill
                    value={scheduled.start}
                    onChange={(day) => setScheduled(onDay(day, scheduled.start, scheduled.end))}
                  />
                  {/* a new start keeps the length, as an event's does */}
                  <TimePill
                    label="Start time"
                    value={scheduled.start}
                    onChange={(start) =>
                      setScheduled({
                        start,
                        end: new Date(
                          start.getTime() + scheduled.end.getTime() - scheduled.start.getTime(),
                        ),
                      })
                    }
                  />
                  <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
                  <TimePill
                    label="End time"
                    value={scheduled.end}
                    after={scheduled.start}
                    onChange={(end) => setScheduled({ start: scheduled.start, end })}
                  />
                  <span style={{ marginLeft: 'auto' }}>
                    <IconButton
                      size="sm"
                      tone="muted"
                      icon={Close}
                      label="Don’t schedule time"
                      onClick={() => setScheduled(null)}
                    />
                  </span>
                </CreateDialogField>
              </CreateDialogFieldList>
            )}
            {/* there while one is typed or drafted: closing the composer with none takes it away */}
            {(composingSubtask || subtasks.length > 0) && (
              <DraftTaskList
                label="Subtasks"
                count={subtasks.length}
                adder={
                  // the dialog's description is just above: a subtask's title, priority and date
                  <TaskDraftComposer
                    label="Add subtask"
                    placeholder="Subtask title"
                    description={false}
                    inDialog
                    open={composingSubtask}
                    onOpenChange={(open) => {
                      setComposingSubtask(open);
                      if (!open) titleRef.current?.focus();
                    }}
                    // each starts with this task's due date, where a subtask takes its parent's
                    defaults={{
                      dueDate:
                        dueDate && inherits?.dueDate !== false ? toDateString(dueDate) : null,
                    }}
                    onAdd={(draft) => setSubtasks((list) => [...list, draft])}
                  />
                }
              >
                {subtasks.map((draft, index) => (
                  <DraftTaskRow
                    key={`${index}:${draft.title}`}
                    title={draft.title}
                    meta={<TaskDraftMeta draft={draft} />}
                    onRemove={() => setSubtasks((list) => list.filter((_, i) => i !== index))}
                  />
                ))}
              </DraftTaskList>
            )}
          </CreateDialogBody>
          <CreateDialogFooter createMore={createMore} onCreateMoreChange={setCreateMore}>
            <DialogClose render={<Button type="button" />}>Cancel</DialogClose>
            <Button type="submit" variant="primary" keys="⌘↵" disabled={!canCreate}>
              {parent ? 'Create subtask' : 'Create task'}
            </Button>
          </CreateDialogFooter>
        </KeyScope>
      </CreateDialogContent>
    </Dialog>
  );
}
