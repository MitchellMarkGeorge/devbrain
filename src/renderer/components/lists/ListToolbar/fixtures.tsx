/**
 * The list pages' toolbars for stories: the real `ListStatusChip`, `ListFilters` and `ListDisplay`
 * over sample choices, each holding its own state, so a screen story draws the toolbar the app
 * does and its controls work.
 */
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { ProjectStatus, TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  CalendarDate,
  Priority,
  Circle,
  Alert,
  Tasks,
  Status,
  None,
  Time,
  Synced,
  Projects,
  Board,
  Cards,
  Checklist,
  Edited,
  Kind,
  type IconComponent,
  List,
  Add,
  PlainText,
} from '../../ui/icons';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { ProjectGlyph } from '../../entities/ProjectPicker';
import { ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { PageToolbar } from '../../shell/Page';
import {
  PRIORITY_LABELS,
  PROJECT_STATUS_LABELS,
  TASK_STATUS_LABELS,
  type Swatch,
} from '../../types';
import {
  ListDisplay,
  ListFilterButton,
  ListFilterRow,
  ListFilters,
  ListStatusChip,
  type ListFilterField,
  type ListToolbarOption,
} from './ListToolbar';

/** Which list page's toolbar a story draws. */
export type DemoList = 'tasks' | 'projects' | 'notes';

/** A field without its state: one that holds several values says so (`multiple`). */
type Field = Omit<ListFilterField, 'value' | 'onChange' | 'multiple'> & { multiple?: boolean };

const SOURCE: Field = {
  id: 'source',
  label: 'Source',
  icon: Synced,
  options: [
    { value: 'local', label: 'Local', icon: Circle },
    { value: 'external', label: 'Synced', icon: Synced },
  ],
};

const PROJECT_COLOURS: Record<string, Swatch> = {
  'Auth Overhaul': 'blue',
  'API Gateway v2': 'amber',
  'AI Action Items': 'green',
  'User Interface Revamp': 'indigo',
};

const projectField = (names: string[]): Field => ({
  id: 'project',
  multiple: true,
  label: 'Project',
  icon: Projects,
  search: 'Search projects…',
  options: [
    ...names.map((name) => ({
      value: name,
      label: name,
      icon: <ProjectGlyph color={PROJECT_COLOURS[name] ?? 'blue'} />,
    })),
    { value: 'none', label: 'No project', icon: None },
  ],
});

const FIELDS: Record<DemoList, Field[]> = {
  tasks: [
    {
      id: 'priority',
      multiple: true,
      label: 'Priority',
      icon: Priority,
      options: [TaskPriority.HIGH, TaskPriority.MEDIUM, TaskPriority.LOW, TaskPriority.NONE].map(
        (priority) => ({
          value: String(priority),
          label: PRIORITY_LABELS[priority],
          icon: <PriorityIcon priority={priority} />,
        }),
      ),
    },
    {
      id: 'due',
      label: 'Due',
      icon: Calendar,
      options: [
        { value: 'overdue', label: 'Overdue', icon: Alert },
        { value: 'today', label: 'Today', icon: Calendar },
        { value: 'week', label: 'This week', icon: Calendar },
        { value: 'none', label: 'No due date', icon: None },
      ],
    },
    SOURCE,
    projectField(['Auth Overhaul', 'API Gateway v2', 'AI Action Items', 'User Interface Revamp']),
  ],
  projects: [
    {
      id: 'due',
      label: 'Due',
      icon: Calendar,
      options: [
        { value: 'overdue', label: 'Overdue', icon: Alert },
        { value: 'week', label: 'This week', icon: Calendar },
        { value: 'month', label: 'This month', icon: Calendar },
        { value: 'none', label: 'No due date', icon: None },
      ],
    },
    SOURCE,
  ],
  notes: [
    {
      id: 'edited',
      label: 'Edited',
      icon: Edited,
      options: [
        { value: 'today', label: 'Today', icon: Calendar },
        { value: 'week', label: 'Past 7 days', icon: Calendar },
        { value: 'month', label: 'Past 30 days', icon: Calendar },
        { value: 'older', label: 'Older', icon: Calendar },
      ],
    },
    {
      id: 'tasks',
      label: 'Has tasks',
      icon: Checklist,
      options: [
        { value: 'with', label: 'Yes', icon: Tasks },
        { value: 'without', label: 'No', icon: None },
      ],
    },
    projectField(['Auth Overhaul', 'API Gateway v2']),
  ],
};

interface Statuses {
  /** the chip's name, where it is not Status: a note's Type */
  label?: string;
  icon?: IconComponent;
  scopes: ListToolbarOption[];
  statuses: ListToolbarOption[];
}

const STATUSES: Record<DemoList, Statuses> = {
  // a note has no status: its chip is its type, by what the note is linked to
  notes: {
    label: 'Type',
    icon: Kind,
    scopes: [{ value: 'all', label: 'All' }],
    statuses: [
      { value: 'none', label: 'Standalone', icon: None },
      { value: 'task', label: 'Task notes', icon: Tasks },
      { value: 'event', label: 'Event notes', icon: CalendarDate },
    ],
  },
  tasks: {
    scopes: [
      { value: 'open', label: 'Open' },
      { value: 'all', label: 'All' },
    ],
    statuses: [
      TaskStatus.NOT_STARTED,
      TaskStatus.IN_PROGRESS,
      TaskStatus.COMPLETED,
      TaskStatus.CANCELLED,
    ].map((status) => ({
      value: String(status),
      label: TASK_STATUS_LABELS[status],
      icon: <StatusIcon status={status} />,
    })),
  },
  projects: {
    scopes: [
      { value: 'active', label: 'Active' },
      { value: 'all', label: 'All' },
    ],
    statuses: [ProjectStatus.NOT_STARTED, ProjectStatus.ON_HOLD, ProjectStatus.COMPLETED].map(
      (status) => ({
        value: String(status),
        label: PROJECT_STATUS_LABELS[status],
        icon: <ProjectStatusIcon status={status} />,
      }),
    ),
  },
};

type DemoValues = Record<string, string | string[] | undefined>;

// The filters a story's toolbar holds. Its chips are at the toolbar's start and its Filter button
// at the end, in two components a story places apart, so they share their state here: one set of
// values per list, as a story draws one toolbar.
const stores = new Map<DemoList, { values: DemoValues; fixedProject: boolean }>();
const listeners = new Set<() => void>();
const EMPTY: { values: DemoValues; fixedProject: boolean } = { values: {}, fixedProject: false };

function setStore(list: DemoList, next: { values: DemoValues; fixedProject: boolean }) {
  stores.set(list, next);
  listeners.forEach((listener) => listener());
}

/** The sample fields of `list`, over the values its story's toolbar shares. */
function useDemoFilters(list: DemoList): { fields: ListFilterField[]; clear: () => void } {
  const store = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => stores.get(list) ?? EMPTY,
  );
  const fields = FIELDS[list]
    .filter((field) => !store.fixedProject || field.id !== 'project')
    .map(({ multiple, ...field }): ListFilterField => {
      const value = store.values[field.id];
      const onChange = (next: string | string[] | undefined) => {
        const current = stores.get(list) ?? EMPTY;
        setStore(list, { ...current, values: { ...current.values, [field.id]: next } });
      };
      return multiple
        ? { ...field, multiple: true, value: [value ?? []].flat(), onChange }
        : { ...field, value: [value].flat()[0], onChange };
    });
  return { fields, clear: () => setStore(list, { ...(stores.get(list) ?? EMPTY), values: {} }) };
}

export interface DemoToolbarStartProps {
  list: DemoList;
  compact?: boolean;
  /** the status the chip starts on; the list's default (Open, Active) otherwise */
  status?: string;
  /**
   * the filters set at first, by field id: `{ priority: [String(TaskPriority.HIGH)] }`, a list
   * for a field that holds several values
   */
  filters?: Record<string, string | string[]>;
  /** draws the Status menu open (the Filter menu is `DemoToolbarEnd`'s) */
  open?: 'status';
  /** a project's Tasks tab: no Project filter */
  fixedProject?: boolean;
}

/** The start of a list page's toolbar: its Status chip (a note's Type) and its filter chips. */
export function DemoToolbarStart({
  list,
  compact,
  status,
  filters,
  open,
  fixedProject = false,
}: DemoToolbarStartProps) {
  const statuses = STATUSES[list];
  const [scope, setScope] = useState(status ?? statuses.scopes[0]?.value ?? '');
  // the story's filters, before the first paint: the toolbar's end reads them too
  useLayoutEffect(() => {
    setStore(list, { values: filters ?? {}, fixedProject });
    // set once, as a story's initial state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { fields, clear } = useDemoFilters(list);
  return (
    <>
      <ListStatusChip
        label={statuses.label}
        icon={statuses.icon ?? Status}
        options={statuses.scopes}
        statuses={statuses.statuses}
        value={scope}
        active={scope !== statuses.scopes[0]?.value}
        compact={compact}
        defaultOpen={open === 'status'}
        onChange={setScope}
      />
      <ListFilters fields={fields} onClear={clear} />
    </>
  );
}

const SORTS: Record<DemoList, ListToolbarOption[]> = {
  tasks: [
    { value: 'priority', label: 'Priority', icon: Priority },
    { value: 'due_date', label: 'Due date', icon: Calendar },
    { value: 'status', label: 'Status', icon: Circle },
    { value: 'updated_at', label: 'Last updated', icon: Time },
    { value: 'created_at', label: 'Created', icon: Add },
  ],
  projects: [
    { value: 'due_date', label: 'Due date', icon: Calendar },
    { value: 'status', label: 'Status', icon: Circle },
    { value: 'updated_at', label: 'Last updated', icon: Time },
    { value: 'created_at', label: 'Created', icon: Add },
  ],
  notes: [
    { value: 'updated_at', label: 'Last edited', icon: Time },
    { value: 'created_at', label: 'Created', icon: Add },
    { value: 'title', label: 'Title', icon: PlainText },
  ],
};

const GROUP_BYS: ListToolbarOption[] = [
  { value: 'none', label: 'None', icon: None },
  { value: 'project', label: 'Project', icon: Projects },
  { value: 'status', label: 'Status', icon: Circle },
  { value: 'priority', label: 'Priority', icon: Priority },
  { value: 'due', label: 'Due date', icon: Calendar },
];

const LIST: ListToolbarOption = { value: 'list', label: 'List', icon: List };
const LAYOUTS: Record<DemoList, ListToolbarOption[]> = {
  tasks: [LIST, { value: 'board', label: 'Board', icon: Board }],
  projects: [LIST, { value: 'cards', label: 'Cards', icon: Cards }],
  notes: [LIST, { value: 'cards', label: 'Cards', icon: Cards }],
};

export interface DemoToolbarEndProps {
  list: DemoList;
  compact?: boolean;
  /** `list` at first; `board` for tasks, `cards` for projects and notes */
  layout?: string;
  /** the tasks list's grouping at first; none otherwise */
  groupBy?: string;
  /** draws Display open (`true`), or the Filter menu */
  open?: boolean | 'filter';
}

/** The end of a list page's toolbar: the Filter button, then Display. */
export function DemoToolbarEnd({
  list,
  compact,
  layout: initialLayout = 'list',
  groupBy: initialGroupBy = 'none',
  open,
}: DemoToolbarEndProps) {
  const [layout, setLayout] = useState(initialLayout);
  const [groupBy, setGroupBy] = useState(initialGroupBy);
  const [sort, setSort] = useState(SORTS[list][0]!.value);
  const [dir, setDir] = useState<'asc' | 'desc'>(list === 'projects' ? 'asc' : 'desc');
  const board = layout === 'board';
  const { fields, clear } = useDemoFilters(list);
  return (
    <>
      <ListFilterButton fields={fields} defaultOpen={open === 'filter'} onClear={clear} />
      <ListDisplay
        compact={compact}
        defaultOpen={open === true}
        layout={{ options: LAYOUTS[list], value: layout, onChange: setLayout }}
        groupBy={
          list === 'tasks' && !board
            ? { options: GROUP_BYS, value: groupBy, onChange: setGroupBy }
            : undefined
        }
        sort={
          board
            ? undefined
            : { options: SORTS[list], value: sort, onChange: setSort, dir, onDirChange: setDir }
        }
        note={board ? 'The board groups tasks by status.' : undefined}
      />
    </>
  );
}

// each list page's views, as plain words; notes have none
const VIEWS: Record<Exclude<DemoList, 'notes'>, { value: string; label: string }[]> = {
  tasks: [
    { value: 'open', label: 'Open' },
    { value: 'upcoming', label: 'Upcoming' },
    { value: 'completed', label: 'Completed' },
    { value: 'all', label: 'All' },
  ],
  projects: [
    { value: 'active', label: 'Active' },
    { value: 'not_started', label: 'Not started' },
    { value: 'on_hold', label: 'On hold' },
    { value: 'completed', label: 'Completed' },
    { value: 'all', label: 'All' },
  ],
};

export interface DemoHeaderProps {
  /** whose header: the tasks page's (the default) or the projects page's */
  list?: Exclude<DemoList, 'notes'>;
  /** the filters set at first, by field id, as `DemoToolbarStart`'s */
  filters?: Record<string, string | string[]>;
  /** the view chosen at first: the list's first (Open, Active) by default */
  view?: string;
  /** the layout and grouping Display starts on, as `DemoToolbarEnd`'s */
  layout?: string;
  groupBy?: string;
}

/**
 * A list page's header as the tasks and projects pages draw it (`TasksHeader`, `ProjectsHeader`):
 * the views as plain words in a
 * `PageToolbar`, Filter and Display (its label alone) at the end, and the filters that are set on a
 * row of their own under them, 8px below, only while any are. It is the same in a narrow window.
 */
export function DemoHeader({
  list = 'tasks',
  filters,
  view: initialView,
  layout,
  groupBy,
}: DemoHeaderProps) {
  const [view, setView] = useState<string>(initialView ?? VIEWS[list][0].value);
  useLayoutEffect(() => {
    setStore(list, { values: filters ?? {}, fixedProject: false });
    // set once, as a story's initial state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { fields, clear } = useDemoFilters(list);
  const filtered = fields.some((field) =>
    field.multiple ? field.value.length > 0 : field.value !== undefined,
  );
  return (
    <div style={{ display: 'flex', flex: 'none', flexDirection: 'column' }}>
      <PageToolbar
        // 16px in, the current view's surface over the groups' bands
        style={{
          paddingInline: 'var(--space-4)',
          ...(filtered ? { paddingBottom: 'var(--space-2)' } : {}),
        }}
        start={
          <ToggleGroup
            variant="views"
            aria-label="View"
            items={VIEWS[list]}
            value={view}
            onValueChange={setView}
          />
        }
        // Display is its label alone in this header
        end={<DemoToolbarEnd list={list} compact layout={layout} groupBy={groupBy} />}
      />
      {filtered && (
        <div style={{ padding: '0 var(--space-4) var(--space-3)' }}>
          <ListFilterRow fields={fields} onClear={clear} />
        </div>
      )}
    </div>
  );
}
