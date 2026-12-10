/**
 * A proposal, not the design system: Search (⌘K) in the "Quiet" direction, built from the real
 * components, in the window at its real size over a page. It is the palette's pattern
 * (building-blocks.md, "Command palette"), at the size it is today: the search with no box, the
 * scopes as plain words, the results grouped by kind as 36px rows, and the keys in the foot. Every
 * state the search dialog has today: at rest (Recent and Go to), results, one scope, nothing found
 * and a search that failed. A task's result names its project at the end, so two tasks with the
 * same words can be told apart; when nothing is found, New task and New note are rows to move to
 * with the keys rather than buttons.
 *
 * Compare with Screens/Search, which shows the palette today.
 */
import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import {
  Add,
  Calendar,
  Failed,
  Focus,
  Home,
  Notes,
  Projects,
  Settings,
  Tasks,
  Trash,
} from '../../ui/icons';
import { Button } from '../../ui/Button';
import { ColourBar } from '../../ui/ColourBar';
import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandHint,
  CommandInput,
  CommandItem,
  CommandList,
  CommandMatch,
  CommandToolbar,
} from '../../ui/Command';
import { EmptyIllustration, EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Kbd } from '../../ui/Kbd';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { SourcePill } from '../../entities/SourcePill';
import { StatusIcon } from '../../entities/StatusIcon';
import { DemoHeader } from '../../lists/ListToolbar/fixtures';
import { TaskList } from '../../lists/TaskList';
import { PageContent, PageToolbar } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import { LIST_TASKS } from '../Tasks/data';

const meta = {
  title: 'Proposals/Quiet/Search',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

interface Row {
  value: string;
  title: string;
  icon: ReactNode;
  /** a synced task's key, after the title */
  source?: string;
  /** a note's or project's matching words, on a second line */
  snippet?: string;
  meta?: ReactNode;
  /** a Go to row's or an action's keys */
  shortcut?: string;
}
interface Group {
  value: string;
  count?: number;
  items: Row[];
}

const status = (value: TaskStatus) => <StatusIcon status={value} />;
const glyph = (icon: typeof Notes, color?: string) => (
  <Icon icon={icon} style={color ? { color } : undefined} />
);
const bar = (color: string) => (
  <span style={{ display: 'grid', placeItems: 'center', width: 16 }}>
    <ColourBar color={color} height={14} />
  </span>
);

/** "pkce" typed: what matched, by kind, with the counts the scopes show. */
const RESULTS: Group[] = [
  {
    value: 'Tasks',
    count: 3,
    items: [
      {
        value: 'eng-124',
        title: 'Implement OAuth2 PKCE flow',
        icon: status(TaskStatus.IN_PROGRESS),
        source: 'ENG-124',
        meta: 'Auth Overhaul',
      },
      {
        value: 'guide',
        title: 'Write PKCE migration guide',
        icon: status(TaskStatus.NOT_STARTED),
        meta: 'Auth Overhaul',
      },
      {
        value: 'eng-138',
        title: 'Add PKCE end-to-end tests',
        icon: status(TaskStatus.NOT_STARTED),
        source: 'ENG-138',
        meta: 'Auth Overhaul',
      },
    ],
  },
  {
    value: 'Notes',
    count: 2,
    items: [
      {
        value: 'design-notes',
        title: 'PKCE design notes',
        icon: glyph(Notes),
        snippet:
          '…S256 challenge, 96-character verifier and a 10-minute code TTL, behind a PKCE feature flag…',
      },
      {
        value: 'adr',
        title: 'Architecture ADR #4 — PKCE',
        icon: glyph(Notes),
        snippet: '…adopt PKCE for every public client and retire the implicit flow…',
      },
    ],
  },
  {
    value: 'Projects',
    count: 1,
    items: [
      {
        value: 'auth',
        title: 'Auth Overhaul',
        icon: glyph(Projects, 'var(--swatch-blue)'),
        snippet: '…moves every first-party client to the code flow with PKCE (S256)…',
      },
    ],
  },
  {
    value: 'Events',
    count: 1,
    items: [
      {
        value: 'review',
        title: 'Auth Overhaul Design Review',
        icon: bar('blue'),
        snippet: '…walk through the PKCE rollout plan…',
        meta: 'Tue, Jun 23',
      },
    ],
  },
];

/** What can be done with the query when nothing matched: rows, the first highlighted. */
const actions = (query: string): Group => ({
  value: 'Actions',
  items: [
    { value: 'new-task', title: `New task “${query}”`, icon: glyph(Add), shortcut: '⌘↵' },
    { value: 'new-note', title: `New note “${query}”`, icon: glyph(Notes) },
  ],
});

/** Nothing typed: what was opened last, then the pages with their keys. */
const AT_REST: Group[] = [
  {
    value: 'Recent',
    count: 4,
    items: [
      {
        value: 'r-pkce',
        title: 'Implement OAuth2 PKCE flow',
        icon: status(TaskStatus.IN_PROGRESS),
        source: 'ENG-124',
        meta: 'Due Wed',
      },
      { value: 'r-notes', title: 'PKCE design notes', icon: glyph(Notes), meta: '2h ago' },
      {
        value: 'r-1on1',
        title: 'Mitchell / Jesse 1:1',
        icon: bar('green'),
        meta: 'Today, 10:30 AM',
      },
      {
        value: 'r-auth',
        title: 'Auth Overhaul',
        icon: glyph(Projects, 'var(--swatch-blue)'),
        meta: 'Due Jul 1',
      },
    ],
  },
  {
    value: 'Go to',
    items: [
      { value: 'g-home', title: 'Home', icon: glyph(Home), shortcut: 'G H' },
      { value: 'g-focus', title: 'Focus', icon: glyph(Focus), shortcut: 'G F' },
      { value: 'g-tasks', title: 'Tasks', icon: glyph(Tasks), shortcut: 'G T' },
      { value: 'g-projects', title: 'Projects', icon: glyph(Projects), shortcut: 'G P' },
      { value: 'g-notes', title: 'Notes', icon: glyph(Notes), shortcut: 'G N' },
      { value: 'g-calendar', title: 'Calendar', icon: glyph(Calendar), shortcut: 'G C' },
      { value: 'g-settings', title: 'Settings', icon: glyph(Settings), shortcut: 'G S' },
      { value: 'g-trash', title: 'Trash', icon: glyph(Trash), shortcut: 'G X' },
    ],
  },
];

type Scope = 'all' | 'tasks' | 'notes' | 'projects' | 'events';

interface PaletteProps {
  query: string;
  groups: Group[];
  scope?: Scope;
  /** the scopes' counts; none while nothing is typed */
  counts?: Record<Scope, number>;
  /** in place of the list: nothing found, or a search that failed */
  empty?: ReactNode;
}

function Palette({
  query: initialQuery,
  groups,
  scope: initialScope = 'all',
  counts,
  empty,
}: PaletteProps) {
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState<Scope>(initialScope);
  return (
    <CommandDialog open modal={false}>
      <Command
        bare
        items={groups}
        filter={null}
        value={query}
        onValueChange={(next: string) => setQuery(next)}
      >
        <CommandInput
          placeholder="Search tasks, notes, projects and events…"
          trailing={<Kbd variant="raised">Esc</Kbd>}
        />
        <CommandToolbar>
          <ToggleGroup
            variant="views"
            aria-label="Result type"
            value={scope}
            onValueChange={(value: string) => setScope(value as Scope)}
            items={[
              { value: 'all', label: 'All', count: counts?.all },
              { value: 'tasks', label: 'Tasks', icon: Tasks, count: counts?.tasks },
              { value: 'notes', label: 'Notes', icon: Notes, count: counts?.notes },
              { value: 'projects', label: 'Projects', icon: Projects, count: counts?.projects },
              { value: 'events', label: 'Events', icon: Calendar, count: counts?.events },
            ]}
          />
        </CommandToolbar>
        {/* nothing found, with the action rows under it: the message stands above the list, as
            Command's empty slot shows only while the list has no rows */}
        {empty &&
          (groups.length > 0 ? (
            <div style={{ ['--empty-illustration-surface' as string]: 'var(--dialog)' }}>
              {empty}
            </div>
          ) : (
            <CommandEmpty>{empty}</CommandEmpty>
          ))}
        <CommandList>
          {(group: Group) => (
            <CommandGroup
              key={group.value}
              items={group.items}
              label={group.value}
              count={group.count}
            >
              <CommandCollection>
                {(item: Row) => (
                  <CommandItem
                    key={item.value}
                    value={item}
                    variant="result"
                    icon={item.icon}
                    shortcut={item.shortcut}
                    trailing={item.source && <SourcePill>{item.source}</SourcePill>}
                    description={item.snippet && <CommandMatch text={item.snippet} query={query} />}
                    meta={item.meta}
                  >
                    <CommandMatch text={item.title} query={query} />
                  </CommandItem>
                )}
              </CommandCollection>
            </CommandGroup>
          )}
        </CommandList>
        <CommandFooter>
          <CommandHint keys="↑↓">Navigate</CommandHint>
          <CommandHint keys="↵">Open</CommandHint>
          <CommandHint keys="Tab">Next scope</CommandHint>
        </CommandFooter>
      </Command>
    </CommandDialog>
  );
}

/** The page under the palette: the Tasks page as the proposal draws it. */
function Behind({
  width,
  height,
  children,
}: {
  width?: number;
  height?: number;
  children: ReactNode;
}) {
  return (
    <div style={{ position: 'relative', width: width ?? 1440, height: height ?? 1024 }}>
      <ScreenFrame page="Tasks" title="Tasks" width={width} height={height}>
        <PageToolbar start={<DemoHeader />} />
        <PageContent layout="list">
          <TaskList tasks={LIST_TASKS} />
        </PageContent>
      </ScreenFrame>
      {children}
    </div>
  );
}

const PKCE_COUNTS: Record<Scope, number> = { all: 7, tasks: 3, notes: 2, projects: 1, events: 1 };

/** Nothing typed: Recent (what was opened last), then Go to, each page with its keys. */
export const AtRest: Story = {
  name: 'Search, nothing typed (dark)',
  render: () => (
    <Behind>
      <Palette query="" groups={AT_REST} />
    </Behind>
  ),
  globals: { theme: 'dark' },
};

export const AtRestLight: Story = {
  name: 'Search, nothing typed (light)',
  render: () => (
    <Behind>
      <Palette query="" groups={AT_REST} />
    </Behind>
  ),
  globals: { theme: 'light' },
};

/**
 * "pkce" typed: the results by kind, each kind's count in its scope, the first highlighted; the
 * match in the title colour and semibold; then what can be done with the query.
 */
export const Results: Story = {
  name: 'Search, results (dark)',
  render: () => (
    <Behind>
      <Palette query="pkce" groups={RESULTS} counts={PKCE_COUNTS} />
    </Behind>
  ),
  globals: { theme: 'dark' },
};

export const ResultsLight: Story = {
  name: 'Search, results (light)',
  render: () => (
    <Behind>
      <Palette query="pkce" groups={RESULTS} counts={PKCE_COUNTS} />
    </Behind>
  ),
  globals: { theme: 'light' },
};

/** Tab moves to the next scope: Tasks alone. */
export const OneScope: Story = {
  name: 'Search, one scope: Tasks',
  render: () => (
    <Behind>
      <Palette query="pkce" scope="tasks" groups={[RESULTS[0]!]} counts={PKCE_COUNTS} />
    </Behind>
  ),
  globals: { theme: 'dark' },
};

/**
 * Nothing found: the `search` drawing, what to try, and what can still be done with the query,
 * as rows, the first highlighted (not buttons inside the empty state, as today).
 */
export const NoResults: Story = {
  name: 'Search, nothing found',
  render: () => (
    <Behind>
      <Palette
        query="oauth3"
        counts={{ all: 0, tasks: 0, notes: 0, projects: 0, events: 0 }}
        groups={[actions('oauth3')]}
        empty={
          <EmptyState
            placement="inline"
            illustration={<EmptyIllustration name="search" />}
            title="No results for “oauth3”"
            description="Try fewer words, or check the spelling. Items in the trash aren’t searched."
          />
        }
      />
    </Behind>
  ),
  globals: { theme: 'dark' },
};

export const NoResultsLight: Story = {
  ...NoResults,
  name: 'Search, nothing found (light)',
  globals: { theme: 'light' },
};

/** The search couldn't run: the failure's icon in its tile, and Retry. */
export const SearchFailed: Story = {
  name: 'Search, failed',
  render: () => (
    <Behind>
      <Palette
        query="pkce"
        groups={[]}
        empty={
          <EmptyState
            placement="inline"
            icon={Failed}
            title="Search failed"
            description="Something went wrong searching this workspace."
            action={<Button size="sm">Retry</Button>}
          />
        }
      />
    </Behind>
  ),
  globals: { theme: 'dark' },
};

/** The compact window, 960 × 640: the palette keeps its width and the list scrolls. */
export const Compact: Story = {
  name: 'Search, a compact window',
  render: () => (
    <Behind width={960} height={640}>
      <Palette query="pkce" groups={RESULTS} counts={PKCE_COUNTS} />
    </Behind>
  ),
  globals: { theme: 'dark' },
};
