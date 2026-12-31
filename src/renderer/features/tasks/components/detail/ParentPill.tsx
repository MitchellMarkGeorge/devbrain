import { useState, type ReactNode } from 'react';
import { Repeat, Open, PromoteSubtask } from '@renderer/components/ui/icons';
import { type Task, type TaskSummary } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EntityPill,
} from '@renderer/components';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { TaskParentPicker } from './TaskLinkPicker';
import { useMakeSubtask } from '../../hooks/use-task-link';

/**
 * A subtask's parent, as a pill that opens it. `changing` (the page's "…" menu) puts the parent
 * picker on it; `menu` (a sheet, which has no "…" menu) makes a click open a menu: Open, Change
 * parent task…, Make top-level task. A synced subtask's parent is its provider's: the pill alone.
 */
export function ParentPill({
  task,
  parent,
  readOnly,
  prefix,
  menu = false,
  changing = false,
  onChangingChange,
  onOpen,
}: {
  task: Pick<Task, 'id'>;
  /** quiet words before it, among a page's links: "Subtask of" */
  prefix?: ReactNode;
  parent: TaskSummary;
  readOnly: boolean;
  menu?: boolean;
  changing?: boolean;
  onChangingChange?: (changing: boolean) => void;
  /** opens the parent: in the sheet, where it shows tasks; left out, its page */
  onOpen?: (target: Parameters<ReturnType<typeof useOpenEntity>>[0]) => void;
}) {
  const { ipc } = useWorkspaceApi();
  const appOpen = useOpenEntity();
  const openEntity = onOpen ?? appOpen;
  const showError = useMutationErrorToast();
  const makeSubtask = useMakeSubtask(task);
  const [ownChanging, setOwnChanging] = useState(false);
  const isChanging = changing || ownChanging;
  const setChanging = (next: boolean) => {
    setOwnChanging(next);
    onChangingChange?.(next);
  };
  const open = () => openEntity({ id: parent.id });
  const pill = (
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'parent', title: parent.title, status: parent.status }}
      onClick={menu ? undefined : open}
    />
  );
  if (readOnly) return <EntityPill {...pill.props} onClick={open} />;
  if (isChanging) {
    return (
      <TaskParentPicker
        taskId={task.id}
        open
        onOpenChange={(next) => !next && setChanging(false)}
        trigger={pill}
        onPick={(parentId) => {
          setChanging(false);
          makeSubtask(parentId);
        }}
      />
    );
  }
  if (!menu) return pill;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Open} onClick={open}>
          Open parent task
        </DropdownMenuItem>
        <DropdownMenuItem icon={Repeat} onClick={() => setChanging(true)}>
          Change parent task…
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={PromoteSubtask}
          onClick={() =>
            ipc.tasks.promote
              .mutate({ id: task.id })
              .catch((error: unknown) => showError(error, "Couldn't make it a top-level task"))
          }
        >
          Make top-level task
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
