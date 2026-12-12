import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PROVIDER_LABELS,
  providerOf,
} from '@renderer/components';
import { useTaskPills, type TaskPropertiesProps } from './TaskProperties';
import styles from './TaskRail.module.css';

/**
 * The rail beside a task page's content, where the page is wide enough for it: a plain column of
 * named groups (`PropertyGroup`), with no card around them, each property a row of its name and
 * the pill the page draws it with (`useTaskPills`), so it reads as the pill rows under the title
 * do, the same pills in a column. Only what is set has a row; "+ Add" at its foot adds the rest.
 *
 * - **Properties**: status, priority, start, due, project, the time scheduled.
 * - **Linked**: the event or note it links to, and its pull request. A subtask's parent is under
 *   the title, not here.
 * - **Linear** (a synced task): its key and when it last synced. Open in Linear and Detach are in
 *   the page's "…" menu.
 */
export function TaskRail({ className, ...props }: TaskPropertiesProps & { className?: string }) {
  const pills = useTaskPills(props);
  const external = pills.external;
  return (
    <div className={[styles.rail, className].filter(Boolean).join(' ')}>
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyField label="Status">{pills.status}</PropertyField>
          {pills.priority && <PropertyField label="Priority">{pills.priority}</PropertyField>}
          {pills.start && <PropertyField label="Start">{pills.start}</PropertyField>}
          {pills.due && <PropertyField label="Due">{pills.due}</PropertyField>}
          {pills.project && <PropertyField label="Project">{pills.project}</PropertyField>}
          {pills.scheduled && <PropertyField label="Scheduled">{pills.scheduled}</PropertyField>}
        </PropertyList>
      </PropertyGroup>
      {(pills.hasLink || pills.pullRequest) && (
        <PropertyGroup label="Linked">
          <PropertyList>
            {pills.hasLink && <PropertyField label="Link">{pills.link()}</PropertyField>}
            {pills.pullRequest && (
              <PropertyField label="Pull request">{pills.pullRequest}</PropertyField>
            )}
          </PropertyList>
        </PropertyGroup>
      )}
      {external && (
        <PropertyGroup label={PROVIDER_LABELS[providerOf(external) ?? 'linear']}>
          <div className={styles.source}>
            {pills.syncedBadge}
            <span className={styles.note}>{pills.note}</span>
          </div>
        </PropertyGroup>
      )}
      <div className={styles.add}>
        <PropertyAddMenu items={pills.addItems} onAdd={pills.onAdd} />
      </div>
    </div>
  );
}

/** A subtask's parent, as the page draws it under its title beside the rail: "Subtask of ▾". */
export function TaskParentLine(props: TaskPropertiesProps) {
  const { parent } = useTaskPills(props);
  if (!parent) return null;
  return <div className={styles.parentLine}>{parent}</div>;
}
