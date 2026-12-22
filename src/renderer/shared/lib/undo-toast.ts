import type { ReactNode } from 'react';
import { toast, toastManager } from '@renderer/components';
import type { Undoable, UndoStack } from '@renderer/keyboard';

export interface UndoToastOptions {
  title: ReactNode;
  description?: ReactNode;
  /** the app's undo key, shown on the button */
  keys?: string;
  /** the undo failed */
  onError: (error: unknown) => void;
}

/**
 * The toast that says what was done and offers to take it back: "Moved to trash · Undo". Its
 * Undo takes back that one change (`entry`, already on the undo stack), wherever it is on the
 * stack by then. The toast closes once the change has been taken back some other way (⌘Z) or has
 * left the stack, so it never offers an Undo that does nothing.
 */
export function showUndoToast(
  undoStack: UndoStack,
  entry: Undoable,
  { title, description, keys, onError }: UndoToastOptions,
): void {
  const id = toast({
    tone: 'success',
    title,
    description,
    action: {
      label: 'Undo',
      keys,
      onClick: () => {
        undoStack.take(entry).catch(onError);
      },
    },
  });
  const stop = undoStack.subscribe(() => {
    if (undoStack.list().includes(entry)) return;
    stop();
    toastManager.close(id);
  });
}
