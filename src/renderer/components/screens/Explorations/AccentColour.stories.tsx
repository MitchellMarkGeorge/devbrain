import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus } from 'lucide-react';
import { TaskList } from '../../lists/TaskList';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Switch } from '../../ui/Switch';
import { LIST_TASKS } from '../Tasks/data';

/**
 * An exploration, not part of the design system: what DevBrain would look like with an accent
 * colour, neutral beside violet and blue. The accent takes `primary` (the filled button, a checked
 * checkbox, the switch) and the focus rings; everything else stays as it
 * is. Pick the theme in the toolbar. The toolbar's Accent shows any other story with one.
 */
const meta = {
  title: 'Explorations/Accent colour',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

type Accent = 'none' | 'violet' | 'blue';

const ACCENTS: { accent: Accent; name: string; steps: string }[] = [
  { accent: 'none', name: 'Neutral (today)', steps: 'neutral-200 dark · neutral-900 light' },
  { accent: 'violet', name: 'Violet', steps: 'violet-400 dark · violet-600 light' },
  { accent: 'blue', name: 'Blue', steps: 'blue-400 dark · blue-600 light' },
];

const page: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: 'var(--space-6)',
  padding: 'var(--space-6)',
  minHeight: '100vh',
  background: 'var(--background)',
};

const column: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
  minWidth: 0,
};

const card: CSSProperties = {
  background: 'var(--card)',
  boxShadow: '0 0 0 1px var(--edge)',
  borderRadius: 'var(--radius-lg)',
  padding: 'var(--space-4)',
};

const label: CSSProperties = {
  fontSize: 'var(--text-xs)',
  color: 'var(--muted-foreground)',
  margin: '0 0 var(--space-2)',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p style={label}>{title}</p>
      {children}
    </div>
  );
}

// the tasks screen's rows, two selected and the next one focused, as a keyboard user sees them
const TASKS = LIST_TASKS.slice(0, 5);

function AccentColumn({ accent, name, steps }: (typeof ACCENTS)[number]) {
  const [selected, setSelected] = useState<string[]>(TASKS.slice(0, 2).map((t) => t.id));
  return (
    <div data-accent={accent === 'none' ? undefined : accent} style={column}>
      <div>
        <p
          style={{
            margin: 0,
            fontWeight: 'var(--font-weight-medium)',
            color: 'var(--foreground-strong)',
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
          }}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: 3,
              background: 'var(--primary)',
              boxShadow: '0 0 0 1px var(--edge)',
            }}
          />
          {name}
        </p>
        <p style={{ ...label, margin: 'var(--space-1) 0 0' }}>{steps}</p>
      </div>

      <Section title="Task list: two selected, the third focused">
        <div
          style={{
            ...card,
            padding: 'var(--space-1)',
            height: 'calc(5 * var(--row-height) + 2 * var(--space-1))',
          }}
        >
          <TaskList
            tasks={TASKS}
            selected={selected}
            onSelectedChange={setSelected}
            states={{ 2: 'focus' }}
            selectionBar={false}
          />
        </div>
      </Section>

      <Section title="Buttons">
        <div style={{ ...card, display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Button variant="primary" icon={Plus}>
            Create task
          </Button>
          <Button>Cancel</Button>
          <Button
            style={{
              borderColor: 'var(--ring)',
              boxShadow: '0 0 0 3px color-mix(in oklab, var(--ring) 50%, transparent)',
            }}
          >
            Focused
          </Button>
        </div>
      </Section>

      <Section title="Checkbox and switch">
        <div style={{ ...card, display: 'flex', gap: 'var(--space-4)', alignItems: 'center' }}>
          <Checkbox defaultChecked aria-label="Checked" />
          <Checkbox aria-label="Unchecked" />
          <Switch defaultChecked>Create another</Switch>
        </div>
      </Section>
    </div>
  );
}

/** Neutral, violet and blue side by side, in the toolbar's theme */
export const SideBySide: Story = {
  name: 'Side by side',
  render: () => (
    <div style={page}>
      {ACCENTS.map((a) => (
        <AccentColumn key={a.accent} {...a} />
      ))}
    </div>
  ),
};
