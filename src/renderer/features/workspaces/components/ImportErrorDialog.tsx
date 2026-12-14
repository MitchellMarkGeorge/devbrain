import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@renderer/components';
import type { ModalProps } from '@renderer/app/modals';
import type { ImportFailure } from '@renderer/shared/lib/workspace/errors';

/**
 * Why a folder couldn't be added (Figma 7423:37060–7423:37281): not a workspace, needs a newer
 * DevBrain, unreadable (one already in the list just opens). Cancel, or the way forward. Shown with
 * `useModals`.
 */
export function ImportErrorDialog({
  failure,
  onChooseAnother,
  ...props
}: ModalProps & {
  failure: ImportFailure;
  onChooseAnother: () => void;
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
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {failure.chooseAnother && (
            <Button
              onClick={() => {
                onClose();
                onChooseAnother();
              }}
            >
              Choose Another Folder
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
