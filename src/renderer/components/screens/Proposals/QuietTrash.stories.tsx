/**
 * A proposal, not the design system: Trash in the "Quiet" direction, built from the real
 * components. It is the Tasks page's list: the kinds as views in plain words, the rows every list
 * shares (`ListRow`, as `TrashRow`), selection with the checkbox strip and the joined tint, and the
 * selection bar floating over the rows with Restore and Delete forever.
 *
 * Compare with Screens/Trash, which shows the page today.
 */
import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectStatus, TaskStatus } from '@common/types';
import { Delete, Restore } from '../../ui/icons';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { EmptyIllustration, EmptyState } from '../../ui/EmptyState';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { EntityPill } from '../../entities/EntityPill';
import { ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { SourcePill } from '../../entities/SourcePill';
import { SelectionBar, SelectionBarAction } from '../../lists/SelectionBar';
import { TrashRow, type TrashRowData } from '../../lists/TrashRow';
import { PageContent, PageToolbar } from '../../shell/Page';
import { storyAgo } from '../../lib/story-dates';
import { ScreenFrame } from '../Shell/AppFrame';
import styles from './QuietLists.module.css';

const meta = {
  title: 'Proposals/Quiet/Trash',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

interface Item {
  id: string;
  data: TrashRowData;
  titlePills?: ReactNode;
  pills?: ReactNode;
}

const DAY = 60 * 24;

const ITEMS: Item[] = [
  {
    id: 'prj_ai',
    data: {
      entityType: 'projects',
      title: 'AI Action Items',
      color: 'green',
      archivedAt: storyAgo(DAY),
    },
    pills: (
      <Badge
        variant="outline"
        muted
        icon={<ProjectStatusIcon status={ProjectStatus.ACTIVE} size={12} />}
      >
        Active
      </Badge>
    ),
  },
  {
    id: 'tsk_summarise',
    data: {
      entityType: 'tasks',
      title: 'Summarise sprint feedback',
      status: TaskStatus.NOT_STARTED,
      archivedAt: storyAgo(DAY),
    },
    pills: <EntityPill entity={{ type: 'project', title: 'AI Action Items', color: 'green' }} />,
  },
  {
    id: 'nte_retro',
    data: {
      entityType: 'notes',
      title: 'Sprint 14 retro',
      preview: 'What went well, what to change and action items for sprint 15.',
      archivedAt: storyAgo(DAY * 3),
    },
  },
  {
    id: 'tsk_gateway',
    data: {
      entityType: 'tasks',
      title: 'Set up API Gateway',
      status: TaskStatus.COMPLETED,
      archivedAt: storyAgo(DAY * 5),
    },
    titlePills: <SourcePill>ENG-102</SourcePill>,
    pills: <EntityPill entity={{ type: 'project', title: 'API Gateway v2', color: 'amber' }} />,
  },
  {
    id: 'nte_one_on_one',
    data: {
      entityType: 'notes',
      title: 'Mitchell / Jesse 1:1 notes',
      preview: 'Agenda, follow-ups and decisions from the weekly 1:1.',
      archivedAt: storyAgo(DAY * 8),
    },
  },
  {
    id: 'tsk_rate_limit',
    data: {
      entityType: 'tasks',
      title: 'Rate-limit the token endpoint',
      status: TaskStatus.IN_PROGRESS,
      archivedAt: storyAgo(DAY * 9),
    },
    pills: <EntityPill entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />,
  },
  {
    id: 'prj_revamp',
    data: {
      entityType: 'projects',
      title: 'Marketing site refresh',
      color: 'indigo',
      archivedAt: storyAgo(DAY * 12),
    },
    pills: (
      <Badge
        variant="outline"
        muted
        icon={<ProjectStatusIcon status={ProjectStatus.ON_HOLD} size={12} />}
      >
        On hold
      </Badge>
    ),
  },
  {
    id: 'nte_spike',
    data: {
      entityType: 'notes',
      title: 'Passkeys spike',
      preview: 'WebAuthn on Electron: what works, what needs a native module.',
      archivedAt: storyAgo(DAY * 20),
    },
  },
];

const VIEWS = [
  { value: 'all', label: 'All' },
  { value: 'projects', label: 'Projects' },
  { value: 'tasks', label: 'Tasks' },
  { value: 'notes', label: 'Notes' },
];

type Kind = 'all' | TrashRowData['entityType'];

/**
 * Trash's header: the kinds as views in plain words (the current one on the control surface), and
 * Empty trash at the end. Today's Sort is left out: it offers one order, "Date trashed".
 */
function Header({
  view,
  onView,
  empty,
}: {
  view: Kind;
  onView: (kind: Kind) => void;
  empty?: boolean;
}) {
  return (
    <PageToolbar
      start={
        <ToggleGroup
          variant="views"
          aria-label="Show"
          value={view}
          onValueChange={(value: string) => onView(value as Kind)}
          items={VIEWS}
        />
      }
      end={
        <Button icon={Delete} disabled={empty}>
          Empty trash
        </Button>
      }
    />
  );
}

interface TrashProps {
  /** the frame's size: the full window by default, 960 × 640 for a compact one */
  width?: number;
  height?: number;
  /** the kind shown at first */
  view?: Kind;
  /** the rows selected at first, by id */
  selected?: string[];
  /** a row drawn pointed at, by id */
  hover?: string;
  /** nothing in the trash */
  empty?: boolean;
  /** drawn over the page: a dialog */
  children?: ReactNode;
}

/** The page: the header, then the rows, or the empty state. Rows select as on every list. */
function QuietTrash({
  width,
  height,
  view: initialView = 'all',
  selected: initial = [],
  hover,
  empty,
  children,
}: TrashProps) {
  const [view, setView] = useState<Kind>(initialView);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(initial));
  const items = empty
    ? []
    : ITEMS.filter((item) => view === 'all' || item.data.entityType === view);
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const isSelected = (index: number) => {
    const item = items[index];
    return item !== undefined && selected.has(item.id);
  };
  return (
    <ScreenFrame page="Trash" title="Trash" width={width} height={height}>
      <Header
        view={view}
        empty={empty}
        onView={(kind) => {
          setView(kind);
          setSelected(new Set());
        }}
      />
      <PageContent layout="list">
        {items.length === 0 ? (
          <EmptyState
            illustration={<EmptyIllustration name="bin" />}
            title="Nothing in the trash"
            description="Tasks, projects and notes you move to the trash stay here until you delete them."
          />
        ) : (
          <div className={styles.region}>
            <div className={styles.rows} role="grid" aria-label="Trash" aria-multiselectable>
              {items.map((item, index) => (
                <TrashRow
                  key={item.id}
                  item={item.data}
                  titlePills={item.titlePills}
                  selected={selected.has(item.id)}
                  selecting={selected.size > 0}
                  joinPrev={selected.has(item.id) && isSelected(index - 1)}
                  joinNext={selected.has(item.id) && isSelected(index + 1)}
                  state={item.id === hover ? 'hover' : undefined}
                  onSelect={() => toggle(item.id)}
                  onRestore={() => {}}
                  onDelete={() => {}}
                >
                  {item.pills}
                </TrashRow>
              ))}
              <p className={styles.footnote}>Items in the trash are kept until you delete them.</p>
            </div>
            <div className={styles.bar}>
              <SelectionBar
                open={selected.size > 0}
                count={selected.size}
                floating={false}
                aria-label="Selected items"
                showMore={false}
                onClear={() => setSelected(new Set())}
                actions={
                  <>
                    <SelectionBarAction icon={Restore} label="Restore" />
                    <SelectionBarAction icon={Delete} label="Delete forever" />
                  </>
                }
              />
            </div>
          </div>
        )}
      </PageContent>
      {children}
    </ScreenFrame>
  );
}

/** What was trashed, newest first; a note pointed at shows Restore and Delete. */
export const Default: Story = {
  name: 'Trash (dark)',
  render: () => <QuietTrash hover="nte_retro" />,
  globals: { theme: 'dark' },
};

export const Light: Story = {
  name: 'Trash (light)',
  render: () => <QuietTrash hover="nte_retro" />,
  globals: { theme: 'light' },
};

/**
 * Two rows next to each other selected: the checkbox on every row, the two joined on the accent's
 * tint, and the bar over the rows with Restore and Delete forever, both shown, so no "…".
 */
export const Selected: Story = {
  name: 'Trash, two selected',
  render: () => <QuietTrash selected={['tsk_summarise', 'nte_retro']} />,
  globals: { theme: 'dark' },
};

export const SelectedLight: Story = {
  name: 'Trash, two selected (light)',
  render: () => <QuietTrash selected={['tsk_summarise', 'nte_retro']} />,
  globals: { theme: 'light' },
};

/**
 * Delete forever from the bar asks once for them all: the confirmation, its action the destructive
 * button (the page's only red, and a dialog has no primary for what can't be undone).
 */
export const DeleteForever: Story = {
  name: 'Trash, deleting two forever',
  render: () => (
    <QuietTrash selected={['tsk_summarise', 'nte_retro']}>
      <ConfirmDialog
        open
        title="Delete 2 items forever?"
        description="2 items will be removed from the trash for good, with the subtasks of any task. Tasks and notes outside the trash that link to them are kept, without the link."
        irreversible
        actionLabel="Delete 2 items"
      />
    </QuietTrash>
  ),
  globals: { theme: 'dark' },
};

/** One kind: the Notes view. */
export const Notes: Story = {
  name: 'Trash, notes only (light)',
  render: () => <QuietTrash view="notes" />,
  globals: { theme: 'light' },
};

/** Nothing in the trash: the `bin` drawing, a line, and Empty trash disabled. */
export const Empty: Story = {
  name: 'Trash, empty',
  render: () => <QuietTrash empty />,
  globals: { theme: 'dark' },
};

export const EmptyLight: Story = {
  name: 'Trash, empty (light)',
  render: () => <QuietTrash empty />,
  globals: { theme: 'light' },
};

/** The compact window, 960 × 640: a note's preview gives way first, then the pills. */
export const Compact: Story = {
  name: 'Trash, a compact window',
  render: () => <QuietTrash width={960} height={640} selected={['tsk_gateway']} />,
  globals: { theme: 'dark' },
};
