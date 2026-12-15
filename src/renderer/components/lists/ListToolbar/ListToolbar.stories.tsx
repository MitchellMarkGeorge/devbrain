import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { TooltipProvider } from '../../ui/Tooltip';
import { useState } from 'react';
import { Projects as ProjectsIcon } from '../../ui/icons';
import { ProjectGlyph } from '../../entities/ProjectPicker';
import { ListFilterButton } from './ListToolbar';
import { DemoHeader, type DemoHeaderProps } from './fixtures';

/*
 * The list pages' header: the views (`ToggleGroup variant="views"`), then `ListFilterButton` and
 * `ListDisplay` in a `PageToolbar`, and under it, only while filters are set, `ListFilterRow`; over
 * sample choices (`fixtures.tsx`). Every control works.
 */

const meta = {
  title: 'Lists/ListToolbar',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Toolbar({
  width = 1100,
  height = 80,
  ...header
}: DemoHeaderProps & {
  width?: number;
  /** room under the row for an open menu */
  height?: number;
}) {
  return (
    <TooltipProvider>
      <div style={{ width, minHeight: height, paddingTop: 16, background: 'var(--panel)' }}>
        <DemoHeader {...header} />
      </div>
    </TooltipProvider>
  );
}

const FILTERED = { priority: [String(TaskPriority.HIGH)], source: 'external' };

/** Nothing filtered: the views, and Filter and Display at the end. */
export const Tasks: Story = { render: () => <Toolbar /> };

/**
 * The Filter menu over fields that hold several values, "any of these": a field's item names two
 * ("High, Medium") and from three counts the rest ("Auth Overhaul +2"). In a field's submenu the
 * values are checkboxes (radio buttons for a field that holds one value, as Due and Source do)
 * and picking one leaves the menu open; "Any" unticks them all.
 */
export const SeveralValuesMenu: Story = {
  render: () => (
    <Toolbar
      height={640}
      filters={{
        priority: [String(TaskPriority.HIGH), String(TaskPriority.MEDIUM)],
        project: ['Auth Overhaul', 'API Gateway v2', 'none'],
      }}
      open="filter"
    />
  ),
};

/** The Filter menu: an item for each field, showing what it is filtered to and opening its values. */
export const FilterMenu: Story = {
  render: () => <Toolbar height={640} filters={FILTERED} open="filter" />,
};

/** Display: the layout, the grouping, and the sort with its direction. */
export const Display: Story = {
  render: () => <Toolbar height={260} open />,
};

/** The board orders and groups itself: Display names the layout and says why. */
export const Board: Story = {
  render: () => <Toolbar height={200} view="all" layout="board" open />,
};

/** Projects: their views; Due and Source, neither with a search row; no grouping. */
export const Projects: Story = {
  render: () => <Toolbar list="projects" layout="cards" />,
};

function Header({ filters }: { filters?: Record<string, string | string[]> }) {
  return (
    <TooltipProvider>
      <div style={{ width: 1100, minHeight: 120, padding: 16, background: 'var(--panel)' }}>
        <DemoHeader filters={filters} />
      </div>
    </TooltipProvider>
  );
}

/**
 * The Quiet header (`ToggleGroup variant="views"`, then Filter and Display): the views as plain words, the current
 * one on the control surface, which slides to the one chosen. No counts; nothing filtered, so no
 * second row.
 */
export const QuietHeader: Story = { name: 'Quiet header', render: () => <Header /> };
export const QuietHeaderLight: Story = {
  name: 'Quiet header (light)',
  globals: { theme: 'light' },
  render: () => <Header />,
};

/**
 * Filters set: a row of their own under the views (`ListFilterRow`), a chip each (the field's
 * icon and name, a thin line, the value's glyph and **High**, then its ×), then "+ Filter" and
 * "Clear". The row wraps rather than hiding chips.
 */
export const QuietFiltered: Story = {
  name: 'Quiet header, filtered',
  render: () => <Header filters={FILTERED} />,
};
export const QuietFilteredDark: Story = {
  name: 'Quiet header, filtered (dark)',
  globals: { theme: 'dark' },
  render: () => <Header filters={FILTERED} />,
};
export const QuietFilteredLight: Story = {
  name: 'Quiet header, filtered (light)',
  globals: { theme: 'light' },
  render: () => <Header filters={FILTERED} />,
};

/** Reduced motion: the views' surface moves to the one chosen at once. */
export const ReducedMotion: Story = {
  ...QuietFiltered,
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};

const EVERY_KIND = {
  priority: [String(TaskPriority.HIGH), String(TaskPriority.MEDIUM)],
  due: 'overdue',
  source: 'external',
  project: ['Auth Overhaul', 'API Gateway v2', 'AI Action Items'],
};

/**
 * The chips' glyphs: one per value named ("High, Medium" draws two, "Auth Overhaul +2" one), Overdue
 * in its tone, and none where the value's glyph is the field's own icon (Source's Synced: one cloud).
 */
export const ChipGlyphs: Story = {
  name: 'Chip glyphs',
  render: () => <Header filters={EVERY_KIND} />,
};
export const ChipGlyphsLight: Story = {
  name: 'Chip glyphs (light)',
  globals: { theme: 'light' },
  render: () => <Header filters={EVERY_KIND} />,
};

const SEARCHED = ['Auth Overhaul', 'API Gateway v2', 'Analytics', 'Admin Console'];

/**
 * A field whose search the app answers (`query`, `onQueryChange`): the menu shows `options` as
 * given, here the projects whose names start with what is typed, the one filtered to kept first.
 * Typing "zz" finds nothing; `searching` would say "Searching…" until the app answers.
 */
export const AppSearch: Story = {
  render: function AppSearch() {
    const [query, setQuery] = useState('');
    const [value, setValue] = useState<string[]>(['Auth Overhaul']);
    const found = SEARCHED.filter((name) => name.toLowerCase().startsWith(query.toLowerCase()));
    const options = [...value, ...found.filter((name) => !value.includes(name))];
    return (
      <div style={{ minHeight: 420, padding: 16, display: 'flex', justifyContent: 'flex-end' }}>
        <ListFilterButton
          defaultOpen
          onClear={() => setValue([])}
          fields={[
            {
              id: 'project',
              label: 'Project',
              icon: ProjectsIcon,
              search: 'Search projects…',
              query,
              onQueryChange: setQuery,
              options: options.map((name) => ({
                value: name,
                label: name,
                icon: <ProjectGlyph color="blue" />,
              })),
              multiple: true,
              value,
              onChange: setValue,
            },
          ]}
        />
      </div>
    );
  },
};
