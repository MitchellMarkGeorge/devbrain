import { useMutation } from '@tanstack/react-query';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
  PropertyValue,
  PROVIDER_LABELS,
  providerOf,
  SourcePill,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useTaskPills, type TaskPropertiesProps } from './TaskProperties';
import styles from './TaskRail.module.css';

/**
 * The rail beside a task page's content, where the page is wide enough for it: a card
 * (`PropertyRail`) of named groups (`PropertyGroup`, with no headings, each named by its `aria-label`, a
 * hairline between them), each property its name over the pill the page draws it with
 * (`useTaskPills`), so it reads as the pill rows under the title do, the same pills in a column.
 * Only what is set is there; "+ Add" ends Properties and adds the rest.
 *
 * - **Properties**: status, priority, start, due, project, the time scheduled.
 * - **Linked**: the event or note it links to (its row named "Event" or "Note"), and its pull
 *   request. A subtask's parent is under the title, not here.
 * - **Linear** (a synced or detached task), as rows, so more can join them: the issue (its key as
 *   a `SourcePill`, opening it in Linear) and when it last synced, or that edits stay in DevBrain
 *   once detached. Detach and Reattach are in the page's "…" menu.
 */
export function TaskRail({ className, ...props }: TaskPropertiesProps & { className?: string }) {
  const pills = useTaskPills(props);
  const external = pills.external;
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <PropertyRail className={className}>
      <PropertyGroup label="Properties" heading={false}>
        <PropertyList layout="stacked">
          <PropertyField label="Status">{pills.status}</PropertyField>
          {pills.priority && <PropertyField label="Priority">{pills.priority}</PropertyField>}
          {pills.start && <PropertyField label="Start">{pills.start}</PropertyField>}
          {pills.due && <PropertyField label="Due">{pills.due}</PropertyField>}
          {pills.project && <PropertyField label="Project">{pills.project}</PropertyField>}
          {pills.scheduled && <PropertyField label="Scheduled">{pills.scheduled}</PropertyField>}
        </PropertyList>
        {pills.addItems.length > 0 && (
          <div className={styles.add}>
            <PropertyAddMenu items={pills.addItems} onAdd={pills.onAdd} />
          </div>
        )}
      </PropertyGroup>
      {(pills.hasLink || pills.pullRequest) && (
        <PropertyGroup label="Linked" heading={false}>
          <PropertyList layout="stacked">
            {pills.hasLink && <PropertyField label={pills.linkKind}>{pills.link()}</PropertyField>}
            {pills.pullRequest && (
              <PropertyField label="Pull request">{pills.pullRequest}</PropertyField>
            )}
          </PropertyList>
        </PropertyGroup>
      )}
      {external && (
        <PropertyGroup label={PROVIDER_LABELS[providerOf(external) ?? 'linear']} heading={false}>
          <PropertyList layout="stacked">
            <PropertyField label="Issue">
              <SourcePill
                provider={providerOf(external)}
                detached={pills.detached}
                onClick={() => openUrl({ url: external.url })}
              >
                {external.key || PROVIDER_LABELS[providerOf(external) ?? 'linear']}
              </SourcePill>
            </PropertyField>
            {pills.detached ? (
              <PropertyField label="Detached">
                <PropertyValue>Edits stay in DevBrain</PropertyValue>
              </PropertyField>
            ) : (
              <PropertyField label="Synced">
                <PropertyValue>{pills.syncedAgo}</PropertyValue>
              </PropertyField>
            )}
          </PropertyList>
        </PropertyGroup>
      )}
    </PropertyRail>
  );
}

/** A subtask's parent, as the page draws it under its title beside the rail: "Subtask of ▾". */
export function TaskParentLine(props: TaskPropertiesProps) {
  const { parent } = useTaskPills(props);
  if (!parent) return null;
  return <div className={styles.parentLine}>{parent}</div>;
}
