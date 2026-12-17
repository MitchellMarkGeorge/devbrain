import { useMutation } from '@tanstack/react-query';
import { Edit, Open, Restore, Unlink } from '@renderer/components/ui/icons';
import {
  Button,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
  providerOf,
  SourcePill,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useTaskSource } from './TaskDetailMenu';
import { PropertyChange, useTaskPills, type TaskPropertiesProps } from './TaskProperties';
import styles from './TaskRail.module.css';

/**
 * The rail beside a task page's content, where the page is wide enough for it: its cards
 * (`PropertyRail`), one under the other.
 *
 * - **Properties**, under that heading: a row per property, its name beside its value, the value
 *   the pill the page draws it with (`useTaskPills`) with no capsule until it is pointed at
 *   (`PropertyList`'s `plain` values). Status, priority, start, due (the two dates open one range
 *   picker), project, the time scheduled, the event or note it links to (its row named "Event" or
 *   "Note", or "Link" with none) and its pull request. Every one has a row: an unset one reads
 *   "+ Add …" in the secondary grey and opens its picker in place, so there is no "+ Add" menu.
 *   A set project, link or pull request opens on a click, and the button at its row's end
 *   (shown while the row is pointed at or focused) changes it: its picker, with its remove. A synced task's own fields are its provider's: only what is set, read-only, and
 *   DevBrain's own (its time, its link). In the trash, only what is set. A subtask's parent is
 *   under the title, not here; a parent and a task note are added from the page's "…" menu.
 * - **Synced from Linear** (a synced task; "Detached from Linear" once detached): the issue's key
 *   as a `SourcePill`, opening it in Linear, with its status there and when it last synced (or
 *   that edits stay in DevBrain); then Open in Linear and Detach (Reattach, once detached), which
 *   the page's "…" menu offers too.
 */
export function TaskRail({ className, ...props }: TaskPropertiesProps & { className?: string }) {
  const pills = useTaskPills({ ...props, shortScheduled: true, inline: true });
  const external = pills.external;
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const { provider, synced, detached, detach, reattach } = useTaskSource(props.task);
  // in the trash nothing changes until it is restored
  const trashed = props.task.archivedAt !== null;
  return (
    <div className={className ?? styles.rail}>
      <PropertyRail density="compact">
        <PropertyGroup label="Properties">
          <PropertyList values="plain">
            <PropertyField label="Status">{pills.status}</PropertyField>
            {pills.priority && <PropertyField label="Priority">{pills.priority}</PropertyField>}
            {pills.start && <PropertyField label="Start">{pills.start}</PropertyField>}
            {pills.due && <PropertyField label="Due">{pills.due}</PropertyField>}
            {pills.project && (
              <PropertyField
                label="Project"
                action={
                  pills.change.project && (
                    <PropertyChange onChange={pills.change.project} label="Change project" />
                  )
                }
                actionActive={props.adding === 'project'}
              >
                {pills.project}
              </PropertyField>
            )}
            {pills.scheduled && <PropertyField label="Scheduled">{pills.scheduled}</PropertyField>}
            {pills.hasLink && (
              <PropertyField
                label={pills.linkKind}
                action={
                  pills.change.link && (
                    <PropertyChange onChange={pills.change.link} label="Change link" />
                  )
                }
                actionActive={props.adding === 'event'}
              >
                {pills.link()}
              </PropertyField>
            )}
            {pills.pullRequest && (
              <PropertyField
                label="Pull request"
                action={
                  pills.change.pullRequest && (
                    <PropertyChange
                      onChange={pills.change.pullRequest}
                      label="Edit pull request"
                      icon={Edit}
                    />
                  )
                }
                actionActive={props.adding === 'pull-request'}
              >
                {pills.pullRequest}
              </PropertyField>
            )}
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
      {external && (
        <PropertyRail density="compact">
          <PropertyGroup label={`${detached ? 'Detached' : 'Synced'} from ${provider}`}>
            <div className={styles.source}>
              <SourcePill
                provider={providerOf(external)}
                detached={pills.detached}
                onClick={() => openUrl({ url: external.url })}
              >
                {external.key || provider}
              </SourcePill>
              <span className={styles.sourceNote}>
                {detached
                  ? 'Edits stay in DevBrain'
                  : [external.statusLabel, pills.syncedAgo].filter(Boolean).join(' · ')}
              </span>
            </div>
            <div className={styles.sourceActions}>
              <Button
                variant="ghost"
                size="sm"
                icon={Open}
                onClick={() => openUrl({ url: external.url })}
              >
                Open in {provider}
              </Button>
              {synced && !trashed && (
                <Button variant="ghost" size="sm" icon={Unlink} onClick={detach}>
                  Detach
                </Button>
              )}
              {detached && !trashed && (
                <Button variant="ghost" size="sm" icon={Restore} onClick={() => reattach()}>
                  Reattach
                </Button>
              )}
            </div>
          </PropertyGroup>
        </PropertyRail>
      )}
    </div>
  );
}

/** A subtask's parent, as the page draws it under its title: "Subtask of ▾". */
export function TaskParentLine(props: TaskPropertiesProps) {
  const { parent } = useTaskPills(props);
  if (!parent) return null;
  return <div className={styles.parentLine}>{parent}</div>;
}
