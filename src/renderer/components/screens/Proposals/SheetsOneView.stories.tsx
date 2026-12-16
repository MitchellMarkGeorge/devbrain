import { useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TaskPriority, TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Board, BoardColumn } from '../../board/BoardColumn';
import { AddSlot } from '../../detail/AddSlot';
import { TASK_ADD_ITEMS } from '../../detail/PropertyRow';
import { TaskComposerTrigger } from '../../detail/TaskComposer';
import { TaskNoteRow } from '../../detail/TaskNoteRow';
import { MentionsSection } from '../../detail/MentionsSection';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { DemoHeader } from '../../lists/ListToolbar/fixtures';
import { LinkedTaskRow, type LinkedTaskRowData } from '../../lists/LinkedTaskRow';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
import { storyDay } from '../../lib/story-dates';
import { PageContent } from '../../shell/Page';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { CalendarDate, Meeting, More, Notes, Repeat, Time } from '../../ui/icons';
import { ProgressRing } from '../../ui/ProgressRing';
import { Sheet, SheetBody, SheetContent, SheetHeader } from '../../ui/Sheet';
import { DemoDetailActions, ScreenFrame } from '../Shell/AppFrame';
import { BOARD } from '../Tasks/data';
import { ItemDetail, type DetailItem, type DetailLayout } from './ItemDetail';
import styles from './SheetsOneView.module.css';

/**
 * A proposal, not the app: what the sheets could be if an item had one detail view, laid out by
 * its own width, in place of a page and a sheet assembled apart (`ItemDetail.tsx` says how).
 * Compare with **Screens/Sheets** and **Screens/TaskDetail**, drawn as the app is today.
 */
const meta = {
  title: 'Proposals/Sheets/One view',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;

// ---- the three kinds, as what each gives the one view ----

const SUBTASKS: LinkedTaskRowData[] = [
  { title: 'Generate code verifier', status: TaskStatus.COMPLETED, dueDate: storyDay(-6) },
  { title: 'S256 challenge', status: TaskStatus.COMPLETED, dueDate: storyDay(-5) },
  { title: 'Token exchange endpoint', status: TaskStatus.COMPLETED, dueDate: storyDay(-3) },
  { title: 'Mobile fallback', status: TaskStatus.NOT_STARTED, dueDate: storyDay(2) },
];

const TASK: DetailItem = {
  title: 'Implement OAuth2 PKCE flow',
  groups: [
    {
      label: 'Properties',
      properties: [
        {
          label: 'Status',
          value: (
            <EntityPill
              interactive
              glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}
            >
              In progress
            </EntityPill>
          ),
        },
        {
          label: 'Priority',
          value: (
            <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
              High
            </EntityPill>
          ),
        },
        {
          label: 'Start',
          value: (
            <EntityPill interactive glyph={CalendarDate}>
              Jun 15
            </EntityPill>
          ),
        },
        {
          label: 'Due',
          value: (
            <EntityPill interactive glyph={CalendarDate}>
              Jun 24
            </EntityPill>
          ),
        },
        {
          label: 'Project',
          value: (
            <EntityPill
              interactive
              entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
            />
          ),
        },
      ],
    },
    {
      label: 'Linked',
      properties: [
        {
          label: 'Event',
          value: (
            <EntityPill
              interactive
              entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
            />
          ),
        },
      ],
    },
  ],
  addItems: TASK_ADD_ITEMS.filter((i) => ['schedule', 'parent', 'pull-request'].includes(i.key)),
  description: [
    'Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile. Use an S256 challenge, a 96-character code verifier and a 10-minute lifetime for authorization codes.',
    'Keep the migration backwards-compatible for one release: both flows stay behind a feature flag until the mobile fallback ships, then the implicit flow is removed.',
  ],
  sections: [
    {
      title: 'Subtasks',
      glyph: <ProgressRing value={3} total={4} size={12} />,
      count: '3/4',
      children: (
        <>
          <div>
            {SUBTASKS.map((task) => (
              <LinkedTaskRow key={task.title} task={task} onOpen={() => undefined} />
            ))}
          </div>
          <TaskComposerTrigger>Add subtask</TaskComposerTrigger>
        </>
      ),
    },
    {
      title: 'Task note',
      children: <TaskNoteRow title="Implement OAuth2 PKCE flow" updated="2h ago" />,
    },
  ],
  after: <MentionsSection mentions={SAMPLE_MENTIONS} tone="quiet" spacing="page" />,
};

const EVENT: DetailItem = {
  title: 'Design Review',
  barColor: 'blue',
  line: (
    <div className={styles.quietLine}>
      <span className={styles.soon}>In 20m</span>
      <Button size="sm" icon={Meeting}>
        Join
      </Button>
    </div>
  ),
  groups: [
    {
      label: 'When',
      properties: [
        {
          label: 'Date',
          value: (
            <EntityPill interactive glyph={CalendarDate}>
              Mon, Jun 22
            </EntityPill>
          ),
        },
        {
          label: 'Time',
          value: (
            <>
              <EntityPill interactive glyph={Time}>
                1:00 PM
              </EntityPill>
              <EntityPill interactive>2:00 PM</EntityPill>
            </>
          ),
        },
        {
          label: 'Repeats',
          value: (
            <EntityPill interactive glyph={Repeat}>
              Every week
            </EntityPill>
          ),
        },
      ],
    },
    {
      label: 'Where',
      properties: [
        {
          label: 'Calendar',
          value: (
            <EntityPill interactive entity={{ type: 'event', title: 'Work', color: 'blue' }} />
          ),
        },
        {
          label: 'Meeting',
          value: (
            <EntityPill interactive glyph={Meeting}>
              meet.google.com/qvx-ptdm-kca
            </EntityPill>
          ),
        },
      ],
    },
  ],
  description: [
    'Walk through the user interface mockups and agree what ships in the first revamp milestone.',
  ],
  sections: [
    { title: 'Note', children: <AddSlot>Add a note</AddSlot> },
    {
      title: 'Tasks',
      count: 2,
      children: (
        <>
          <div>
            <LinkedTaskRow
              task={{
                title: 'Create user interface mockups',
                status: TaskStatus.NOT_STARTED,
                dueDate: storyDay(8),
              }}
            />
            <LinkedTaskRow
              task={{
                title: 'Write PKCE migration guide',
                status: TaskStatus.NOT_STARTED,
                dueDate: storyDay(0),
              }}
            />
          </div>
          <TaskComposerTrigger>Add task</TaskComposerTrigger>
        </>
      ),
    },
  ],
};

const NOTE: DetailItem = {
  title: 'PKCE design notes',
  line: <span className={styles.quiet}>Edited 2h ago</span>,
  pills: (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      <EntityPill interactive entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
      <EntityPill interactive glyph={<ProgressRing value={1} total={2} size={12} />}>
        2 tasks
      </EntityPill>
      <EntityPill interactive glyph={Notes}>
        4 mentions
      </EntityPill>
    </div>
  ),
  description: [
    'The verifier is 96 characters from the unreserved set, made once per sign-in and kept in memory only. The challenge is its SHA-256, base64url without padding.',
    'Authorization codes live 10 minutes and are spent on first use. A second exchange with the same code revokes the tokens the first one issued.',
    'Open question: in-app browsers that block the custom-scheme redirect. The fallback hands sign-in to the system browser and reuses the same verifier.',
  ],
};

/**
 * One table of kinds: the sheet's name, the page's place in the sidebar, and the view's content.
 * In the app this is where a kind's queries would be listed too, read by both the loader and the
 * view, in place of `EntitySheet`'s switch and `primeSheet`'s copy of each sheet's reads.
 */
const KINDS = {
  task: { name: 'Task', item: TASK, hasPage: true },
  event: { name: 'Event', item: EVENT, hasPage: false },
  note: { name: 'Note', item: NOTE, hasPage: true },
} as const;
type Kind = keyof typeof KINDS;

const LAYOUT_LABELS: Record<DetailLayout, string> = {
  compact: 'a sheet',
  column: 'a page, too narrow for the rail',
  rail: 'a page, with its rail',
};

// ---- 1. the view on a bench: one component, dragged through every width ----

function Bench({ kind, initialWidth }: { kind: Kind; initialWidth: number }) {
  const [width, setWidth] = useState(initialWidth);
  const [layout, setLayout] = useState<DetailLayout>('compact');
  return (
    <div className={styles.bench}>
      <label className={styles.benchBar}>
        Width
        <input
          type="range"
          min={380}
          max={1200}
          step={10}
          value={width}
          onChange={(event) => setWidth(Number(event.currentTarget.value))}
        />
        <span className={styles.benchReadout}>
          {width}px · {LAYOUT_LABELS[layout]}
        </span>
      </label>
      <div className={styles.benchPanel} style={{ width }}>
        <div className={styles.benchScroll} data-host={layout === 'compact' ? 'sheet' : 'page'}>
          <ItemDetail item={KINDS[kind].item} onLayoutChange={setLayout} />
        </div>
      </div>
    </div>
  );
}

/**
 * The whole idea in one picture: drag **Width**. One `ItemDetail` goes from a sheet's column
 * (380px: the 20px title, one plain list) to the page's column (560px and up: the 28px title, the
 * list two across) to the page beside its rail (940px and up), with nothing remounted. **kind**
 * swaps what it draws: an event gets a page-sized layout for free, though the app gives it no page.
 */
type BenchStory = StoryObj<{ kind: Kind; width: number }>;

export const EveryWidth: BenchStory = {
  name: 'One view at every width',
  args: { kind: 'task', width: 380 },
  argTypes: {
    kind: { control: 'inline-radio', options: Object.keys(KINDS) },
    width: { control: { type: 'range', min: 380, max: 1200, step: 10 } },
  },
  render: ({ kind, width }) => {
    return <Bench key={`${kind}:${width}`} kind={kind} initialWidth={width} />;
  },
};

export const EveryWidthColumn: BenchStory = {
  ...EveryWidth,
  name: 'One view – the page’s column (720px)',
  args: { kind: 'task', width: 720 },
};

export const EveryWidthRail: BenchStory = {
  ...EveryWidth,
  name: 'One view – the page beside its rail (1100px)',
  args: { kind: 'task', width: 1100 },
};

export const EveryWidthEvent: BenchStory = {
  ...EveryWidth,
  name: 'One view – an event, as a page would draw it',
  args: { kind: 'event', width: 1100 },
};

// ---- 2. beside the board: the docked sheet, its edge dragged ----

const SHEET_MIN = 380;
const SHEET_MAX = 560;
const clamp = (width: number) => Math.min(SHEET_MAX, Math.max(SHEET_MIN, Math.round(width)));

/**
 * The sheet's left edge, in the 8px between the two panels: drag it (or ← → on it) to give the
 * sheet 380 to 560px. The page narrows by as much; the view in the sheet just has more room.
 */
function SheetResizer({ width, onChange }: { width: number; onChange: (width: number) => void }) {
  const { sheetContainer } = useWorkspaceShell();
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  if (!sheetContainer) return null;
  // the column's own width transition is for opening and closing, not for a drag
  const columnOf = (event: PointerEvent<HTMLDivElement>) => event.currentTarget.parentElement;
  const end = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    setDragging(false);
    columnOf(event)?.style.removeProperty('transition');
  };
  return createPortal(
    <div
      className={styles.resizer}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sheet"
      aria-valuemin={SHEET_MIN}
      aria-valuemax={SHEET_MAX}
      aria-valuenow={width}
      tabIndex={0}
      data-dragging={dragging ? '' : undefined}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
        setDragging(true);
        columnOf(event)?.style.setProperty('transition', 'none');
      }}
      onPointerMove={(event) => {
        if (drag.current) onChange(clamp(drag.current.width + drag.current.x - event.clientX));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onChange(SHEET_MIN)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') onChange(clamp(width + 20));
        if (event.key === 'ArrowRight') onChange(clamp(width - 20));
        if (event.key === 'Home') onChange(SHEET_MIN);
        if (event.key === 'End') onChange(SHEET_MAX);
      }}
    />,
    sheetContainer,
  );
}

function DockedSheet({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { sheetContainer } = useWorkspaceShell();
  if (!sheetContainer) return null;
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent container={sheetContainer}>{children}</SheetContent>
    </Sheet>
  );
}

function BoardWithSheet({ sheetWidth }: { sheetWidth: number }) {
  const [width, setWidth] = useState(sheetWidth);
  const [open, setOpen] = useState<string | null>('Implement OAuth2 PKCE flow');
  // the last task shown stays drawn while the sheet slides out
  const [shown, setShown] = useState('Implement OAuth2 PKCE flow');
  const show = (title: string) => {
    setShown(title);
    setOpen(title);
  };
  const column = (status: TaskStatus, tasks: (typeof BOARD)['notStarted'], add = true) => (
    <BoardColumn
      status={status}
      tasks={tasks}
      add={add}
      onOpen={(task) => show(task.title)}
      cardProps={(task) => ({ lifted: task.title === open })}
    />
  );
  return (
    <ScreenFrame
      page="Tasks"
      title="Tasks"
      style={{ '--sheet-width': `${width}px` } as CSSProperties}
    >
      <DemoHeader view="all" layout="board" />
      <PageContent layout="list">
        <Board>
          {column(TaskStatus.NOT_STARTED, BOARD.notStarted)}
          {column(TaskStatus.IN_PROGRESS, BOARD.inProgress)}
          {column(TaskStatus.COMPLETED, BOARD.completed, false)}
        </Board>
      </PageContent>
      <DockedSheet open={open !== null} onClose={() => setOpen(null)}>
        <SheetHeader
          actions={<IconButton tone="muted" icon={More} label="More actions" />}
          onOpenAsPage={KINDS.task.hasPage ? () => undefined : undefined}
        >
          {KINDS.task.name}
        </SheetHeader>
        <SheetBody>
          {/* the host says what it is; the view does the rest */}
          <ItemDetail item={{ ...TASK, title: shown }} density="compact" />
        </SheetBody>
      </DockedSheet>
      {open !== null && <SheetResizer width={width} onChange={setWidth} />}
    </ScreenFrame>
  );
}

/**
 * In the app: the task's sheet beside the board, drawn by the same `ItemDetail` with
 * `density="compact"`. Its left edge drags (380 to 560px, double-click to reset; ← → with the
 * keyboard), which costs nothing once the content lays itself out by width. Click another card:
 * the sheet stays and its content changes. Its card is lifted, as today.
 */
type BoardStory = StoryObj<{ sheetWidth: number }>;

export const BesideTheBoard: BoardStory = {
  name: 'Beside the board – the sheet, resizable',
  args: { sheetWidth: SHEET_MIN },
  argTypes: {
    sheetWidth: { control: { type: 'range', min: SHEET_MIN, max: SHEET_MAX, step: 10 } },
  },
  render: ({ sheetWidth }) => {
    return <BoardWithSheet key={sheetWidth} sheetWidth={sheetWidth} />;
  },
};

export const BesideTheBoardWide: BoardStory = {
  ...BesideTheBoard,
  name: 'Beside the board – dragged to 520px',
  args: { sheetWidth: 520 },
};

export const BesideTheBoardDark: BoardStory = {
  ...BesideTheBoard,
  name: 'Beside the board – dark',
  globals: { theme: 'dark' },
};

// ---- 3. the same view as the item's page ----

/**
 * ⤢ from the sheet: the task's page, the same `ItemDetail` with `density="page"`. The rail shows
 * because the page's panel is 940px or wider; **window** narrows the frame until it folds into
 * the list above the description, which is the layout the sheet draws at 20px.
 */
type PageStory = StoryObj<{ window: number }>;

export const AsItsPage: PageStory = {
  name: 'As its page – the same view',
  args: { window: 1440 },
  argTypes: { window: { control: 'inline-radio', options: [1440, 1180, 960] } },
  render: ({ window }) => {
    return (
      <ScreenFrame
        key={window}
        width={window}
        page="Tasks"
        title={TASK.title}
        actions={<DemoDetailActions />}
      >
        <div style={{ height: '100%', overflow: 'auto' }}>
          <ItemDetail item={TASK} density="page" />
        </div>
      </ScreenFrame>
    );
  },
};

export const AsItsPageNarrow: PageStory = {
  ...AsItsPage,
  name: 'As its page – a compact window',
  args: { window: 960 },
};
