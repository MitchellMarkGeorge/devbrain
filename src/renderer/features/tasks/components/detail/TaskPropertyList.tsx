import { useMutation } from '@tanstack/react-query';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyList,
  PropertyValue,
  PROVIDER_LABELS,
  providerOf,
  SourcePill,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useTaskPills, type TaskPropertiesProps } from './TaskProperties';
import styles from './TaskRail.module.css';

/**
 * A task's properties in its sheet: the rail's rows (`TaskRail`) as one plain list, with no group
 * labels, so the sheet and the page read alike in a narrower column. Each row is its name and the
 * pill the page draws it with (`useTaskPills`); only what is set has a row, and "+ Add" at the foot
 * adds the rest.
 *
 * - A synced or detached task's key comes first ("Linear", a `SourcePill` opening the issue), and
 *   when it last synced (or that edits stay in DevBrain) last.
 * - Then status, priority, start, due, project, the time scheduled (the one the sheet was opened
 *   at, from the calendar, with its Unschedule), what it links to ("Event" or "Note") and its pull
 *   request. A subtask's parent is under the title (`TaskParentLine`), as on the page.
 * - What it links to opens in the sheet where the page's sheet shows that kind (`onOpen`).
 */
export function TaskPropertyList(props: TaskPropertiesProps) {
  const pills = useTaskPills(props);
  const external = pills.external;
  const provider = external ? PROVIDER_LABELS[providerOf(external) ?? 'linear'] : '';
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <div className={styles.list}>
      <PropertyList>
        {external && (
          <PropertyField label={provider}>
            <SourcePill
              provider={providerOf(external)}
              detached={pills.detached}
              onClick={() => openUrl({ url: external.url })}
            >
              {external.key || provider}
            </SourcePill>
          </PropertyField>
        )}
        <PropertyField label="Status">{pills.status}</PropertyField>
        {pills.priority && <PropertyField label="Priority">{pills.priority}</PropertyField>}
        {pills.start && <PropertyField label="Start">{pills.start}</PropertyField>}
        {pills.due && <PropertyField label="Due">{pills.due}</PropertyField>}
        {pills.project && <PropertyField label="Project">{pills.project}</PropertyField>}
        {pills.scheduled && <PropertyField label="Scheduled">{pills.scheduled}</PropertyField>}
        {pills.hasLink && <PropertyField label={pills.linkKind}>{pills.link()}</PropertyField>}
        {pills.pullRequest && (
          <PropertyField label="Pull request">{pills.pullRequest}</PropertyField>
        )}
        {external &&
          (pills.detached ? (
            <PropertyField label="Detached">
              <PropertyValue>Edits stay in DevBrain</PropertyValue>
            </PropertyField>
          ) : (
            <PropertyField label="Synced">
              <PropertyValue>{pills.syncedAgo}</PropertyValue>
            </PropertyField>
          ))}
      </PropertyList>
      <div className={styles.add}>
        <PropertyAddMenu items={pills.addItems} onAdd={pills.onAdd} />
      </div>
    </div>
  );
}
