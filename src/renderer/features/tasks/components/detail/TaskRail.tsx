import { useMutation } from '@tanstack/react-query';
import { Edit, More, Open, Restore, Unlink } from '@renderer/components/ui/icons';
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
import { useTaskSource } from './TaskDetailMenu';
import { PropertyChange, useTaskPills, type TaskPropertiesProps } from './TaskProperties';
import styles from './TaskRail.module.css';

/**
 * The rail beside a task page's content, where the page is wide enough for it: a plain
 * column flush to the page (`PropertyRail surface="none"`), its groups one under the other.
 *
 * - **Properties**, under that heading: the values alone, with no names beside them (they stay
 *   for a screen reader, and a value's tooltip says its name). Each is the pill the page draws it
 *   with (`useTaskPills`) with no capsule until it is pointed at, its glyph saying what it is.
 *   Three short groups 12px apart: what it is (status, priority, the dates as one
 *   value opening the range picker), where it belongs (project, the time scheduled) and what it
 *   connects to (the event or note, the pull request). What is unset is offered in its place in
 *   the secondary grey, wearing its own glyph ("Add dates", "Add project", "Schedule time", "Add
 *   link"); "More" ends it with what has no row until it is set (a pull request, a parent
 *   task, a task note). A set project, link or pull request opens on a click, and the button at
 *   its row's end changes it. A synced task's own fields are its provider's: only what is set,
 *   read-only, and DevBrain's own (its time, its link). In the trash, only what is set. A
 *   subtask's parent is under the title, not here.
 * - **Synced from Linear** (a synced task; "Detached from Linear" once detached): the issue's key
 *   as a `SourcePill`, opening it in Linear, with its status there and when it last synced (or
 *   that edits stay in DevBrain); then Open in Linear and Detach (Reattach, once detached), which
 *   the page's "…" menu offers too.
 */
export function TaskRail({ className, ...props }: TaskPropertiesProps & { className?: string }) {
  const pills = useTaskPills({ ...props, inline: true });
  // what has no row until it is set: a pull request, a parent, a task note
  const more = pills.moreItems.length > 0;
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
          </PropertyList>
          {(pills.project || pills.scheduled) && (
            <>
              <hr className={styles.rule} />
              <PropertyList values="plain" names="hidden">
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
                {pills.scheduled && (
                  <PropertyField label="Scheduled">{pills.scheduled}</PropertyField>
                )}
              </PropertyList>
            </>
          )}
          {(pills.hasLink || pills.pullRequest || more) && (
            <>
              <hr className={styles.rule} />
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
                {more && (
                  <PropertyField label="More">
                    <PropertyAddMenu
                      items={pills.moreItems}
                      onAdd={pills.onAdd}
                      label="More"
                      glyph={More}
                      aria-label="More properties"
                    />
                  </PropertyField>
                )}
              </PropertyList>
            </>
          )}
        </PropertyGroup>
      </PropertyRail>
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

/** A subtask's parent, as the page draws it under its title: "Subtask of ▾". */
export function TaskParentLine(props: TaskPropertiesProps) {
  const { parent } = useTaskPills(props);
  if (!parent) return null;
  return <div className={styles.parentLine}>{parent}</div>;
}
