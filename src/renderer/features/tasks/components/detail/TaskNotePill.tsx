import { useQuery } from '@tanstack/react-query';
import type { NoteId, TaskId } from '@common/ids';
import { EntityPill } from '@renderer/components';
import { Notes } from '@renderer/components/ui/icons';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { taskNoteQuery } from '../../api/queries';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * A task's note on its page, as a pill ("Task note") opening the note in the sheet beside the
 * task (`onOpen`): under the
 * title beside what mentions it (`TaskTitlePills`), or among the links where the page is narrow. Nothing while the
 * task has no note: "Task note" is in the page's "+ Add" and "…" menus.
 */
export function TaskNotePill({
  taskId,
  onOpen,
}: {
  taskId: TaskId;
  /** opens the note: the page's sheet, where it shows notes; left out, the note's own page */
  onOpen?: (target: { id: NoteId }) => void;
}) {
  const api = useWorkspaceApi();
  const appOpen = useOpenEntity();
  const openEntity = onOpen ?? appOpen;
  const note = useQuery(taskNoteQuery(api, taskId)).data?.items[0];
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
