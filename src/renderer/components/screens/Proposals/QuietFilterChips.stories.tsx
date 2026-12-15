/**
 * A proposal, not the design system: the filters' row chips with icons, option C, built from the
 * real menu, icons and glyphs. Each chip is "[field icon] Field │ [value glyph] Value ×":
 *
 * - **The field:** its icon (`ListFilterField.icon`, 12px) and its name, in `muted-foreground`.
 * - **A 1px line, 12px tall,** in `control-edge`, 8px either side.
 * - **The value:** its own glyph (`ListToolbarOption.icon`, 12px; overdue in `status-overdue`),
 *   then its words in `foreground-strong` medium, cut with "…" past 200px ("+2" never is).
 * - **The ×,** as today.
 *
 * The details it settles (docs/design-system/proposals/quiet/filter-chips.md):
 *
 * - **A glyph is never repeated:** a value whose glyph is the field's icon draws none (Source ›
 *   Synced, Scheduled › Scheduled, Due › Today and This week).
 * - **A glyph per value named:** "High, Medium" draws two, "High +2" one; "+2" stands for the rest.
 * - **A value without a glyph** starts at its words.
 * - **One target:** the field and the value open the field's values, as today; × removes it.
 * - **Screen readers** hear what they do today: the group "Priority filter", the button "Priority
 *   High", the × "Remove Priority filter". The icons and the line are hidden.
 *
 * Compare with today's chips (story **Before and after**), drawn by the real `ListFilterRow`.
 */
import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus, TaskPriority } from '@common/types';
import {
  Add,
  Alert,
  Calendar,
  CalendarDate,
  Checklist,
  Circle,
  Close,
  Edited,
  Kind,
  None,
  NotScheduled,
  Priority,
  Projects,
  Scheduled,
  Status,
  Synced,
  Tasks,
} from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Icon, renderIcon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuEmpty,
  DropdownMenuFilter,
  DropdownMenuGroup,
  DropdownMenuList,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSearch,
  DropdownMenuTrigger,
} from '../../ui/DropdownMenu';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { TooltipProvider } from '../../ui/Tooltip';
import { StatusIcon } from '../../entities/StatusIcon';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProjectGlyph } from '../../entities/ProjectPicker';
import {
  ListFilterRow,
  filterSummary,
  type ListFilterField,
  type ListToolbarOption,
} from '../../lists/ListToolbar/ListToolbar';
import { DemoToolbarEnd } from '../../lists/ListToolbar/fixtures';
import toolbarStyles from '../../lists/ListToolbar/ListToolbar.module.css';
import { TaskList } from '../../lists/TaskList';
import { SAMPLE_TASKS } from '../../lists/TaskRow/fixtures';
import { PageContent, PageToolbar } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import styles from './QuietFilterChips.module.css';

const meta = {
  title: 'Proposals/Quiet/Filter chips',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// ---------- every page's fields, as the pages give them ----------

/** A field without its state. */
type FieldDef = Omit<ListFilterField, 'value' | 'onChange' | 'multiple'> & { multiple?: boolean };

/** Overdue's glyph in its tone, as a page would give it (`renderIcon`'s colour). */
const OVERDUE_GLYPH = <Icon icon={Alert} size={12} style={{ color: 'var(--status-overdue)' }} />;

const STATUS: FieldDef = {
  id: 'status',
  label: 'Status',
  icon: Status,
  multiple: true,
  options: (
    [
      ['not_started', 'Not started', TaskStatus.NOT_STARTED],
      ['in_progress', 'In progress', TaskStatus.IN_PROGRESS],
      ['completed', 'Completed', TaskStatus.COMPLETED],
      ['cancelled', 'Cancelled', TaskStatus.CANCELLED],
    ] as const
  ).map(([value, label, status]) => ({
    value,
    label,
    icon: <StatusIcon status={status} decorative />,
  })),
};

const PRIORITY: FieldDef = {
  id: 'priority',
  label: 'Priority',
  icon: Priority,
  multiple: true,
  options: (
    [
      ['high', 'High', TaskPriority.HIGH],
      ['medium', 'Medium', TaskPriority.MEDIUM],
      ['low', 'Low', TaskPriority.LOW],
      ['none', 'No priority', TaskPriority.NONE],
    ] as const
  ).map(([value, label, priority]) => ({
    value,
    label,
    icon: <PriorityIcon priority={priority} decorative />,
  })),
};

const TASK_DUE: FieldDef = {
  id: 'due',
  label: 'Due',
  icon: Calendar,
  options: [
    { value: 'overdue', label: 'Overdue', icon: OVERDUE_GLYPH },
    { value: 'today', label: 'Today', icon: Calendar },
    { value: 'week', label: 'This week', icon: Calendar },
    { value: 'none', label: 'No due date', icon: None },
  ],
};

const PROJECT_DUE: FieldDef = {
  ...TASK_DUE,
  options: [
    { value: 'overdue', label: 'Overdue', icon: OVERDUE_GLYPH },
    { value: 'week', label: 'This week', icon: Calendar },
    { value: 'month', label: 'This month', icon: Calendar },
    { value: 'none', label: 'No due date', icon: None },
  ],
};

const SOURCE: FieldDef = {
  id: 'source',
  label: 'Source',
  icon: Synced,
  options: [
    { value: 'local', label: 'Local', icon: Circle },
    { value: 'external', label: 'Synced', icon: Synced },
  ],
};

const SCHEDULED: FieldDef = {
  id: 'scheduled',
  label: 'Scheduled',
  icon: Scheduled,
  options: [
    { value: 'yes', label: 'Scheduled', icon: Scheduled },
    { value: 'no', label: 'Not scheduled', icon: NotScheduled },
  ],
};

const PROJECT: FieldDef = {
  id: 'project',
  label: 'Project',
  icon: Projects,
  multiple: true,
  search: 'Search projects…',
  options: [
    ...(
      [
        ['auth', 'Auth Overhaul', 'blue'],
        ['gateway', 'API Gateway v2', 'amber'],
        ['ai', 'AI Action Items', 'green'],
        ['revamp', 'User Interface Revamp', 'indigo'],
        ['long', 'Customer-facing billing and invoicing migration to the new ledger', 'pink'],
      ] as const
    ).map(([value, label, color]) => ({ value, label, icon: <ProjectGlyph color={color} /> })),
    { value: 'none', label: 'No project', icon: None },
  ],
};

const NOTE_TYPE: FieldDef = {
  id: 'type',
  label: 'Type',
  icon: Kind,
  options: [
    { value: 'none', label: 'Standalone', icon: None },
    { value: 'task', label: 'Task notes', icon: Tasks },
    { value: 'event', label: 'Event notes', icon: CalendarDate },
  ],
};

/** Edited as Notes gives it today: every value the same calendar. */
const EDITED: FieldDef = {
  id: 'edited',
  label: 'Edited',
  icon: Edited,
  options: [
    { value: 'today', label: 'Today', icon: Calendar },
    { value: 'week', label: 'Past 7 days', icon: Calendar },
    { value: 'month', label: 'Past 30 days', icon: Calendar },
    { value: 'older', label: 'Older', icon: Calendar },
  ],
};

/** Edited as proposed: its values take no glyph, the field's pencil says it all. */
const EDITED_PROPOSED: FieldDef = {
  ...EDITED,
  options: EDITED.options.map(({ value, label }) => ({ value, label })),
};

const HAS_TASKS: FieldDef = {
  id: 'tasks',
  label: 'Has tasks',
  icon: Checklist,
  options: [
    { value: 'with', label: 'Yes', icon: Tasks },
    { value: 'without', label: 'No', icon: None },
  ],
};

/** Each list page's fields, in its Filter menu's order. Trash has no filters. */
const PAGES: { page: string; fields: FieldDef[] }[] = [
  { page: 'Tasks', fields: [STATUS, PRIORITY, TASK_DUE, SOURCE, SCHEDULED, PROJECT] },
  { page: 'Focus', fields: [PRIORITY, TASK_DUE, SOURCE, SCHEDULED, PROJECT] },
  { page: 'Projects', fields: [PROJECT_DUE, SOURCE] },
  { page: 'Notes', fields: [NOTE_TYPE, EDITED_PROPOSED, HAS_TASKS, PROJECT] },
];

type Values = Record<string, string | string[] | undefined>;

/** `defs` over values the story holds, so every chip, menu and × works. */
function useFields(defs: FieldDef[], initial: Values): ListFilterField[] {
  const [values, setValues] = useState(initial);
  return defs.map(({ multiple, ...def }): ListFilterField => {
    const value = values[def.id];
    const onChange = (next: string | string[] | undefined) =>
      setValues((current) => ({ ...current, [def.id]: next }));
    return multiple
      ? { ...def, multiple: true, value: [value ?? []].flat(), onChange }
      : { ...def, value: [value].flat()[0], onChange };
  });
}

const valuesOf = (field: ListFilterField): readonly string[] =>
  field.multiple ? field.value : field.value === undefined ? [] : [field.value];

// ---------- the proposed chip ----------

interface Look {
  /** between the field and the value: the line (the default), a firmer line, or room alone */
  between?: 'line' | 'firm' | 'space';
  /** a value whose glyph is the field's icon draws none (the default) */
  dedupe?: boolean;
  /** which values draw a glyph: those named in the words (the default), or every one */
  glyphs?: 'named' | 'all';
  /** glyphs side by side (the default), or overlapped */
  stack?: boolean;
}

/** The glyphs a chip draws before its words. */
function chipGlyphs(field: ListFilterField, look: Look): ReactNode[] {
  const values = valuesOf(field);
  const picked = field.options.filter((option) => values.includes(option.value));
  // "High, Medium" names two; "High +2" names one
  const named = look.glyphs === 'all' || picked.length <= 2 ? picked : picked.slice(0, 1);
  return named
    .filter((option): option is ListToolbarOption & { icon: NonNullable<unknown> } => {
      if (option.icon == null) return false;
      return !(look.dedupe !== false && option.icon === field.icon);
    })
    .map((option) => (
      <span key={option.value} className={styles.glyph}>
        {renderIcon(option.icon, 12)}
      </span>
    ));
}

/** A field's values, as the chip's menu has them today (`FieldValues`). */
function Values({ field }: { field: ListFilterField }) {
  const values = field.multiple ? (
    <DropdownMenuGroup>
      {field.options.map((option) => (
        <DropdownMenuCheckboxItem
          key={option.value}
          indicator="control"
          icon={option.icon}
          checked={field.value.includes(option.value)}
          onCheckedChange={(checked) =>
            field.onChange(
              checked
                ? field.options
                    .map((known) => known.value)
                    .filter((known) => known === option.value || field.value.includes(known))
                : field.value.filter((other) => other !== option.value),
            )
          }
        >
          {option.label}
        </DropdownMenuCheckboxItem>
      ))}
    </DropdownMenuGroup>
  ) : (
    <DropdownMenuRadioGroup
      value={field.value ?? ''}
      onValueChange={(next: string) => field.onChange(next === '' ? undefined : next)}
    >
      {field.options.map((option) => (
        <DropdownMenuRadioItem
          key={option.value}
          value={option.value}
          icon={option.icon}
          indicator="control"
          closeOnClick={false}
        >
          {option.label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
  if (field.search === undefined) return values;
  return (
    <>
      <DropdownMenuSearch aria-label={field.search} placeholder={field.search} />
      <DropdownMenuList>{values}</DropdownMenuList>
      <DropdownMenuEmpty>No matches</DropdownMenuEmpty>
    </>
  );
}

/**
 * The proposed chip: "[icon] Field │ [glyph] Value" as one button opening the field's values, then
 * its ×. The group and the button are named as today's.
 */
function Chip({
  field,
  look = {},
  hover,
  open,
}: {
  field: ListFilterField;
  look?: Look;
  /** drawn as hovered, for a picture of it */
  hover?: boolean;
  /** its menu drawn open, for a picture of it */
  open?: boolean;
}) {
  const { text, more } = filterSummary(field);
  const glyphs = chipGlyphs(field, look);
  const menu = (
    <DropdownMenu defaultOpen={open}>
      <DropdownMenuTrigger
        render={
          <button type="button" className={styles.label}>
            <span className={styles.field}>
              {renderIcon(field.icon, 12)}
              {field.label}
            </span>{' '}
            {look.between === 'space' ? (
              <span className={styles.space} aria-hidden />
            ) : (
              <span
                className={cn(styles.divider, look.between === 'firm' && styles.dividerFirm)}
                aria-hidden
              />
            )}
            <span className={styles.value}>
              {glyphs.length > 0 && (
                <span className={cn(styles.glyphs, look.stack && styles.stacked)}>{glyphs}</span>
              )}
              <span className={styles.summary}>
                <span className={styles.summaryText}>{text}</span>
                {more > 0 && <span className={styles.more}> +{more}</span>}
              </span>
            </span>
          </button>
        }
      />
      <DropdownMenuContent
        width={field.search === undefined ? 'sm' : 'lg'}
        align="start"
        aria-label={field.label}
      >
        <Values field={field} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return (
    <span
      className={styles.chip}
      data-chip=""
      data-hover={hover ? '' : undefined}
      role="group"
      aria-label={`${field.label} filter`}
    >
      {field.search === undefined ? (
        menu
      ) : (
        <DropdownMenuFilter autoHighlight>{menu}</DropdownMenuFilter>
      )}
      <IconButton
        size="sm"
        tone="muted"
        icon={Close}
        label={`Remove ${field.label} filter`}
        className={styles.remove}
        onClick={() => (field.multiple ? field.onChange([]) : field.onChange(undefined))}
      />
    </span>
  );
}

/** The proposed row: a chip per field set, then "+ Filter" and "Clear", as `ListFilterRow`. */
function Row({
  fields,
  look,
  hover,
  open,
}: {
  fields: ListFilterField[];
  look?: Look;
  /** the id of a chip drawn hovered */
  hover?: string;
  /** the id of a chip drawn with its menu open */
  open?: string;
}) {
  const set = fields.filter((field) => valuesOf(field).length > 0);
  return (
    <div role="group" aria-label="Filters" className={styles.row}>
      {set.map((field) => (
        <Chip
          key={field.id}
          field={field}
          look={look}
          hover={hover === field.id}
          open={open === field.id}
        />
      ))}
      <button type="button" className={toolbarStyles.ghost}>
        <Add size={12} aria-hidden /> Filter
      </button>
      <button
        type="button"
        className={cn(toolbarStyles.ghost, toolbarStyles.rowClear)}
        aria-label="Clear filters"
        onClick={() =>
          set.forEach((field) => (field.multiple ? field.onChange([]) : field.onChange(undefined)))
        }
      >
        Clear
      </button>
    </div>
  );
}

/** One chip over `def`, filtered to `value`. */
function One({ def, value, look }: { def: FieldDef; value: string | string[]; look?: Look }) {
  const [field] = useFields([def], { [def.id]: value });
  return <Chip field={field!} look={look} />;
}

function Board({ children, width }: { children: ReactNode; width?: number }) {
  return (
    <TooltipProvider>
      <div className={styles.board} style={{ width }}>
        {children}
      </div>
    </TooltipProvider>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>{title}</h3>
      {children}
    </section>
  );
}

// ---------- every field ----------

/** For each field: one value, several (or the other values), a long one, and one with no glyph. */
const CASES: Record<string, { caption: string; value: string | string[] }[]> = {
  status: [
    { caption: 'One value', value: ['in_progress'] },
    { caption: 'Two values', value: ['not_started', 'in_progress'] },
    { caption: 'Three', value: ['not_started', 'in_progress', 'completed'] },
  ],
  priority: [
    { caption: 'One value', value: ['high'] },
    { caption: 'Two values', value: ['high', 'medium'] },
    { caption: 'Three', value: ['high', 'medium', 'low'] },
    { caption: 'None', value: ['none'] },
  ],
  due: [
    { caption: 'Overdue, in its tone', value: 'overdue' },
    { caption: 'Today: its glyph is the field’s', value: 'today' },
    { caption: 'This week', value: 'week' },
    { caption: 'None', value: 'none' },
  ],
  projectDue: [
    { caption: 'Overdue, in its tone', value: 'overdue' },
    { caption: 'This week: its glyph is the field’s', value: 'week' },
    { caption: 'This month', value: 'month' },
    { caption: 'None', value: 'none' },
  ],
  source: [
    { caption: 'Local', value: 'local' },
    { caption: 'Synced: its glyph is the field’s', value: 'external' },
  ],
  scheduled: [
    { caption: 'Scheduled: its glyph is the field’s', value: 'yes' },
    { caption: 'Not scheduled', value: 'no' },
  ],
  project: [
    { caption: 'One value', value: ['auth'] },
    { caption: 'Two values', value: ['auth', 'gateway'] },
    { caption: 'Three', value: ['auth', 'gateway', 'ai'] },
    { caption: 'A long name, cut', value: ['long'] },
    { caption: 'No project', value: ['none'] },
  ],
  type: [
    { caption: 'Standalone', value: 'none' },
    { caption: 'Task notes', value: 'task' },
    { caption: 'Event notes', value: 'event' },
  ],
  edited: [
    { caption: 'No glyph (proposed)', value: 'week' },
    { caption: 'Older', value: 'older' },
  ],
  tasks: [
    { caption: 'Yes', value: 'with' },
    { caption: 'No', value: 'without' },
  ],
};

function EveryField() {
  return (
    <Board width={1440}>
      {PAGES.map(({ page, fields }) => (
        <Section key={page} title={`${page}: ${fields.map((field) => field.label).join(', ')}`}>
          {fields
            .filter((def) => page !== 'Focus' && !(page === 'Notes' && def.id === 'project'))
            .map((def) => (
              <div key={def.id} className={styles.row}>
                {CASES[page === 'Projects' && def.id === 'due' ? 'projectDue' : def.id]!.map(
                  ({ caption, value }) => (
                    <span key={caption} title={caption}>
                      <One def={def} value={value} />
                    </span>
                  ),
                )}
              </div>
            ))}
          {page === 'Focus' && (
            <span className={styles.caption}>
              Focus has the Tasks page’s fields but Status (its period decides), drawn the same.
            </span>
          )}
          {page === 'Notes' && (
            <span className={styles.caption}>
              Project is the Tasks page’s. Trash has no filters.
            </span>
          )}
        </Section>
      ))}
    </Board>
  );
}

/** Every field each list page offers: one value, several, a long one, and one without a glyph. */
export const EveryFieldDark: Story = {
  name: 'Every field (dark)',
  globals: { theme: 'dark' },
  render: () => <EveryField />,
};
export const EveryFieldLight: Story = {
  name: 'Every field (light)',
  globals: { theme: 'light' },
  render: () => <EveryField />,
};

// ---------- the details, side by side ----------

function Details() {
  const pair = (caption: string, chips: ReactNode) => (
    <div className={styles.pair}>
      <span className={styles.caption}>{caption}</span>
      <div className={styles.row}>{chips}</div>
    </div>
  );
  return (
    <Board width={1100}>
      <Section title="Repeated icons">
        {pair(
          'Repeated (the mock)',
          <>
            <One def={SOURCE} value="external" look={{ dedupe: false }} />
            <One def={SCHEDULED} value="yes" look={{ dedupe: false }} />
            <One def={TASK_DUE} value="today" look={{ dedupe: false }} />
            <One def={EDITED} value="week" look={{ dedupe: false }} />
          </>,
        )}
        {pair(
          'Proposed: drawn once',
          <>
            <One def={SOURCE} value="external" />
            <One def={SCHEDULED} value="yes" />
            <One def={TASK_DUE} value="today" />
            <One def={EDITED_PROPOSED} value="week" />
          </>,
        )}
      </Section>
      <Section title="Several values">
        {pair(
          'Every glyph (the mock)',
          <>
            <One
              def={STATUS}
              value={['not_started', 'in_progress', 'completed']}
              look={{ glyphs: 'all' }}
            />
            <One def={PRIORITY} value={['high', 'medium', 'low']} look={{ glyphs: 'all' }} />
            <One def={PROJECT} value={['auth', 'gateway', 'ai']} look={{ glyphs: 'all' }} />
          </>,
        )}
        {pair(
          'Overlapped',
          <>
            <One
              def={STATUS}
              value={['not_started', 'in_progress', 'completed']}
              look={{ glyphs: 'all', stack: true }}
            />
            <One
              def={PRIORITY}
              value={['high', 'medium', 'low']}
              look={{ glyphs: 'all', stack: true }}
            />
            <One
              def={PROJECT}
              value={['auth', 'gateway', 'ai']}
              look={{ glyphs: 'all', stack: true }}
            />
          </>,
        )}
        {pair(
          'Proposed: a glyph per value named',
          <>
            <One def={STATUS} value={['not_started', 'in_progress']} />
            <One def={STATUS} value={['not_started', 'in_progress', 'completed']} />
            <One def={PRIORITY} value={['high', 'medium', 'low']} />
            <One def={PROJECT} value={['auth', 'gateway', 'ai']} />
          </>,
        )}
      </Section>
      <Section title="Between the field and the value">
        {pair(
          'A line, control-edge (proposed)',
          <>
            <One def={PRIORITY} value={['high']} />
            <One def={PROJECT} value={['auth']} />
            <One def={TASK_DUE} value="overdue" />
          </>,
        )}
        {pair(
          'A line, control-edge-hover',
          <>
            <One def={PRIORITY} value={['high']} look={{ between: 'firm' }} />
            <One def={PROJECT} value={['auth']} look={{ between: 'firm' }} />
            <One def={TASK_DUE} value="overdue" look={{ between: 'firm' }} />
          </>,
        )}
        {pair(
          'Room alone, 8px',
          <>
            <One def={PRIORITY} value={['high']} look={{ between: 'space' }} />
            <One def={PROJECT} value={['auth']} look={{ between: 'space' }} />
            <One def={TASK_DUE} value="overdue" look={{ between: 'space' }} />
          </>,
        )}
      </Section>
      <Section title="Truncation: the value’s words give way, past 200px; the field and “+2” never do">
        {pair(
          'Long',
          <>
            <One def={PROJECT} value={['long']} />
            <One def={PROJECT} value={['long', 'auth', 'gateway']} />
            <One def={PROJECT} value={['revamp', 'long']} />
          </>,
        )}
      </Section>
    </Board>
  );
}

/** The mock's weak spots, each beside what is proposed. */
export const DetailsDark: Story = {
  name: 'The details (dark)',
  globals: { theme: 'dark' },
  render: () => <Details />,
};
export const DetailsLight: Story = {
  name: 'The details (light)',
  globals: { theme: 'light' },
  render: () => <Details />,
};

// ---------- today's beside them ----------

const BUSY: Values = {
  status: ['not_started', 'in_progress'],
  priority: ['high'],
  due: 'overdue',
  source: 'external',
  project: ['auth', 'gateway', 'ai'],
};

function BeforeAfter() {
  const today = useFields(PAGES[0]!.fields, BUSY);
  const proposed = useFields(PAGES[0]!.fields, BUSY);
  return (
    <Board width={1100}>
      <Section title="Today">
        <ListFilterRow fields={today} onClear={() => {}} />
      </Section>
      <Section title="Proposed">
        <Row fields={proposed} />
      </Section>
    </Board>
  );
}

/** Today's row (the real `ListFilterRow`) over the proposed one, the same filters set. */
export const BeforeAfterDark: Story = {
  name: 'Before and after (dark)',
  globals: { theme: 'dark' },
  render: () => <BeforeAfter />,
};
export const BeforeAfterLight: Story = {
  name: 'Before and after (light)',
  globals: { theme: 'light' },
  render: () => <BeforeAfter />,
};

// ---------- in the page ----------

const VIEWS = [
  { value: 'open', label: 'Open' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
  { value: 'all', label: 'All' },
];

const EVERY: Values = {
  status: ['not_started', 'in_progress'],
  priority: ['high', 'medium', 'low'],
  due: 'overdue',
  source: 'external',
  scheduled: 'no',
  project: ['auth', 'gateway'],
};

function Page({
  width = 1440,
  height = 520,
  values = EVERY,
  today,
  hover,
  open,
}: {
  width?: number;
  height?: number;
  values?: Values;
  /** today's chips (the real `ListFilterRow`) in place of the proposed */
  today?: boolean;
  hover?: string;
  open?: string;
}) {
  const [view, setView] = useState('open');
  const fields = useFields(PAGES[0]!.fields, values);
  return (
    <ScreenFrame page="Tasks" title="Tasks" width={width} height={height}>
      <PageContent layout="list">
        <div className={styles.header}>
          <PageToolbar
            className={styles.toolbar}
            start={
              <ToggleGroup
                variant="views"
                aria-label="View"
                items={VIEWS}
                value={view}
                onValueChange={setView}
              />
            }
            end={<DemoToolbarEnd list="tasks" compact />}
          />
          <div className={styles.filterRow}>
            {today ? (
              <ListFilterRow fields={fields} onClear={() => {}} />
            ) : (
              <Row fields={fields} hover={hover} open={open} />
            )}
          </div>
        </div>
        <TaskList tasks={SAMPLE_TASKS.slice(0, 6)} />
      </PageContent>
    </ScreenFrame>
  );
}

/** Six filters set at 1440: two lines, as today's (story **Tasks, 1440, today**). */
export const Page1440: Story = {
  name: 'Tasks, 1440',
  globals: { theme: 'dark' },
  render: () => <Page />,
};
export const Page1440Light: Story = {
  name: 'Tasks, 1440 (light)',
  globals: { theme: 'light' },
  render: () => <Page />,
};
/** Today's chips over the same six filters, at 1440. */
export const Page1440Today: Story = {
  name: 'Tasks, 1440, today',
  globals: { theme: 'dark' },
  render: () => <Page today />,
};
/** At 960 the row wraps, a chip at a time, never cutting one. */
export const Page960: Story = {
  name: 'Tasks, 960',
  globals: { theme: 'dark' },
  render: () => <Page width={960} />,
};
export const Page960Today: Story = {
  name: 'Tasks, 960, today',
  globals: { theme: 'dark' },
  render: () => <Page width={960} today />,
};
/** 200% zoom: a 1440 window at 720 CSS pixels, drawn twice the size. */
export const Zoom200: Story = {
  name: 'Tasks, 200% zoom',
  globals: { theme: 'light' },
  render: () => (
    <div style={{ zoom: 2, width: 720 }}>
      <Page width={720} height={480} />
    </div>
  ),
};
/** Priority hovered: the whole chip takes the hover fill, as today's. */
export const Hover: Story = {
  globals: { theme: 'dark' },
  render: () => <Page width={1100} height={260} hover="priority" />,
};
/** Status's menu open: the field's values, as today's. */
export const MenuOpen: Story = {
  name: 'Menu open',
  globals: { theme: 'dark' },
  render: () => <Page width={1100} height={420} open="status" />,
};
export const MenuOpenLight: Story = {
  name: 'Menu open (light)',
  globals: { theme: 'light' },
  render: () => <Page width={1100} height={420} open="project" />,
};
