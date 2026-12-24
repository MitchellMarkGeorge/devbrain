import type { ReactNode } from 'react';
import {
  Calendar,
  CalendarDate,
  ChevronsDownUp,
  Priority,
  ChevronsUpDown,
  Circle,
  None,
  ParentTask,
  Projects,
  Open,
  Favorite,
  Delete,
} from '@renderer/components/ui/icons';
import type { ProjectId } from '@common/ids';
import { fromDateString } from '@common/dates';
import type {
  SettablePriority,
  SubtaskListItem,
  TaskListItem,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import {
  DatePicker,
  DropdownMenuItem,
  DropdownMenuPanel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  NO_PROJECT,
  pickerQuickPicks,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PriorityMenuContent,
  ProjectPickerItems,
  quickPickDay,
  SelectionBarAction,
  StatusMenuContent,
  useFormat,
} from '@renderer/components';
import { useCommandShortcut, type ListPicker } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { toPickerProject, useProjectChoices } from '../../hooks/use-project-options';
import { useSetTaskLink } from '../../hooks/use-task-link';
import { TaskLinkSubmenu } from '../detail/TaskLinkPicker';
import { isSynced } from '../../api/queries';
import type { TaskActions } from '../../hooks/use-task-actions';
import { PickerSearchFilter } from '@renderer/features/search/components/picker-search';

// The tasks pages' menus (Figma 7175:24999), built from DropdownMenu parts: the row's right-click
// menu, and the submenus the selection bar shares with it. They work in a DropdownMenu and a
// ContextMenu alike (a context menu's parts are the dropdown's).

/** Status › */
export function StatusSubmenu({
  status,
  disabled,
  onPick,
}: {
  status: TaskStatus | undefined;
  disabled?: boolean;
  onPick: (status: TaskStatus) => void;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger icon={Circle} disabled={disabled}>
        Status
      </DropdownMenuSubTrigger>
      <StatusMenuContent submenu status={status ?? (0 as TaskStatus)} onPick={onPick} />
    </DropdownMenuSub>
  );
}

/** Priority › */
export function PrioritySubmenu({
  priority,
  disabled,
  onPick,
}: {
  priority: TaskPriority | undefined;
  disabled?: boolean;
  onPick: (priority: SettablePriority) => void;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger icon={Priority} disabled={disabled}>
        Priority
      </DropdownMenuSubTrigger>
      <PriorityMenuContent submenu priority={priority} onPick={onPick} />
    </DropdownMenuSub>
  );
}

/**
 * A date submenu's items: the date picker's quick picks (Today, Tomorrow, This weekend, Next week),
 * each with the day it lands on; "Pick a date… ›", a submenu holding the date picker itself (its
 * typed date and its month; the quick picks are the items above it); and "No date".
 */
export function DateItems({
  label,
  value,
  onPick,
}: {
  /** what is being set, naming the picker "Pick a date…" opens: "Due date", "Start date" */
  label: string;
  /** the date set now, chosen in the picker's month */
  value?: Date | null;
  onPick: (date: Date | null) => void;
}) {
  const { now } = useFormat();
  return (
    <>
      {pickerQuickPicks(now).map((pick) => (
        <DropdownMenuItem
          key={pick.date.toISOString()}
          icon={pick.icon ?? Calendar}
          meta={quickPickDay(pick.date, now)}
          onClick={() => onPick(pick.date)}
        >
          {pick.label}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSub>
        <DropdownMenuSubTrigger icon={CalendarDate}>Pick a date…</DropdownMenuSubTrigger>
        <DropdownMenuPanel aria-label={label}>
          {(close) => (
            <DatePicker
              value={value ?? undefined}
              today={now}
              // the quick picks are the menu's own items, just above
              quickPicks={[]}
              onChange={(date) => {
                onPick(date ?? null);
                close();
              }}
            />
          )}
        </DropdownMenuPanel>
      </DropdownMenuSub>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={None} onClick={() => onPick(null)}>
        No date
      </DropdownMenuItem>
    </>
  );
}

/** Start date › or Due date › */
export function DateSubmenu({
  label,
  value,
  disabled,
  onPick,
}: {
  label: string;
  value?: Date | null;
  disabled?: boolean;
  onPick: (date: Date | null) => void;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger icon={Calendar} disabled={disabled}>
        {label}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DateItems label={label} value={value} onPick={onPick} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/**
 * A selection bar's "Due date" (D): the date picker for every selected item at once, open while
 * `picker` is "due", its "Clear" removing the date.
 */
export function DueDateAction({
  picker,
  onPickerChange,
  onPick,
}: {
  picker: ListPicker | null;
  onPickerChange: (picker: ListPicker | null) => void;
  onPick: (date: Date | null) => void;
}) {
  const keys = useCommandShortcut('row.openDueMenu');
  const { now } = useFormat();
  const open = picker === 'due';
  const pick = (date: Date | null) => {
    onPick(date);
    onPickerChange(null);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => onPickerChange(next ? 'due' : open ? null : picker)}
    >
      <PopoverTrigger
        render={<SelectionBarAction icon={Calendar} label="Due date" keys={keys} />}
      />
      <PopoverContent size="auto" side="top" align="start" sideOffset={8} aria-label="Due date">
        <DatePicker
          today={now}
          onChange={(date) => pick(date ?? null)}
          onClear={() => pick(null)}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The project picker's items (a search, the projects, "No project"), for a menu or submenu in a
 * `PickerSearchFilter`: the first page of open projects, and what search finds as the user types.
 */
export function ProjectItems({
  projectId,
  onPick,
}: {
  projectId: ProjectId | null | undefined;
  onPick: (projectId: ProjectId | null) => void;
}) {
  const { projects, searching } = useProjectChoices();
  return (
    <ProjectPickerItems
      projects={projects.map(toPickerProject)}
      searching={searching}
      value={projectId === undefined ? undefined : (projectId ?? NO_PROJECT)}
      onValueChange={(value) => onPick(value === NO_PROJECT ? null : (value as ProjectId))}
    />
  );
}

/** Change project › */
export function ProjectSubmenu({
  projectId,
  label = 'Change project',
  disabled,
  onPick,
}: {
  projectId: ProjectId | null | undefined;
  label?: ReactNode;
  disabled?: boolean;
  onPick: (projectId: ProjectId | null) => void;
}) {
  return (
    <PickerSearchFilter>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger icon={Projects} disabled={disabled}>
          {label}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent width="lg">
          <ProjectItems projectId={projectId} onPick={onPick} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </PickerSearchFilter>
  );
}

export interface TaskMenuItemsProps {
  /** the task: a list row, or a task's own subtask, which names no parent (no "Open parent task") */
  task: SubtaskListItem & Partial<Pick<TaskListItem, 'parentTask'>>;
  actions: TaskActions;
  /** "Open task": its page, or the board's sheet */
  onOpen: () => void;
  /** a list row with subtasks under it: "Show subtasks" or "Hide subtasks" */
  subtasks?: { shown: boolean; onToggle: () => void };
}

/**
 * A task's menu (right-click on a row or card): Open, Status ›, Priority ›, Start date ›, Due
 * date ›, Change project ›, Link to ›, Favorite, Open parent task, Open project, Move to trash. A
 * synced task's mirrored fields are drawn disabled.
 */
export function TaskMenuItems({ task, actions, onOpen, subtasks }: TaskMenuItemsProps) {
  const openEntity = useOpenEntity();
  const setLink = useSetTaskLink(task);
  const favoriteKeys = useCommandShortcut('row.favorite', { as: 'menu' });
  const trashKeys = useCommandShortcut('row.trash', { as: 'menu' });
  const synced = isSynced(task);
  const tasks = [task];
  return (
    <>
      <DropdownMenuItem icon={Open} shortcut="↵" onClick={onOpen}>
        Open task
      </DropdownMenuItem>
      {subtasks && (
        <DropdownMenuItem
          icon={subtasks.shown ? ChevronsDownUp : ChevronsUpDown}
          shortcut={subtasks.shown ? '←' : '→'}
          onClick={subtasks.onToggle}
        >
          {subtasks.shown ? 'Hide subtasks' : 'Show subtasks'}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <StatusSubmenu
        status={task.status}
        disabled={synced}
        onPick={(status) => actions.setStatus(tasks, status)}
      />
      <PrioritySubmenu
        priority={task.priority}
        disabled={synced}
        onPick={(priority) => actions.setPriority(tasks, priority)}
      />
      <DateSubmenu
        label="Start date"
        value={task.startDate && fromDateString(task.startDate)}
        disabled={synced}
        onPick={(date) => actions.setStartDate(task, date)}
      />
      <DateSubmenu
        label="Due date"
        value={task.dueDate && fromDateString(task.dueDate)}
        disabled={synced}
        onPick={(date) => actions.setDueDate(tasks, date)}
      />
      <ProjectSubmenu
        projectId={task.projectId}
        disabled={synced}
        onPick={(projectId) => actions.setProject(tasks, projectId)}
      />
      <TaskLinkSubmenu task={task} onPick={(link) => void setLink(link)} />
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={Favorite}
        shortcut={favoriteKeys}
        onClick={() => actions.toggleFavorite(tasks)}
      >
        {task.favoritedAt ? 'Unfavorite' : 'Favorite'}
      </DropdownMenuItem>
      {task.parentTask && (
        <DropdownMenuItem
          icon={ParentTask}
          onClick={() => task.parentTask && openEntity({ id: task.parentTask.id })}
        >
          Open parent task
        </DropdownMenuItem>
      )}
      {task.project && (
        <DropdownMenuItem
          icon={Projects}
          onClick={() => task.project && openEntity({ id: task.project.id })}
        >
          Open project
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={Delete}
        shortcut={trashKeys}
        variant="destructive"
        disabled={synced}
        onClick={() => actions.trash(tasks)}
      >
        Move to trash
      </DropdownMenuItem>
    </>
  );
}
