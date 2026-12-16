/**
 * A proposal, not the design system: the detail pages' rail as a card, for the task page and the
 * project page. Built from the real components (`PropertyGroup`, `PropertyList`, `PropertyField`,
 * `PropertyValue`, the pills, `PropertyAddMenu`); what they don't draw yet is in
 * QuietRailCard.module.css.
 *
 * - **The card** (decided): in light the card ground (`card` outlined in `edge`, as `TaskNoteCard`);
 *   in dark the field's fill in the control's ring (`field-fill`, as `SettingsGroup`). `radius-xl`,
 *   16px in.
 * - **Stacked** (decided): each name over its value, as the user's reference; the rows' layout in
 *   the card is shown beside it. A value with no glyph ("2d ago") starts at 8px, under its name.
 * - **Groups without headings:** a hairline between them; each keeps its h2, hidden, for the page's
 *   outline.
 * - Builds on #465 (the synced task page): priority always ("No priority"), "+ Add" ends Properties
 *   and offers only what the rail draws, every value starts where a pill's contents do.
 * - **Narrow:** the pill rows, unchanged. **The sheet** (decided): its plain list, unchanged.
 *
 * The write-up, with captures: docs/design-system/proposals/quiet/rail-card.md.
 */
import { useRef, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { ProjectStatus, TaskPriority, TaskStatus } from '@common/types';
import taskPage from '@renderer/features/tasks/page/TaskPage.module.css';
import projectPage from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import trashedStyles from '@renderer/shared/components/Trashed.module.css';
import { Calendar, Expand, Flag, More, Scheduled, Trash } from '../../ui/icons';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { ProgressRing } from '../../ui/ProgressRing';
import { Skeleton } from '../../ui/Skeleton';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDivider,
  SheetHeader,
  SheetItemTitle,
} from '../../ui/Sheet';
import { TooltipProvider } from '../../ui/Tooltip';
import { EditorContent, EditorTitle } from '../../editor/EditorContent';
import { DateRange } from '../../detail/DateRange';
import { DetailSection } from '../../detail/DetailSection';
import { MentionsSection } from '../../detail/MentionsSection';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRow,
  PropertyValue,
  TASK_ADD_ITEMS,
  type PropertyRowAddItem,
} from '../../detail/PropertyRow';
import { TaskComposerTrigger } from '../../detail/TaskComposer';
import { TaskNoteRow } from '../../detail/TaskNoteRow';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProjectTile } from '../../entities/ProjectTile';
import { PROJECT_STATUS_LABELS, ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { SourcePill } from '../../entities/SourcePill';
import { StatusIcon } from '../../entities/StatusIcon';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
import { cn } from '../../lib/cn';
import { PageFavoriteButton, PageMenuButton, PageToolbar } from '../../shell/Page';
import { usePageSize } from '../../shell/WorkspaceShell';
import { DemoDetailActions, ScreenFrame } from '../Shell/AppFrame';
import styles from './QuietRailCard.module.css';

const meta = {
  title: 'Proposals/Quiet/Rail card',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/*
 * The frames' widths. The page panel is the window less the docked sidebar and the shell's inset:
 * 1,440 is the designed window; WIDTH_940 gives a page of 940px, the narrowest that is still wide
 * (`page-wide`); WIDTH_NARROW a page just under it, where the rail becomes the pill rows.
 */
const WIDTH_WIDE = 1440;
const WIDTH_940 = 1188;
const WIDTH_NARROW = 1120;

/* ---------- the rail's contents ---------- */

/** What one rail holds, group by group, as `TaskRail` and the project page's `ProjectRail` draw it. */
interface RailCase {
  /** Properties' rows, with #465's fixes (priority always shown) */
  properties: ReactNode;
  /** today's Properties rows, where they differ (a synced task without its priority) */
  todayProperties?: ReactNode;
  /** the Linked group's rows */
  linked?: ReactNode;
  /** the source's group (Linear) */
  source?: { label: string; rows: ReactNode };
  /** what "+ Add" offers, as proposed (#465: only what the rail draws) */
  add?: PropertyRowAddItem[];
  /** what "+ Add" offers today */
  todayAdd?: PropertyRowAddItem[];
  /** today's "+ Add" sits under Properties (the project page) rather than at the rail's foot */
  todayAddInProperties?: boolean;
}

const addItems = (...keys: string[]) => TASK_ADD_ITEMS.filter((item) => keys.includes(item.key));

const PILL_STATUS = (
  <EntityPill interactive glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
    In progress
  </EntityPill>
);
const PILL_NOT_STARTED = (
  <EntityPill interactive glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}>
    Not started
  </EntityPill>
);
const PILL_HIGH = (
  <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
    High
  </EntityPill>
);
const PILL_MEDIUM = (
  <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.MEDIUM} size={12} />}>
    Medium
  </EntityPill>
);
const date = (label: string, tone?: 'today' | 'overdue') => (
  <EntityPill interactive glyph={Calendar} tone={tone}>
    {label}
  </EntityPill>
);
const PROJECT = (
  <EntityPill interactive entity={{ type: 'project', title: 'Public API', color: 'green' }} />
);
const SYNCED_PROJECT = (
  <EntityPill
    interactive
    entity={{ type: 'project', title: 'Mobile onboarding', color: 'amber' }}
  />
);
const SCHEDULED = (
  <EntityPill interactive glyph={Scheduled}>
    Thu, Dec 17, 2:00 PM
  </EntityPill>
);
const EVENT = (
  <EntityPill interactive entity={{ type: 'event', title: 'API review', color: 'indigo' }} />
);

/** A read-only value with no glyph ("2d ago"): its words start where the others' do (#465). */
function Bare({ children }: { children: ReactNode }) {
  return <PropertyValue data-bare="">{children}</PropertyValue>;
}

/** A local task with most of its properties set, its event linked. */
const LOCAL: RailCase = {
  properties: (
    <>
      <PropertyField label="Status">{PILL_STATUS}</PropertyField>
      <PropertyField label="Priority">{PILL_HIGH}</PropertyField>
      <PropertyField label="Start">{date('Dec 14')}</PropertyField>
      <PropertyField label="Due">{date('Dec 18')}</PropertyField>
      <PropertyField label="Project">{PROJECT}</PropertyField>
      <PropertyField label="Scheduled">{SCHEDULED}</PropertyField>
    </>
  ),
  linked: <PropertyField label="Event">{EVENT}</PropertyField>,
  add: addItems('parent', 'pull-request'),
  todayAdd: addItems('parent', 'pull-request', 'task-note'),
};

/** A local task just made: its status and priority, nothing else. */
const SPARSE: RailCase = {
  properties: (
    <>
      <PropertyField label="Status">{PILL_NOT_STARTED}</PropertyField>
      <PropertyField label="Priority">{PILL_MEDIUM}</PropertyField>
    </>
  ),
  add: addItems('due', 'start', 'project', 'parent', 'pull-request'),
  todayAdd: addItems('due', 'start', 'project', 'schedule', 'parent', 'event', 'pull-request'),
};

const LINEAR_ROWS = (
  <>
    <PropertyField label="Issue">
      <SourcePill style={{ paddingLeft: 'var(--space-2)' }}>ENG-131</SourcePill>
    </PropertyField>
    <PropertyField label="Synced">
      <Bare>2d ago</Bare>
    </PropertyField>
  </>
);

/** A Linear task: Linear's words, read-only; "No priority" (#465); its Linear group. */
const SYNCED: RailCase = {
  properties: (
    <>
      <PropertyField label="Status">
        <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
          In Progress
        </PropertyValue>
      </PropertyField>
      <PropertyField label="Priority">
        <PropertyValue glyph={<PriorityIcon priority={TaskPriority.NONE} size={12} />}>
          No priority
        </PropertyValue>
      </PropertyField>
      <PropertyField label="Start">
        <PropertyValue glyph={Calendar}>Dec 10</PropertyValue>
      </PropertyField>
      <PropertyField label="Project">{SYNCED_PROJECT}</PropertyField>
    </>
  ),
  todayProperties: (
    <>
      <PropertyField label="Status">
        <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
          In Progress
        </PropertyValue>
      </PropertyField>
      <PropertyField label="Start">
        <PropertyValue glyph={Calendar}>Dec 10</PropertyValue>
      </PropertyField>
      <PropertyField label="Project">{SYNCED_PROJECT}</PropertyField>
    </>
  ),
  source: { label: 'Linear', rows: LINEAR_ROWS },
  todayAdd: addItems('schedule', 'event', 'task-note'),
};

/** A task in the trash: nothing changes until it is restored, so nothing to add. */
const TRASHED: RailCase = {
  properties: (
    <>
      <PropertyField label="Status">{PILL_NOT_STARTED}</PropertyField>
      <PropertyField label="Priority">{PILL_HIGH}</PropertyField>
      <PropertyField label="Due">{date('Dec 17')}</PropertyField>
      <PropertyField label="Project">{PROJECT}</PropertyField>
    </>
  ),
};

const PROJECT_STATUS = (
  <EntityPill interactive glyph={<ProjectStatusIcon status={ProjectStatus.ACTIVE} size={12} />}>
    {PROJECT_STATUS_LABELS[ProjectStatus.ACTIVE]}
  </EntityPill>
);
const PROGRESS = (
  <EntityPill interactive glyph={<ProgressRing value={3} total={12} size={12} />}>
    3 of 12 · 25%
  </EntityPill>
);
const OVERDUE = (
  <EntityPill interactive glyph={Flag} tone="overdue">
    2 tasks
  </EntityPill>
);

/** A project: status, start, due, Progress, and Overdue as it has some. */
const PROJECT_CASE: RailCase = {
  properties: (
    <>
      <PropertyField label="Status">{PROJECT_STATUS}</PropertyField>
      <PropertyField label="Start">{date('Jun 1')}</PropertyField>
      <PropertyField label="Due">{date('Jul 1', 'overdue')}</PropertyField>
      <PropertyField label="Progress">{PROGRESS}</PropertyField>
      <PropertyField label="Overdue">{OVERDUE}</PropertyField>
    </>
  ),
  todayAddInProperties: true,
};

/** A project synced from Linear: its values Linear's words, then the Linear group. */
const SYNCED_PROJECT_CASE: RailCase = {
  properties: (
    <>
      <PropertyField label="Status">
        <PropertyValue
          glyph={<ProjectStatusIcon status={ProjectStatus.ACTIVE} size={12} decorative />}
        >
          {PROJECT_STATUS_LABELS[ProjectStatus.ACTIVE]}
        </PropertyValue>
      </PropertyField>
      <PropertyField label="Start">
        <PropertyValue glyph={Calendar}>Jun 1</PropertyValue>
      </PropertyField>
      <PropertyField label="Due">
        <PropertyValue glyph={Calendar}>Jul 1</PropertyValue>
      </PropertyField>
      <PropertyField label="Progress">{PROGRESS}</PropertyField>
    </>
  ),
  source: {
    label: 'Linear',
    rows: (
      <>
        <PropertyField label="Project">
          <SourcePill provider="linear" style={{ paddingLeft: 'var(--space-2)' }}>
            Linear
          </SourcePill>
        </PropertyField>
        <PropertyField label="Synced">
          <Bare>3m ago</Bare>
        </PropertyField>
      </>
    ),
  },
  todayAddInProperties: true,
};

/* ---------- the rails ---------- */

/** Today's rail: a plain column of named groups, "+ Add" at its foot (as the code is now). */
function TodayRail({ rail }: { rail: RailCase }) {
  const add = rail.todayAdd ?? [];
  return (
    <div className={styles.rail}>
      <PropertyGroup label="Properties">
        <PropertyList>{rail.todayProperties ?? rail.properties}</PropertyList>
        {rail.todayAddInProperties && add.length > 0 && (
          <div style={{ display: 'flex', marginTop: 'var(--space-2)' }}>
            <PropertyAddMenu items={add} />
          </div>
        )}
      </PropertyGroup>
      {rail.linked && (
        <PropertyGroup label="Linked">
          <PropertyList>{rail.linked}</PropertyList>
        </PropertyGroup>
      )}
      {rail.source && (
        <PropertyGroup label={rail.source.label}>
          <PropertyList>{rail.source.rows}</PropertyList>
        </PropertyGroup>
      )}
      {!rail.todayAddInProperties && add.length > 0 && (
        <div>
          <PropertyAddMenu items={add} />
        </div>
      )}
    </div>
  );
}

type Layout = 'stacked' | 'rows';
type Fill = 'decided' | 'card' | 'field' | 'none';
type Between = 'divided' | 'spaced' | 'cards';

interface CardRailProps {
  rail: RailCase;
  /** each name over its value (decided), or today's rows */
  layout?: Layout;
  /** the card's fill: decided (the card ground in light, `field-fill` in dark), the card ground in both, `field-fill`, or none (the mock) */
  fill?: Fill;
  /** how the groups part: a hairline (recommended), space alone, or a card each */
  between?: Between;
}

/** The proposal: the rail's groups in a card, their headings hidden, a hairline between them. */
function CardRail({ rail, layout = 'stacked', fill = 'card', between = 'divided' }: CardRailProps) {
  const add = rail.add ?? [];
  const groups = [
    <PropertyGroup key="properties" label="Properties">
      <PropertyList>{rail.properties}</PropertyList>
      {add.length > 0 && (
        <div className={styles.add}>
          <PropertyAddMenu items={add} />
        </div>
      )}
    </PropertyGroup>,
    rail.linked && (
      <PropertyGroup key="linked" label="Linked">
        <PropertyList>{rail.linked}</PropertyList>
      </PropertyGroup>
    ),
    rail.source && (
      <PropertyGroup key="source" label={rail.source.label}>
        <PropertyList>{rail.source.rows}</PropertyList>
      </PropertyGroup>
    ),
  ].filter(Boolean);
  const fillClass =
    fill === 'none'
      ? styles.fillNone
      : fill === 'field'
        ? styles.fillField
        : fill === 'card'
          ? styles.fillCard
          : null;
  const shared = cn(styles.hideHeadings, styles.aligned, styles[layout]);
  if (between === 'cards') {
    return (
      <div className={cn(styles.cards, shared)}>
        {groups.map((group, i) => (
          <div key={i} className={cn(styles.card, fillClass)}>
            {group}
          </div>
        ))}
      </div>
    );
  }
  return <div className={cn(styles.card, fillClass, styles[between], shared)}>{groups}</div>;
}

/* ---------- comparisons ---------- */

function Compare({
  columns,
  perRow = 3,
}: {
  columns: { caption: string; rail: ReactNode }[];
  /** columns in a row */
  perRow?: number;
}) {
  return (
    <div className={styles.compare} style={{ '--columns': perRow } as CSSProperties}>
      {columns.map((column) => (
        <div key={column.caption} className={styles.compareColumn}>
          <div className={styles.caption}>{column.caption}</div>
          {column.rail}
        </div>
      ))}
    </div>
  );
}

function TaskCompare() {
  return (
    <Compare
      columns={[
        { caption: 'Today', rail: <TodayRail rail={LOCAL} /> },
        { caption: 'Card, stacked (decided)', rail: <CardRail rail={LOCAL} /> },
        { caption: 'Card, rows', rail: <CardRail rail={LOCAL} layout="rows" /> },
        { caption: 'Synced: today', rail: <TodayRail rail={SYNCED} /> },
        { caption: 'Synced: card, stacked', rail: <CardRail rail={SYNCED} /> },
        { caption: 'Synced: card, rows', rail: <CardRail rail={SYNCED} layout="rows" /> },
      ]}
    />
  );
}

/**
 * A task's rail, today beside the card: stacked (each name over its value) and as rows in the
 * card. A local task with most of its properties, then a synced Linear task.
 */
export const TaskRails: Story = {
  name: 'Task rail, today and the card',
  globals: { theme: 'light' },
  render: () => <TaskCompare />,
};

export const TaskRailsDark: Story = {
  name: 'Task rail, today and the card (dark)',
  globals: { theme: 'dark' },
  render: () => <TaskCompare />,
};

function TaskCases() {
  return (
    <Compare
      columns={[
        { caption: 'Local', rail: <CardRail rail={LOCAL} /> },
        { caption: 'Sparse: just made', rail: <CardRail rail={SPARSE} /> },
        { caption: 'Synced from Linear', rail: <CardRail rail={SYNCED} /> },
        { caption: 'In the trash', rail: <CardRail rail={TRASHED} /> },
      ]}
      perRow={4}
    />
  );
}

/**
 * Every task the rail draws, in the decided card: a local task; one just made (its status and
 * priority, and "+ Add" offering the rest); a synced Linear task ("No priority", its Linear group,
 * no "+ Add"); a task in the trash (nothing to add).
 */
export const TaskCasesLight: Story = {
  name: 'Task rail, every case',
  globals: { theme: 'light' },
  render: () => <TaskCases />,
};

export const TaskCasesDark: Story = {
  name: 'Task rail, every case (dark)',
  globals: { theme: 'dark' },
  render: () => <TaskCases />,
};

function FillCompare() {
  return (
    <Compare
      columns={[
        { caption: 'No fill: the mock', rail: <CardRail rail={LOCAL} fill="none" /> },
        { caption: 'field-fill, as SettingsGroup', rail: <CardRail rail={LOCAL} fill="field" /> },
        { caption: 'card in edge', rail: <CardRail rail={LOCAL} fill="card" /> },
        { caption: 'Decided: card in light, field-fill in dark', rail: <CardRail rail={LOCAL} /> },
      ]}
      perRow={4}
    />
  );
}

/**
 * The card's fill: no fill (the mock's ring alone); `SettingsGroup`'s recipe, the field's fill and
 * the control's ring with `shadow-control` under it, which in light is white on white and reads as
 * the mock does; the card ground (`card` in `edge`, as `TaskNoteCard`); and what the user decided:
 * the card ground in light, where it reads by its fill, and the field's fill in dark.
 */
export const Fill: Story = {
  name: 'The card’s fill',
  globals: { theme: 'light' },
  render: () => <FillCompare />,
};

export const FillDark: Story = {
  name: 'The card’s fill (dark)',
  globals: { theme: 'dark' },
  render: () => <FillCompare />,
};

function GroupsCompare() {
  return (
    <Compare
      columns={[
        { caption: 'Space alone', rail: <CardRail rail={SYNCED_LINKED} between="spaced" /> },
        { caption: 'A hairline (recommended)', rail: <CardRail rail={SYNCED_LINKED} /> },
        { caption: 'A card each', rail: <CardRail rail={SYNCED_LINKED} between="cards" /> },
      ]}
    />
  );
}

/** A synced task with a note linked: three groups, to show how they part. */
const SYNCED_LINKED: RailCase = {
  ...SYNCED,
  linked: (
    <PropertyField label="Note">
      <EntityPill interactive entity={{ type: 'note', title: 'Sign-up interviews' }} />
    </PropertyField>
  ),
};

/**
 * Groups without their headings (Properties, Linked, Linear): parted by space alone, by a hairline
 * in `border` (recommended), or each its own card. Each keeps its h2, hidden, so the page's outline
 * and a screen reader still name it.
 */
export const Groups: Story = {
  name: 'Groups without headings',
  globals: { theme: 'light' },
  render: () => <GroupsCompare />,
};

export const GroupsDark: Story = {
  name: 'Groups without headings (dark)',
  globals: { theme: 'dark' },
  render: () => <GroupsCompare />,
};

/**
 * A value in the card, focused from the keyboard: the pill's own ring, as anywhere else. Pointed
 * at, a pill takes its own hover: its edge a step up (`control-edge-hover`) and its words strong;
 * its fill steps to `control-fill-hover`, which in light is the card's own neutral-50, so there the
 * edge and the words carry it. The chevron of a split pill (the project, the event) is unchanged.
 * Nothing about a value changes inside the card.
 */
export const Focus: Story = {
  name: 'A value focused',
  globals: { theme: 'light' },
  render: () => (
    <div className={styles.compare}>
      <div className={styles.compareColumn}>
        <CardRail rail={LOCAL} />
      </div>
    </div>
  ),
  play: async () => {
    await userEvent.tab();
    await userEvent.tab();
  },
};

/** The rail while the task loads: the card, the names drawn, the values' pills as placeholders. */
export const Loading: Story = {
  name: 'The rail loading',
  globals: { theme: 'light' },
  render: () => (
    <Compare
      columns={[
        {
          caption: 'Loading',
          rail: (
            <CardRail
              rail={{
                properties: (
                  <>
                    {(
                      [
                        ['Status', 96],
                        ['Priority', 64],
                        ['Due', 72],
                      ] as const
                    ).map(([label, width]) => (
                      <PropertyField key={label} label={label}>
                        <Skeleton shape="circle" width={width} height={24} />
                      </PropertyField>
                    ))}
                  </>
                ),
              }}
            />
          ),
        },
        { caption: 'Loaded', rail: <CardRail rail={TRASHED} /> },
      ]}
    />
  ),
};

/* ---------- the task page ---------- */

const LOCAL_TITLE = 'Rate limit by key, not by IP';
const SYNCED_TITLE = 'Cut the sign-up form to two fields';

/** "Trashed 3m ago" under the title, as `TrashedStatus` draws it. */
function TrashedLine() {
  return (
    <div role="status" className={trashedStyles.status}>
      <Icon icon={Trash} size={14} className={trashedStyles.icon} />
      <span>Trashed 3m ago</span>
    </div>
  );
}

/** The column and the rail as `TaskPage` lays them out, the rail only where the page is wide. */
function TaskPageBody({
  rail,
  pills,
  children,
}: {
  rail: ReactNode;
  pills: ReactNode;
  children: (pills: ReactNode) => ReactNode;
}) {
  const wide = usePageSize() === 'wide';
  return (
    <div style={{ height: '100%', overflow: 'auto' }}>
      <div className={taskPage.scrollContent}>
        <div className={taskPage.page}>
          <div className={cn(taskPage.layout, styles.startAligned)}>
            <div className={taskPage.content}>{children(wide ? null : pills)}</div>
            {wide && (
              <aside className={taskPage.rail} aria-label="Task details">
                {rail}
              </aside>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface TaskScreenProps {
  kind: 'local' | 'synced' | 'trashed';
  /** today's rail, or the card */
  today?: boolean;
  width?: number;
}

function TaskScreen({ kind, today = false, width = WIDTH_WIDE }: TaskScreenProps) {
  const rail = kind === 'synced' ? SYNCED : kind === 'trashed' ? TRASHED : LOCAL;
  const title = kind === 'synced' ? SYNCED_TITLE : LOCAL_TITLE;
  const pills =
    kind === 'synced' ? (
      <PropertyRow
        properties={
          <>
            <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
              In Progress
            </PropertyValue>
            <PropertyValue glyph={<PriorityIcon priority={TaskPriority.NONE} size={12} />}>
              No priority
            </PropertyValue>
            <PropertyValue glyph={Calendar}>Dec 10</PropertyValue>
            {SYNCED_PROJECT}
          </>
        }
        links={<SyncedBadge detail="ENG-131">Linear</SyncedBadge>}
        note="Synced 2d ago"
        addItems={[]}
      />
    ) : (
      <PropertyRow
        properties={
          <>
            {kind === 'trashed' ? PILL_NOT_STARTED : PILL_STATUS}
            {PILL_HIGH}
            <DateRange start={kind === 'trashed' ? undefined : 'Dec 14'} due="Dec 18" />
            {PROJECT}
            {kind === 'local' && SCHEDULED}
          </>
        }
        links={
          kind === 'local' && (
            <EntityPill
              interactive
              prefix="Linked to"
              entity={{ type: 'event', title: 'API review', color: 'indigo' }}
            />
          )
        }
        addItems={kind === 'trashed' ? [] : (rail.add ?? [])}
      />
    );
  return (
    <ScreenFrame
      page="Tasks"
      title={title}
      actions={<DemoDetailActions />}
      width={width}
      height={760}
    >
      <TaskPageBody
        rail={today ? <TodayRail rail={rail} /> : <CardRail rail={rail} />}
        pills={pills}
      >
        {(pillRows) => (
          <>
            <div className={taskPage.titleBlock}>
              <EditorTitle size="page">{title}</EditorTitle>
              {kind === 'trashed' && <TrashedLine />}
            </div>
            {pillRows}
            <EditorContent>
              {kind === 'synced' ? (
                <p>
                  Ask for an email and a password only; the name and company move to the first
                  project’s setup.
                </p>
              ) : (
                <p>
                  Limit requests by API key instead of by client IP, so one office behind a NAT
                  doesn’t share a single budget. Keep the IP limit as a floor for unauthenticated
                  calls.
                </p>
              )}
            </EditorContent>
            {kind === 'local' && (
              <>
                <DetailSection spacing="page" tone="quiet" title="Subtasks">
                  <TaskComposerTrigger>Add subtask</TaskComposerTrigger>
                </DetailSection>
                <DetailSection spacing="page" tone="quiet" title="Task note">
                  <TaskNoteRow title={LOCAL_TITLE} updated="2h ago" />
                </DetailSection>
                <MentionsSection mentions={SAMPLE_MENTIONS} tone="quiet" spacing="page" />
              </>
            )}
          </>
        )}
      </TaskPageBody>
    </ScreenFrame>
  );
}

/** A local task's page at 1,440, the rail in the decided card: stacked, no headings, a hairline. */
export const TaskPageLocal: Story = {
  name: 'Task page, local',
  globals: { theme: 'light' },
  render: () => <TaskScreen kind="local" />,
};

export const TaskPageLocalDark: Story = {
  name: 'Task page, local (dark)',
  globals: { theme: 'dark' },
  render: () => <TaskScreen kind="local" />,
};

/** The same page today, for comparison. */
export const TaskPageLocalToday: Story = {
  name: 'Task page, local, today',
  globals: { theme: 'light' },
  render: () => <TaskScreen kind="local" today />,
};

/** A synced Linear task's page: Linear's words, "No priority", the Linear group under a hairline. */
export const TaskPageSynced: Story = {
  name: 'Task page, synced',
  globals: { theme: 'light' },
  render: () => <TaskScreen kind="synced" />,
};

export const TaskPageSyncedDark: Story = {
  name: 'Task page, synced (dark)',
  globals: { theme: 'dark' },
  render: () => <TaskScreen kind="synced" />,
};

/** A task in the trash: its values as they were, nothing to add. */
export const TaskPageTrashed: Story = {
  name: 'Task page, in the trash',
  globals: { theme: 'light' },
  render: () => <TaskScreen kind="trashed" />,
};

/**
 * The narrowest wide page (940px of page, `page-wide`): the content column narrows, the rail keeps
 * its 272px. Stacked, the values have the card's whole width, so "Thu, Dec 17, 2:00 PM" fits.
 */
export const TaskPage940: Story = {
  name: 'Task page, 940px of page',
  globals: { theme: 'light' },
  render: () => <TaskScreen kind="local" width={WIDTH_940} />,
};

export const TaskPage940Today: Story = {
  name: 'Task page, 940px of page, today',
  globals: { theme: 'light' },
  render: () => <TaskScreen kind="local" width={WIDTH_940} today />,
};

/** Just under 940px of page: the pill rows under the title, unchanged. */
export const TaskPageNarrow: Story = {
  name: 'Task page, narrow (pills, unchanged)',
  globals: { theme: 'light' },
  render: () => <TaskScreen kind="local" width={WIDTH_NARROW} />,
};

export const TaskPageNarrowSynced: Story = {
  name: 'Task page, synced, narrow (pills, unchanged)',
  globals: { theme: 'dark' },
  render: () => <TaskScreen kind="synced" width={WIDTH_NARROW} />,
};

/* ---------- the project page ---------- */

function ProjectBody({ rail, pills }: { rail: ReactNode; pills: ReactNode }) {
  const wide = usePageSize() === 'wide';
  return (
    <div className={projectPage.overview} style={{ overflow: 'auto' }}>
      <div className={projectPage.overviewContent}>
        <div className={cn(projectPage.layout, styles.startAligned)}>
          <div className={projectPage.main}>
            <div className={projectPage.titleBlock}>
              <div className={projectPage.titleRow}>
                <ProjectTile color="blue" />
                <EditorTitle size="page">Auth Overhaul</EditorTitle>
              </div>
            </div>
            {!wide && pills}
            <EditorContent>
              <p>
                Our web and mobile clients still use the implicit grant, and it is a finding in
                every security review. This project moves every first-party client to the code flow
                with PKCE and retires the implicit grant by Jul 1.
              </p>
              <h3>Done when</h3>
              <ul>
                <li>Web, iOS and Android sign in through the code flow with PKCE (S256).</li>
                <li>The implicit grant endpoint returns 410 and is gone from the SDK docs.</li>
              </ul>
            </EditorContent>
            <MentionsSection mentions={SAMPLE_MENTIONS} tone="quiet" spacing="page" />
          </div>
          {wide && (
            <aside className={projectPage.rail} aria-label="Project details">
              {rail}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

function ProjectScreen({
  synced = false,
  today = false,
  width = WIDTH_WIDE,
}: {
  synced?: boolean;
  today?: boolean;
  width?: number;
}) {
  const rail = synced ? SYNCED_PROJECT_CASE : PROJECT_CASE;
  const pills = (
    <PropertyRow
      properties={
        <>
          {PROJECT_STATUS}
          <DateRange start="Jun 1" due="Jul 1" dueTone="overdue" startPrompt={false} />
          {PROGRESS}
          {OVERDUE}
        </>
      }
      addItems={[]}
    />
  );
  return (
    <ScreenFrame
      page="Projects"
      title="Auth Overhaul"
      width={width}
      height={760}
      actions={
        <>
          <PageFavoriteButton favorite={false} />
          <PageMenuButton>
            <DropdownMenuItem>Move to trash</DropdownMenuItem>
          </PageMenuButton>
        </>
      }
    >
      <PageToolbar
        className={projectPage.tabsBar}
        start={
          <ToggleGroup
            variant="views"
            aria-label="Project"
            defaultValue="overview"
            items={[
              { value: 'overview', label: 'Overview' },
              { value: 'tasks', label: 'Tasks' },
              { value: 'notes', label: 'Notes' },
            ]}
          />
        }
      />
      <ProjectBody
        rail={today ? <TodayRail rail={rail} /> : <CardRail rail={rail} />}
        pills={pills}
      />
    </ScreenFrame>
  );
}

function ProjectCompare() {
  return (
    <Compare
      columns={[
        { caption: 'Today', rail: <TodayRail rail={PROJECT_CASE} /> },
        { caption: 'Card, stacked (decided)', rail: <CardRail rail={PROJECT_CASE} /> },
        { caption: 'Card, rows', rail: <CardRail rail={PROJECT_CASE} layout="rows" /> },
        { caption: 'Synced: today', rail: <TodayRail rail={SYNCED_PROJECT_CASE} /> },
        { caption: 'Synced: card, stacked', rail: <CardRail rail={SYNCED_PROJECT_CASE} /> },
        {
          caption: 'Synced: card, rows',
          rail: <CardRail rail={SYNCED_PROJECT_CASE} layout="rows" />,
        },
      ]}
    />
  );
}

/**
 * The project page's Overview rail, today beside the card: status, start, due (overdue), Progress
 * ("3 of 12 · 25%") and Overdue; then a project synced from Linear, with its Linear group.
 */
export const ProjectRails: Story = {
  name: 'Project rail, today and the card',
  globals: { theme: 'light' },
  render: () => <ProjectCompare />,
};

export const ProjectRailsDark: Story = {
  name: 'Project rail, today and the card (dark)',
  globals: { theme: 'dark' },
  render: () => <ProjectCompare />,
};

/** The Overview at 1,440, the rail in the card. */
export const ProjectPage: Story = {
  name: 'Project page',
  globals: { theme: 'light' },
  render: () => <ProjectScreen />,
};

export const ProjectPageDark: Story = {
  name: 'Project page (dark)',
  globals: { theme: 'dark' },
  render: () => <ProjectScreen />,
};

export const ProjectPageToday: Story = {
  name: 'Project page, today',
  globals: { theme: 'light' },
  render: () => <ProjectScreen today />,
};

/** A project synced from Linear: the Linear group under a hairline. */
export const ProjectPageSynced: Story = {
  name: 'Project page, synced',
  globals: { theme: 'light' },
  render: () => <ProjectScreen synced />,
};

/** 940px of page. */
export const ProjectPage940: Story = {
  name: 'Project page, 940px of page',
  globals: { theme: 'light' },
  render: () => <ProjectScreen width={WIDTH_940} />,
};

/** Just under 940px of page: the pill rows, unchanged. */
export const ProjectPageNarrow: Story = {
  name: 'Project page, narrow (pills, unchanged)',
  globals: { theme: 'light' },
  render: () => <ProjectScreen width={WIDTH_NARROW} />,
};

/* ---------- the sheet ---------- */

/** A task's properties in the sheet, as one list (the rail's groups' rows, no labels). */
const SHEET_ROWS = (
  <>
    {LOCAL.properties}
    {LOCAL.linked}
  </>
);

function SheetBox({ caption, children }: { caption: string; children: ReactNode }) {
  const column = useRef<HTMLDivElement>(null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <div className={styles.caption}>{caption}</div>
      <div ref={column} className={styles.sheetColumn} style={{ flex: 1 }} />
      <Sheet open>
        <SheetContent container={column}>
          <SheetHeader
            actions={
              <>
                <IconButton tone="muted" icon={More} label="More actions" />
                <IconButton tone="muted" icon={Expand} label="Open in full" />
              </>
            }
          >
            Task
          </SheetHeader>
          <SheetBody>
            <SheetItemTitle>{LOCAL_TITLE}</SheetItemTitle>
            {children}
            <SheetDivider />
            <p className={styles.text} style={{ lineHeight: 'var(--text-sm-leading)' }}>
              Limit requests by API key instead of by client IP, so one office behind a NAT doesn’t
              share a single budget.
            </p>
            <DetailSection spacing="page" tone="quiet" title="Task note">
              <TaskNoteRow title={LOCAL_TITLE} updated="2h ago" />
            </DetailSection>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function SheetCompare() {
  const add = LOCAL.add ?? [];
  return (
    <TooltipProvider>
      <div className={styles.sheetFrame}>
        <SheetBox caption="Plain list, as now (decided)">
          <div className={styles.aligned}>
            <PropertyList>{SHEET_ROWS}</PropertyList>
            <div className={styles.add}>
              <PropertyAddMenu items={add} />
            </div>
          </div>
        </SheetBox>
        <SheetBox caption="In the card, rows">
          <CardRail rail={LOCAL} layout="rows" />
        </SheetBox>
        <SheetBox caption="In the card, stacked">
          <CardRail rail={LOCAL} />
        </SheetBox>
      </div>
    </TooltipProvider>
  );
}

/**
 * The task sheet: its plain list as now (decided), beside the card around it as rows and
 * stacked. The sheet is already a panel 380px wide whose properties lead its body; a card there is
 * a frame inside a frame, and stacked pushes the description a screen down.
 */
export const SheetOptions: Story = {
  name: 'The sheet',
  globals: { theme: 'light' },
  render: () => <SheetCompare />,
};

export const SheetOptionsDark: Story = {
  name: 'The sheet (dark)',
  globals: { theme: 'dark' },
  render: () => <SheetCompare />,
};
