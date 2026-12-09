/**
 * A proposal, not the design system: notes and projects in the "Quiet" direction, as rows and
 * cards, shared by Home, the Notes and Projects pages and a project's page. A row is the task
 * row's line (36px, inset, no dividers); a card is a rectangle with the field's fill and edge.
 * Their relations are pills on the control surface, as a task's are. Nothing in the app imports it.
 */
import type { ReactNode } from 'react';
import { ProjectStatus, TaskStatus } from '@common/types';
import { Calendar, ChevronDown, Notes, Projects } from '../../ui/Icon/icons';
import { StatusIcon } from '../../entities/StatusIcon';
import { ProjectStatusIcon, PROJECT_STATUS_LABELS } from '../../entities/ProjectStatusIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { ProgressRing } from '../../ui/ProgressRing';
import { useFormat } from '../../lib/format';
import { resolveColor } from '../../types';
import type { SampleNote } from '../../notes/NoteCard/fixtures';
import type { SampleProjectWithStats } from '../../projects/ProjectCard/fixtures';
import base from './QuietBase.module.css';
import rows from './QuietTasks.module.css';
import blocks from './QuietComponents.module.css';
import styles from './QuietPages.module.css';
import { cx, QCheckbox } from './QuietComponents';

/** A row pointed at, or selected (its checkbox ticked, the row on the accent's tint). */
export type RowState = 'hover' | 'selected';

/**
 * The selection checkbox, in a strip before the row's glyph, as on a task's row: shown on a row
 * pointed at or selected, and on every row once any is selected.
 */
const RowCheck = ({ state }: { state?: RowState }) => (
  <span className={styles.check}>
    <QCheckbox checked={state === 'selected'} />
  </span>
);

/** A pill: the control surface at 22px, as on a task's row. */
export function Pill({ children, source }: { children: ReactNode; source?: boolean }) {
  return (
    <span data-pill="" className={cx(base.control, rows.pill, source && rows.source)}>
      {children}
    </span>
  );
}

/** A project's pill: its colour as a dot, its name. */
export const ProjectPill = ({ title, color }: { title: string; color: string | null }) => (
  <Pill>
    <span className={rows.dot} style={{ background: resolveColor(color, 'blue') }} />
    {title}
  </Pill>
);

/** What a note is linked to: a task (its status) or an event (its calendar's colour). */
export function LinkPill({ link }: { link: NonNullable<SampleNote['link']> }) {
  return (
    <Pill>
      {link.type === 'event' ? (
        <Calendar size={12} strokeWidth={1.75} style={{ color: resolveColor(link.color) }} />
      ) : link.type === 'task' ? (
        <StatusIcon status={link.status ?? TaskStatus.NOT_STARTED} size={12} />
      ) : (
        <Notes size={12} strokeWidth={1.75} />
      )}
      {link.title}
    </Pill>
  );
}

/** A note's line: file, title and its preview after it, its link and project, when it was edited. */
export function NoteRow({
  note,
  showProject = true,
  state,
}: {
  note: SampleNote;
  showProject?: boolean;
  state?: RowState;
}) {
  const { formatRelative } = useFormat('minute');
  return (
    <div role="listitem" className={cx(styles.row, styles.noteRow)} data-state={state}>
      <RowCheck state={state} />
      <span className={styles.glyph}>
        <Notes size={14} strokeWidth={1.75} />
      </span>
      <span className={styles.main}>
        <span className={styles.title}>{note.title || 'Untitled'}</span>
        {note.preview && <span className={styles.preview}>{note.preview}</span>}
      </span>
      <span className={styles.side}>
        {note.link && <LinkPill link={note.link} />}
        {showProject && note.project && (
          <ProjectPill title={note.project.title} color={note.project.color} />
        )}
      </span>
      <span className={styles.date}>{formatRelative(note.updatedAt)}</span>
    </div>
  );
}

/** A note as a card: title, three lines of its text, its link or project and when it was edited. */
export function NoteCard({ note }: { note: SampleNote }) {
  const { formatRelative } = useFormat('minute');
  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <Notes size={14} strokeWidth={1.75} className={styles.muted} />
        <span className={styles.cardTitle}>{note.title || 'Untitled'}</span>
      </div>
      {note.preview && <p className={cx(styles.cardText)}>{note.preview}</p>}
      <div className={styles.cardFoot}>
        {note.link ? (
          <LinkPill link={note.link} />
        ) : (
          note.project && <ProjectPill title={note.project.title} color={note.project.color} />
        )}
        <span className={styles.spacer} />
        {formatRelative(note.updatedAt)}
      </div>
    </article>
  );
}

/** A project's status as a pill: it opens the status menu (1 to 4), as a task's does. */
export const ProjectStatusPill = ({ status }: { status: ProjectStatus }) => (
  <Pill>
    <ProjectStatusIcon status={status} size={12} />
    {PROJECT_STATUS_LABELS[status]}
  </Pill>
);

/** "Jul 1" for a project's due date, in the date's red once it has passed (and isn't done). */
function ProjectDate({ sample }: { sample: SampleProjectWithStats }) {
  const { formatListDate, now } = useFormat();
  const { project } = sample;
  const done = project.status === ProjectStatus.COMPLETED;
  const date = done ? project.completedAt : project.dueDate;
  if (!date) return <span />;
  const overdue = !done && project.dueDate && new Date(project.dueDate) < now;
  return <span className={cx(styles.date, overdue && rows.overdue)}>{formatListDate(date)}</span>;
}

/** Its tasks done: the subtask count's ring, then the percent. */
export function ProjectProgress({ sample }: { sample: SampleProjectWithStats }) {
  const { numOfCompleted: done, totalTasks: total } = sample.stats;
  return (
    <span className={styles.progress}>
      <ProgressRing value={done} total={total} size={14} />
      {total ? Math.round((done / total) * 100) : 0}%
    </span>
  );
}

/** A project's line: folder in its colour, name (and its source), status, progress, due date. */
export function ProjectRow({
  sample,
  synced,
  state,
  showStatus = true,
}: {
  sample: SampleProjectWithStats;
  /** its Linear project's mark: a synced project says so, as a synced task's key does */
  synced?: boolean;
  state?: RowState;
  /** left out under a status group's heading, which names it */
  showStatus?: boolean;
}) {
  const { project } = sample;
  return (
    <div role="listitem" className={cx(styles.row, styles.projectRow)} data-state={state}>
      <RowCheck state={state} />
      <span className={styles.glyph}>
        <Projects size={14} strokeWidth={1.75} style={{ color: resolveColor(project.color) }} />
      </span>
      <span className={styles.main}>
        <span className={styles.title}>{project.title}</span>
        {synced && (
          <Pill source>
            <ProviderLogo provider="linear" size={12} />
            Linear
          </Pill>
        )}
      </span>
      {showStatus ? <ProjectStatusPill status={project.status} /> : <span />}
      <ProjectProgress sample={sample} />
      <ProjectDate sample={sample} />
    </div>
  );
}

/** A project as a card: folder and name, its status, a line of its description, its progress. */
export function ProjectCard({
  sample,
  description,
}: {
  sample: SampleProjectWithStats;
  description?: string;
}) {
  const { project, stats } = sample;
  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <Projects size={14} strokeWidth={1.75} style={{ color: resolveColor(project.color) }} />
        <span className={styles.cardTitle}>{project.title}</span>
      </div>
      <p className={styles.cardText} style={{ minHeight: 36 }}>
        {description ?? 'No description'}
      </p>
      <div className={styles.cardFoot}>
        <ProjectStatusPill status={project.status} />
        <span className={styles.spacer} />
        <ProjectProgress sample={sample} />
        <span>
          · {stats.numOfCompleted}/{stats.totalTasks}
        </span>
      </div>
    </article>
  );
}

/**
 * A property's row: its name, then its value, a button that opens the property's picker (the same
 * picker the task's menu, its row and its key open). A chevron at its end says so on hover, on
 * focus and while it's open; an empty one invites.
 */
export function Prop({
  label,
  children,
  empty,
  open,
}: {
  label: string;
  children: ReactNode;
  empty?: boolean;
  open?: boolean;
}) {
  return (
    <>
      <dt className={blocks.propLabel}>{label}</dt>
      <dd className={blocks.propCell}>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open || undefined}
          data-state={open ? 'open' : undefined}
          className={cx(blocks.propValue, empty && blocks.propEmpty)}
        >
          {children}
          {!empty && <ChevronDown size={12} strokeWidth={1.75} className={blocks.propChevron} />}
        </button>
      </dd>
    </>
  );
}
