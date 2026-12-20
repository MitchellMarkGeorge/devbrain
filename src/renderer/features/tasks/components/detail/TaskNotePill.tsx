import { useQuery } from '@tanstack/react-query';
import type { TaskId } from '@common/ids';
import { EntityPill } from '@renderer/components';
import { Notes } from '@renderer/components/ui/icons';
import { mentionsQuery } from '@renderer/shared/api/mentions';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { taskNoteQuery } from '../sections/TaskNoteSection';

/**
 * A task's note on its page, as a pill ("Task note") opening the note on its own page: under the
 * title beside what mentions it, or on the links line where the page is narrow. Nothing while the
 * task has no note: "Task note" is in the page's "+ Add" and "…" menus.
 */
export function TaskNotePill({ taskId }: { taskId: TaskId }) {
  const openEntity = useOpenEntity();
  const note = useQuery(taskNoteQuery(taskId)).data?.items[0];
  if (!note) return null;
  return (
    <EntityPill
      interactive
      glyph={Notes}
      onClick={() => openEntity({ id: note.id })}
      data-testid="task-note-pill"
    >
      Task note
    </EntityPill>
  );
}

/**
 * The pills under a wide task page's title, as a note's page has: its task note and what mentions
 * it. No row while the task has neither.
 */
export function TaskTitlePills({ taskId, className }: { taskId: TaskId; className?: string }) {
  // the pills read the same two lists
  const hasNote = (useQuery(taskNoteQuery(taskId)).data?.items.length ?? 0) > 0;
  const mentioned = (useQuery(mentionsQuery(taskId)).data?.length ?? 0) > 0;
  if (!hasNote && !mentioned) return null;
  return (
    <div className={className} role="group" aria-label="Links">
      <TaskNotePill taskId={taskId} />
      <ItemMentionsPill targetId={taskId} />
    </div>
  );
}
