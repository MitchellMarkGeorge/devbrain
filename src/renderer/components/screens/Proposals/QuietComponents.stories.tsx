/**
 * A proposal, not the design system: the "Quiet" direction's building blocks on one sheet, in
 * each theme. They come out of the Tasks page (Proposals/Quiet/Tasks), which uses them:
 * everything a click acts on is the control surface, corners nest, overlays are the one glass, dark
 * mirrors light. See docs/design-system/proposals/quiet/building-blocks.md.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  CalendarDays,
  Ellipsis,
  ListFilter,
  PanelLeft,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import base from './QuietBase.module.css';
import styles from './QuietComponents.module.css';
import {
  DuePicker,
  NewMenu,
  ProjectPicker,
  QButton,
  QField,
  QSegmented,
  QTooltip,
  StatusSubmenu,
  TaskMenu,
} from './QuietComponents';

const meta = {
  title: 'Proposals/Quiet/Building blocks',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {note && <p className={styles.sectionNote}>{note}</p>}
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.specRow}>
      <span className={styles.specLabel}>{label}</span>
      {children}
    </div>
  );
}

function Specimen({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className={styles.specimen}>
      {children}
      <span className={styles.specCaption}>{caption}</span>
    </div>
  );
}

const STATES = ['', 'hover', 'pressed', 'focus', 'disabled'] as const;

function Sheet() {
  return (
    <div className={base.quiet}>
      <div className={styles.sheet}>
        <Section
          title="Buttons"
          note="Capsules: a capsule acts, a rectangle holds text. Default is the control surface, as pills and filter chips are; primary is the text colour filled, one per view (the accent stays for what is current or chosen); ghost has no surface until pointed at; destructive is red text, tinted red on hover, never solid."
        >
          <Row label="Variants">
            <QButton variant="primary" icon={Plus} keys="C">
              New task
            </QButton>
            <QButton icon={ListFilter}>Filter</QButton>
            <QButton variant="ghost">Clear</QButton>
            <QButton variant="danger" icon={Trash2}>
              Move to trash
            </QButton>
            <QButton icon={Star} label="Favorite" />
            <QButton variant="ghost" icon={Ellipsis} label="More" />
          </Row>
          <Row label="Sizes">
            <QButton size="sm" icon={Plus}>
              Small, 24
            </QButton>
            <QButton icon={Plus}>Default, 28</QButton>
            <QButton size="lg" icon={Plus}>
              Large, 32
            </QButton>
            <QButton size="sm" variant="primary">
              Join
            </QButton>
            <QButton size="lg" variant="primary" keys="⌘↵">
              Create task
            </QButton>
          </Row>
          {(['default', 'primary', 'ghost', 'danger'] as const).map((variant) => (
            <Row key={variant} label={variant === 'default' ? 'States' : ''}>
              {STATES.map((state) => (
                <QButton key={state} variant={variant} state={state || undefined}>
                  {state ? state[0].toUpperCase() + state.slice(1) : 'Rest'}
                </QButton>
              ))}
            </Row>
          ))}
          <Row label="Segmented">
            <QSegmented options={['Day', 'Week', 'Month']} value="Week" />
            <QSegmented options={['List', 'Board']} value="List" />
          </Row>
        </Section>

        <Section
          title="Fields"
          note="Rectangles with 8px corners: the control's fill and hairline, the accent's edge and a soft ring on focus, red for a value that won't do."
        >
          <Row label="States">
            <QField placeholder="Project name" />
            <QField value="Auth Overhaul" />
            <QField value="Auth Overhaul" state="focus" />
            <QField value="Auth Overhaul" state="invalid" />
          </Row>
          <Row label="Search">
            <QField icon={Search} placeholder="Search notes" width={280} />
          </Row>
        </Section>

        <Section
          title="Menus"
          note="The overlay: a step above the panel, the one glass. 12px corners and 4px padding, so items are 8px; 28px items with a 16px icon in the secondary grey, highlighted with a fill. A shortcut, a submenu's chevron or a check at the end; red only for what deletes."
        >
          <div className={styles.specimens}>
            <Specimen caption="New (the title bar's +)">
              <NewMenu />
            </Specimen>
            <Specimen caption="A task's menu, with Status open">
              <div className={styles.withSubmenu}>
                <TaskMenu />
                <StatusSubmenu />
              </div>
            </Specimen>
            <Specimen caption="Move to trash pointed at">
              <TaskMenu highlight="Move to trash" />
            </Specimen>
          </div>
        </Section>

        <Section
          title="Popovers and tooltips"
          note="Popovers are the same overlay. A picker opens with its search as the first row; the current choice is checked; creating comes last. A tooltip is the overlay at its smallest, with the action's keys."
        >
          <div className={styles.specimens}>
            <Specimen caption="Project picker">
              <ProjectPicker />
            </Specimen>
            <Specimen caption="Due date">
              <DuePicker />
            </Specimen>
            <Specimen caption="Tooltips">
              <QTooltip keys="C">New task</QTooltip>
              <QTooltip keys="⌘\">Hide sidebar</QTooltip>
              <QTooltip keys="F">Filter</QTooltip>
              <div className={styles.specRow} style={{ marginTop: 16 }}>
                <QButton icon={PanelLeft} label="Hide sidebar" state="hover" />
                <QButton icon={SlidersHorizontal}>Display</QButton>
                <QButton variant="ghost" icon={CalendarDays} label="Calendar" />
              </div>
            </Specimen>
          </div>
        </Section>
      </div>
    </div>
  );
}

/** Every building block in the dark theme. */
export const Dark: Story = {
  render: () => <Sheet />,
  globals: { theme: 'dark' },
};

/** Every building block in the light theme, which dark mirrors. */
export const Light: Story = {
  render: () => <Sheet />,
  globals: { theme: 'light' },
};
