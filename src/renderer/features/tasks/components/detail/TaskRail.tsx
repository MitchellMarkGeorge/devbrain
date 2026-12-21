import { useMutation, useQuery } from '@tanstack/react-query';
import { Edit, Open, Restore, Unlink } from '@renderer/components/ui/icons';
import {
  Button,
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
  providerOf,
  SourcePill,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { mentionsQuery } from '@renderer/shared/api/mentions';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { useTaskSource } from './TaskDetailMenu';
import { TaskNotePill } from './TaskNotePill';
import { SharedPill } from './page-motion';
import { PropertyChange, useTaskPills, type TaskPropertiesProps } from './TaskProperties';
import styles from './TaskRail.module.css';

/**
 * The rail beside a task page's content, where the page is wide enough for it: a plain
 * column flush to the page (`PropertyRail surface="none"`), its sections one under the other, each
 * under its heading, the values alone with no names beside them (they stay for a screen reader,
 * and a value's tooltip says its name). Each value is the pill the page draws it with
 * (`useTaskPills`) with no capsule until it is pointed at, its glyph saying what it is.
 *
 * - **Properties**: what the task is and when. Its status, priority and dates (one value opening
 *   the range picker) always have a row, an unset one as a quiet offer ("No priority", "Add
 *   dates"); the time scheduled has one once there is some. "+ Add" ends it with everything else
 *   that is unset (time, an event or note, a pull request, a parent task, a task note),
 *   so the rail shows what the task has, not what it could have.
 * - **Project**: its project, which opens on a click, the button at its row's end changing it;
 *   with none, the offer "Add project", opening the picker. A task whose project can't be set (a
 *   synced one, one in the trash) has the section only once it has a project.
 * - **Linked**, once something is: the event or note, and the pull request, each opening on a
 *   click with its change button.
 * - **Synced from Linear** (a synced task; "Detached from Linear" once detached): the issue's key
 *   as a `SourcePill`, opening it in Linear, with its status there and when it last synced (or
 *   that edits stay in DevBrain); then Open in Linear and Detach (Reattach, once detached), which
 *   the page's "…" menu offers too.
 *
 * A synced task's own fields are its provider's: only what is set, read-only, and "+ Add" offers
 * DevBrain's own (its time, its link, a task note). In the trash, only what is set. A subtask's
 * parent is under the title (`TaskTitlePills`), not here.
 */
export function TaskRail({ className, ...props }: TaskPropertiesProps & { className?: string }) {
  const pills = useTaskPills({ ...props, inline: true });
  const external = pills.external;
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const { provider, synced, detached, detach, reattach } = useTaskSource(props.task);
  // in the trash nothing changes until it is restored
  const trashed = props.task.archivedAt !== null;
  return (
    <div className={className ?? styles.rail}>
      <PropertyRail density="compact" surface="none">
        <PropertyGroup label="Properties">
          <PropertyList values="plain" names="hidden">
            <PropertyField label="Status">{pills.status}</PropertyField>
            {pills.priority && <PropertyField label="Priority">{pills.priority}</PropertyField>}
            {pills.dates && <PropertyField label="Dates">{pills.dates}</PropertyField>}
            {pills.scheduled && <PropertyField label="Scheduled">{pills.scheduled}</PropertyField>}
            {pills.railAddItems.length > 0 && (
              <PropertyField label="Add">
                <PropertyAddMenu items={pills.railAddItems} onAdd={pills.onAdd} />
              </PropertyField>
            )}
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
      {pills.project && (
        <PropertyRail density="compact" surface="none">
          <PropertyGroup label="Project">
            <PropertyList values="plain" names="hidden">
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
            </PropertyList>
          </PropertyGroup>
        </PropertyRail>
      )}
      {(pills.hasLink || pills.pullRequest) && (
        <PropertyRail density="compact" surface="none">
          <PropertyGroup label="Linked">
            <PropertyList values="plain" names="hidden">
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
      )}
      {external && (
        <PropertyRail density="compact" surface="none">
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

/**
 * The pills under a wide task page's title, as a note's page has, in one row: a subtask's parent
 * ("Subtask of"), its task note and what mentions it. No row while the task has none of them.
 */
export function TaskTitlePills({
  className,
  ...props
}: TaskPropertiesProps & { className?: string }) {
  const { parent, hasTaskNote } = useTaskPills(props);
  // whether anything mentions it (its pill reads the same list)
  const mentioned = (useQuery(mentionsQuery(props.task.id)).data?.length ?? 0) > 0;
  if (!parent && !hasTaskNote && !mentioned) return null;
  return (
    <div className={className} role="group" aria-label="Links">
      {parent}
      {/* under the title in the narrow layout too: they slide there (`SharedPill`) */}
      {hasTaskNote && (
        <SharedPill id={`task-note:${props.task.id}`}>
          <TaskNotePill taskId={props.task.id} onOpen={props.onOpen} />
        </SharedPill>
      )}
      {mentioned && (
        <SharedPill id={`mentions:${props.task.id}`}>
          <ItemMentionsPill targetId={props.task.id} />
        </SharedPill>
      )}
    </div>
  );
}

/** A subtask's parent alone, as a narrow page draws it under its title: "Subtask of ▾". */
export function TaskParentLine(props: TaskPropertiesProps) {
  const { parent } = useTaskPills(props);
  if (!parent) return null;
  return <div className={styles.parentLine}>{parent}</div>;
}
