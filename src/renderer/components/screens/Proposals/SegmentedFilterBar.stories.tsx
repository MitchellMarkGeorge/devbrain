import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { DemoHeader, type DemoHeaderProps } from '../../lists/ListToolbar/fixtures';
import { TooltipProvider } from '../../ui/Tooltip';
import { SegmentedFilterBar } from './SegmentedFilterBar';

/*
 * A proposal for the filters' row: the filters that are set in a bar of their own, each a squared
 * chip in segments ("[icon] Priority │ High │ ×"), then "+" and, at the bar's end, "Clear". Drawn
 * in the real header (`DemoHeader`) over the real menus; every control works. The write-up:
 * docs/design-system/proposals/segmented-filter-bar.md.
 */

const meta = {
  title: 'Proposals/Segmented filter bar',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const THREE = {
  priority: [String(TaskPriority.HIGH), String(TaskPriority.MEDIUM)],
  due: 'overdue',
  project: ['Auth Overhaul'],
};

const EVERY = {
  ...THREE,
  source: 'external',
  project: ['Auth Overhaul', 'API Gateway v2', 'none'],
};

function Header({
  width = 1100,
  height = 96,
  proposed = true,
  operator,
  caption,
  ...header
}: DemoHeaderProps & {
  width?: number;
  height?: number;
  /** the proposed bar (the default), or today's row */
  proposed?: boolean;
  operator?: boolean;
  caption?: string;
}) {
  return (
    <div style={{ width, minHeight: height, paddingTop: 16, background: 'var(--panel)' }}>
      {caption && (
        <div
          style={{
            padding: '0 var(--space-4) var(--space-2)',
            color: 'var(--muted-foreground)',
            font: 'var(--font-weight-medium) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
          }}
        >
          {caption}
        </div>
      )}
      <DemoHeader
        {...header}
        row={
          proposed
            ? (filters) => <SegmentedFilterBar {...filters} operator={operator} />
            : undefined
        }
      />
    </div>
  );
}

/** Today's row, then the proposed bar, then the bar with "is" between a field and its value. */
export const BeforeAndAfter: Story = {
  render: () => (
    <TooltipProvider>
      <div
        style={{ display: 'grid', gap: 24, background: 'var(--canvas)', padding: 24, width: 1148 }}
      >
        <Header caption="Today" proposed={false} filters={THREE} />
        <Header caption="Proposed" filters={THREE} />
        <Header caption="Proposed, with “is”" filters={THREE} operator />
      </div>
    </TooltipProvider>
  ),
};

/** Three filters set, as a page usually has at most. */
export const Bar: Story = {
  render: () => (
    <TooltipProvider>
      <Header filters={THREE} />
    </TooltipProvider>
  ),
};

/** "is" for one value and "is any of" for several, in a segment of their own. */
export const WithOperator: Story = {
  render: () => (
    <TooltipProvider>
      <Header filters={THREE} operator />
    </TooltipProvider>
  ),
};

/** Every field of the sample header, Project holding three values ("Auth Overhaul +2"). */
export const EveryField: Story = {
  render: () => (
    <TooltipProvider>
      <Header filters={EVERY} height={130} />
    </TooltipProvider>
  ),
};

/** A narrow window: the chips wrap inside the bar. */
export const Narrow: Story = {
  render: () => (
    <TooltipProvider>
      <Header filters={THREE} width={560} height={130} />
    </TooltipProvider>
  ),
};
