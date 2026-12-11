import { useState, type ComponentProps, type ReactNode } from 'react';
import { Add, CalendarDate } from '@renderer/components/ui/icons';
import { fromDateString } from '@common/dates';
import type { TaskListItem, TaskSummary } from '@common/types';
import {
  DateRangePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuFilter,
  DropdownMenuTrigger,
  dueTone,
  EntityPill,
  Icon,
  NO_PROJECT,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PRIORITY_LABELS,
  PriorityIcon,
  PriorityMenu,
  ProjectGlyph,
  ProjectPickerItems,
  PropertyField,
  PropertyItem,
  PropertyList,
  resolveColor,
  StatusIcon,
  StatusMenu,
  TASK_STATUS_LABELS,
  useFormat,
  type DateRangeEnd,
  type DateRangeValue,
} from '@renderer/components';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { isSynced } from '../../api/queries';
import type { TaskActions } from '../../hooks/use-task-actions';
import { toPickerProject, useOpenProjects } from '../../hooks/use-project-options';
import { ScheduledPill } from './ScheduledPill';
import { TaskLinkPicker, TaskParentPicker, usePickerCandidates } from './TaskLinkPicker';
import {
  canLinkTask,
  LinkPill,
  PullRequestPill,
  useMakeSubtask,
  useSetTaskLink,
  type AddingProperty,
} from './TaskProperties';

export interface TaskPropertyListProps {
  /** as `tasks.get` reads it, with its project */
  task: TaskListItem;
  /** the task's parent, for a subtask */
  parent: TaskSummary | null;
  actions: TaskActions;
  /** a property being added from the page's "…" menu: its picker opens on its row */
  adding?: AddingProperty;
  onAddingChange?: (adding: AddingProperty) => void;
  /** the time scheduled the sheet was opened at, marked among its pills, with its Unschedule */
  scheduled?: ComponentProps<typeof ScheduledPill>['selected'];
  /** opens the linked event or note: the sheet's own, where it shows them */
  onOpenLink?: ComponentProps<typeof LinkPill>['onOpen'];
  className?: string;
}

/**
 * A task's properties as rows (`PropertyList`), as the task page's rail and the task's sheet draw
 * them, so the two read alike: Status, Priority, Start, Due and Project, each a value that opens its
 * picker (the same pickers as the row's pills and keys; the dates one range picker for both), then
 * the time scheduled, what it links to ("Add link" while nothing), its parent and its pull
 * request. A synced task's fields are its provider's, shown read-only; its links stay editable.
 */
export function TaskPropertyList({
  task,
  parent,
  actions,
  adding: addingProp,
  onAddingChange,
  scheduled,
  onOpenLink,
  className,
}: TaskPropertyListProps) {
  const { now, formatDate } = useFormat();
  const openEntity = useOpenEntity();
  const setLink = useSetTaskLink(task);
  const makeSubtask = useMakeSubtask(task);
  const [linking, setLinking] = useState(false);
  // the pickers (Link to, Make subtask of) open with their rows, never empty first
  usePickerCandidates(true);
  const synced = isSynced(task);
  const external = task.external ?? null;
  const trashed = task.archivedAt !== null;
  const tasks = [task];
  // the page's (its "…" menu opens a picker here), or the list's own (the sheet)
  const [ownAdding, setOwnAdding] = useState<AddingProperty>(null);
  const adding = onAddingChange ? (addingProp ?? null) : ownAdding;
  const setAdding = onAddingChange ?? setOwnAdding;
  const linked = task.linkedEventId !== null || task.linkedNoteId !== null;

  const statusValue = (
    <>
      <StatusIcon status={task.status} size={14} />
      {synced
        ? (external?.statusLabel ?? TASK_STATUS_LABELS[task.status])
        : TASK_STATUS_LABELS[task.status]}
    </>
  );
  const priorityValue = (
    <>
      <PriorityIcon priority={task.priority} size={14} />
      {synced
        ? (external?.priorityLabel ?? PRIORITY_LABELS[task.priority])
        : PRIORITY_LABELS[task.priority]}
    </>
  );
  const projectValue = task.project && (
    <>
      <ProjectGlyph color={resolveColor(task.project.color, 'blue') ?? 'blue'} />
      {task.project.title}
    </>
  );

  return (
    <PropertyList className={className}>
      {synced ? (
        <>
          <PropertyField label="Status">{statusValue}</PropertyField>
          <PropertyField label="Priority">{priorityValue}</PropertyField>
          {task.dueDate && (
            <PropertyField label="Due" tone={dueTone(task.status, task.dueDate, now)}>
              <Icon icon={CalendarDate} size={14} />
              {formatDate(task.dueDate)}
            </PropertyField>
          )}
          {projectValue && <PropertyField label="Project">{projectValue}</PropertyField>}
        </>
      ) : (
        <>
          <StatusMenu
            status={task.status}
            onStatusChange={(status) => actions.setStatus(tasks, status)}
            trigger={<PropertyItem label="Status">{statusValue}</PropertyItem>}
          />
          <PriorityMenu
            priority={task.priority}
            onPriorityChange={(priority) => actions.setPriority(tasks, priority)}
            trigger={<PropertyItem label="Priority">{priorityValue}</PropertyItem>}
          />
          <DatesItem task={task} end="start" actions={actions} />
          <DatesItem task={task} end="due" actions={actions} />
          <ProjectItem
            task={task}
            value={projectValue}
            onChange={(id) => actions.setProject(tasks, id)}
          />
        </>
      )}
      {/* its fields are its provider's; the time scheduled for it is DevBrain's */}
      {!trashed && (
        <PropertyField label="Scheduled">
          <ScheduledPill task={task} selected={scheduled} />
        </PropertyField>
      )}
      {linked ? (
        <PropertyField label="Link">
          <LinkPill task={task} onOpen={onOpenLink} />
        </PropertyField>
      ) : (
        canLinkTask(task) && (
          <TaskLinkPicker
            task={task}
            open={linking || adding === 'event'}
            onOpenChange={(open) => {
              setLinking(open);
              if (!open && adding === 'event') setAdding(null);
            }}
            trigger={
              <PropertyItem label="Link" empty>
                <Icon icon={Add} size={14} />
                Add link
              </PropertyItem>
            }
            onPick={(link) => {
              setLinking(false);
              setAdding(null);
              setLink(link);
            }}
          />
        )
      )}
      {parent ? (
        <PropertyField label="Parent">
          <EntityPill
            interactive
            entity={{ type: 'parent', title: parent.title, status: parent.status }}
            onClick={() => openEntity({ id: parent.id })}
          />
        </PropertyField>
      ) : (
        adding === 'parent' && (
          <TaskParentPicker
            taskId={task.id}
            open
            onOpenChange={(open) => !open && setAdding(null)}
            trigger={
              <PropertyItem label="Parent" empty>
                Choose a parent task
              </PropertyItem>
            }
            onPick={(parentId) => {
              setAdding(null);
              makeSubtask(parentId);
            }}
          />
        )
      )}
      {task.pullRequestUrl || adding === 'pull-request' ? (
        <PropertyField label="Pull request">
          <PullRequestPill
            key={task.pullRequestUrl ?? ''}
            task={task}
            readOnly={synced}
            editing={adding === 'pull-request'}
            onEditingChange={(editing) => setAdding(editing ? 'pull-request' : null)}
          />
        </PropertyField>
      ) : (
        !synced && (
          <PropertyItem label="Pull request" empty onClick={() => setAdding('pull-request')}>
            <Icon icon={Add} size={14} />
            Add pull request
          </PropertyItem>
        )
      )}
    </PropertyList>
  );
}

const day = (date: TaskListItem['dueDate']) => (date ? fromDateString(date) : undefined);

/**
 * The start or due date as a row, opening the one range picker for both, on that end: the
 * current range on its band and how long it is in its foot. Apply saves both; Clear removes both.
 */
function DatesItem({
  task,
  end,
  actions,
}: {
  task: TaskListItem;
  end: DateRangeEnd;
  actions: TaskActions;
}) {
  const { now, formatDate } = useFormat();
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<DateRangeValue | undefined>();
  const [active, setActive] = useState<DateRangeEnd>(end);
  const date = end === 'start' ? task.startDate : task.dueDate;
  const label = end === 'start' ? 'Start' : 'Due';
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          // the range as it is, on the end this row is
          setRange({ from: day(task.startDate), to: day(task.dueDate) });
          setActive(end);
        }
      }}
    >
      <PopoverTrigger
        render={
          <PropertyItem
            label={label}
            empty={!date}
            // the due date's tone, as every due date shows it; the start has none
            tone={end === 'due' ? dueTone(task.status, task.dueDate, now) : undefined}
          >
            <Icon icon={CalendarDate} size={14} />
            {date ? formatDate(date) : end === 'start' ? 'Add start date' : 'Add due date'}
          </PropertyItem>
        }
      />
      <PopoverContent size="auto" align="end">
        <DateRangePicker
          today={now}
          value={range}
          onChange={setRange}
          active={active}
          onActiveChange={setActive}
          onClear={() => {
            actions.setStartDate(task, null);
            actions.setDueDate([task], null);
            setOpen(false);
          }}
          onCancel={() => setOpen(false)}
          onApply={() => {
            actions.setStartDate(task, range?.from ?? null);
            actions.setDueDate([task], range?.to ?? null);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The project as a row, opening the project picker ("Add to project" while there is none). */
function ProjectItem({
  task,
  value,
  onChange,
}: {
  task: TaskListItem;
  value: ReactNode;
  onChange: (projectId: TaskListItem['projectId']) => void;
}) {
  const [open, setOpen] = useState(false);
  const projects = useOpenProjects();
  return (
    <DropdownMenuFilter autoHighlight>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <PropertyItem label="Project" empty={!task.project}>
              {value || 'Add to project'}
            </PropertyItem>
          }
        />
        <DropdownMenuContent width="lg" align="start">
          <ProjectPickerItems
            projects={projects.map(toPickerProject)}
            value={task.project?.id ?? NO_PROJECT}
            onValueChange={(id) => {
              onChange(projects.find((project) => project.id === id)?.id ?? null);
              setOpen(false);
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </DropdownMenuFilter>
  );
}
