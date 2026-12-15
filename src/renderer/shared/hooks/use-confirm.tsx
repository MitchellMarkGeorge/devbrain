import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ConfirmDialog, type ConfirmDialogProps } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { useModals } from '@renderer/app/modals';

/**
 * Which setting decides whether to ask: `archive` (moving to trash) follows
 * `general.confirmBeforeArchiving`, `delete` (deleting from the trash for good)
 * `general.confirmBeforeDeleting`; `always` asks whatever the settings say, for what neither
 * covers and has no trash to come back from (an event).
 */
export type ConfirmKind = 'archive' | 'delete' | 'always';

export type ConfirmOptions = Pick<
  ConfirmDialogProps,
  | 'title'
  | 'description'
  | 'actionLabel'
  | 'tone'
  | 'irreversible'
  | 'confirmText'
  | 'cancelLabel'
  | 'children'
> & { kind: ConfirmKind };

/**
 * Asks before a destructive action, as the settings say: resolves `true` at once when the
 * matching setting is off (core never reads them), else shows a `ConfirmDialog` and resolves with
 * the user's answer (`false` for Cancel or Esc). A dialog dropped by a switch of workspace never
 * answers, and its action never runs.
 *
 * `if (!(await confirm({ kind: 'delete', title: 'Delete task forever?', … }))) return;`
 */
export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  const modals = useModals();
  const general = useQuery(trpc.settings.get.queryOptions()).data?.general;
  // the settings' defaults, before they are read (they are seeded before the first frame)
  const askArchive = general?.confirmBeforeArchiving ?? true;
  const askDelete = general?.confirmBeforeDeleting ?? true;
  return useCallback(
    ({ kind, ...dialog }) => {
      const ask = kind === 'always' || (kind === 'archive' ? askArchive : askDelete);
      if (!ask) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        let confirmed = false;
        modals.open((props) => (
          <ConfirmDialog
            {...props}
            {...dialog}
            onConfirm={() => {
              confirmed = true;
            }}
            onOpenChange={(open) => {
              props.onOpenChange(open);
              if (!open) resolve(confirmed);
            }}
          >
            {dialog.children}
            {/* a modal key scope: nothing outside the dialog fires while it is open */}
            <KeyScope name="dialog" />
          </ConfirmDialog>
        ));
      });
    },
    [modals, askArchive, askDelete],
  );
}
