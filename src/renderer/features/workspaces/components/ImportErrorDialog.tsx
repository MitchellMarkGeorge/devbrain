import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@renderer/components';
import type { WorkspaceId } from '@common/ids';
import type { ModalProps } from '@renderer/app/modals';
import type { ImportFailure } from '@renderer/shared/lib/workspace/errors';

/**
 * Why a folder couldn't be added (Figma 7423:37060–7423:37281): not a workspace, already in the
 * list (with Open it), needs a newer DevBrain, unreadable. Cancel, or the way forward. Shown with
 * `useModals`.
 */
export function ImportErrorDialog({
  failure,
  onChooseAnother,
  onOpen,
  ...props
}: ModalProps & {
  failure: ImportFailure;
  onChooseAnother: () => void;
  onOpen: (id: WorkspaceId) => void;
}) {
  const onClose = () => props.onOpenChange(false);
  return (
    <AlertDialog {...props}>
      <AlertDialogContent data-testid="import-error">
        <AlertDialogHeader>
          <AlertDialogTitle>{failure.title}</AlertDialogTitle>
          <AlertDialogDescription>{failure.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button onClick={onClose}>
            Cancel
          </Button>
          {failure.alreadyAdded !== null ? (
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                onOpen(failure.alreadyAdded!);
              }}
            >
              Open it
            </Button>
          ) : (
            failure.chooseAnother && (
              <Button
                variant="primary"
                onClick={() => {
                  onClose();
                  onChooseAnother();
                }}
              >
                Choose another folder
              </Button>
            )
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
