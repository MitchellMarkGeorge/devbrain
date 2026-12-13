import { forwardRef } from 'react';
import { ParentTask, Notes, Projects } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Badge, type BadgeProps } from '../../ui/Badge';
import { ColourBar } from '../../ui/ColourBar';
import { Icon, type IconSource } from '../../ui/Icon';
import { StatusIcon } from '../StatusIcon';
import type {
  EventSummary,
  NoteSummary,
  ProjectSummary,
  TaskSummary,
  OriginalStart,
} from '@common/types';
import { resolveColor } from '../../types';
import { useFormat } from '../../lib/format';
import styles from './EntityPill.module.css';

export type EntityType = 'project' | 'note' | 'task' | 'event' | 'parent';

/**
 * What a pill links to: core's summary of it (`ProjectSummary`, `EventSummary`, `NoteSummary`,
 * `TaskSummary`) with its `type`. A task's or note's `link` is one as it is
 * (`entity={task.link}`); a project or parent task gets its type:
 * `entity={{ type: 'project', ...task.project }}`. `parent` is a subtask's parent task.
 */
export type PillEntity =
  | ({ type: 'project' } & Pick<ProjectSummary, 'title' | 'color'>)
  | ({ type: 'event' } & Pick<EventSummary, 'title' | 'color'> &
      Partial<Pick<EventSummary, 'startAt' | 'originalStart' | 'cancelled' | 'notInSeries'>>)
  | ({ type: 'note' } & Pick<NoteSummary, 'title'>)
  | ({ type: 'task' | 'parent' } & Pick<TaskSummary, 'title' | 'status'>);

/**
 * What a row hands the `EntityOpenerProvider`'s opener when one of its pills is clicked: the summary the pill draws
 * (`TaskSummary`, `EventSummary`, `NoteSummary`, `ProjectSummary`), whose id says what it is. An
 * event's `startAt` opens the calendar on its day, its `originalStart` on that meeting of a series,
 * and a cancelled one on no day. The app's `useOpenEntity()` takes one as it is.
 */
export type OpenableEntity = {
  id: string;
  startAt?: Date | null;
  originalStart?: OriginalStart | null;
  cancelled?: boolean;
};

export interface EntityPillProps extends Omit<
  BadgeProps,
  'variant' | 'icon' | 'iconColor' | 'barColor' | 'muted'
> {
  /**
   * the item it links to, which picks its glyph and is its label: `project` folder (in its
   * colour), `note` file, `task` its status icon, `parent` a corner arrow then its status icon,
   * `event` a bar in its colour (green when it has none). Leave it out for a property value and
   * pass `glyph` and the label.
   */
  entity?: PillEntity;
  /** a property value's own glyph (status, priority, date, progress, "+"): replaces the entity's */
  glyph?: IconSource;
  /**
   * a due date's tone (`dueTone`, `dateTone`): `overdue` draws the label and glyph in
   * `date-overdue`, `today` in `date-today`, pointed at or not. Every due date takes its tone
   * wherever it is shown
   */
  tone?: 'today' | 'overdue';
}

function glyphOf(entity: PillEntity): IconSource {
  switch (entity.type) {
    case 'project':
      return Projects;
    case 'note':
      return Notes;
    case 'task':
      return <StatusIcon status={entity.status} size={12} />;
    case 'parent':
      return (
        <>
          <Icon icon={ParentTask} size={12} className={styles.arrow} />
          <StatusIcon status={entity.status} size={12} />
        </>
      );
    case 'event':
      return <ColourBar color={resolveColor(entity.color, 'green')} />;
  }
}

/** The day an event pill names: an occurrence of a series' day, or none. */
function dayOf(entity: Extract<PillEntity, { type: 'event' }>, formatDate: (date: Date) => string) {
  return entity.originalStart && entity.startAt ? formatDate(entity.startAt) : undefined;
}

/**
 * An event's label: its title, then for one occurrence of a series its day in `subtle-foreground`
 * after a gap ("Mitchell / Jesse 1:1  Jun 16"). A cancelled one is dimmed with its title struck
 * through. One its repeating event no longer has because the event's time or repeat changed
 * (`notInSeries`) is only dimmed: nobody cancelled it. The pill says "cancelled" or "unscheduled"
 * to a screen reader in its `aria-label`, not in words on screen.
 */
function EventLabel({ entity }: { entity: Extract<PillEntity, { type: 'event' }> }) {
  const { formatDate } = useFormat();
  const day = dayOf(entity, formatDate);
  return (
    <>
      <span className={styles.title}>{entity.title}</span>
      {day && <span className={styles.day}>{day}</span>}
    </>
  );
}

/**
 * The pill every relation and property uses (rows, the property rows of detail pages, note
 * headers): a capsule on the control surface, `size="sm"` (22px) in rows and cards. A button that
 * opens the linked item; pointing at it steps its fill and edge up and lifts the label from
 * `muted-foreground` to `foreground-strong`. Wrap it in an EntityHoverCard trigger for the preview.
 */
export const EntityPill = forwardRef<HTMLElement, EntityPillProps>(function EntityPill(
  { entity, glyph, tone, className, children, ...props },
  ref,
) {
  const { formatDate } = useFormat();
  const type = entity?.type;
  const cancelled =
    entity?.type === 'event' && (entity.cancelled === true || entity.notInSeries === true);
  const unscheduled = entity?.type === 'event' && entity.notInSeries === true;
  const projectColor = entity?.type === 'project' ? resolveColor(entity.color) : undefined;
  // an occurrence's or a cancelled event's name as read aloud: "Weekly 1:1, Jun 16, cancelled"
  const day = entity?.type === 'event' ? dayOf(entity, formatDate) : undefined;
  const state = unscheduled ? 'unscheduled' : cancelled ? 'cancelled' : undefined;
  const eventName =
    entity?.type === 'event' && children == null && (day || state)
      ? [entity.title, day, state].filter(Boolean).join(', ')
      : undefined;
  return (
    <Badge
      ref={ref}
      variant="outline"
      interactive
      muted
      icon={glyph ?? (entity && glyphOf(entity))}
      iconColor={projectColor}
      data-entity={type}
      data-cancelled={cancelled || undefined}
      data-unscheduled={unscheduled || undefined}
      data-tone={tone}
      aria-label={eventName}
      className={cn(
        styles.pill,
        projectColor && styles.project,
        cancelled && styles.cancelled,
        className,
      )}
      {...props}
    >
      {children ?? (entity?.type === 'event' ? <EventLabel entity={entity} /> : entity?.title)}
    </Badge>
  );
});
