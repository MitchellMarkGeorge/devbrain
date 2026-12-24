import { useEffect, useRef, useState } from 'react';
import { type Event } from '@common/types';
import { RichTextEditor, type RichTextEditorHandle } from '@renderer/editor/RichTextEditor';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import styles from './EventSheet.module.css';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

/**
 * The description, in the editor, which holds its own text. It is given the saved one whenever
 * nothing in the draft changes it: after a discard, or a change from outside.
 */
export function EventDescription({
  event,
  draft,
  editable,
  onChange,
}: {
  event: Event;
  /** the text not saved yet */
  draft: string | undefined;
  editable: boolean;
  onChange: (description: string) => void;
}) {
  const createTask = useCreateTask();
  const editor = useRef<RichTextEditorHandle>(null);
  const saved = event.description ?? '';
  const [initialValue] = useState(draft ?? saved);
  const edited = draft !== undefined;
  useEffect(() => {
    const handle = editor.current;
    if (!edited && handle && handle.markdown().trim() !== saved.trim()) handle.load(saved);
  }, [saved, edited]);
  if (!editable && !event.description) return null;
  return (
    <RichTextEditor
      entityPill={WorkspaceEntityPill}
      className={styles.description}
      label="Description"
      initialValue={initialValue}
      ref={editor}
      editable={editable}
      placeholder="Add a description…"
      ownerId={event.id}
      openNewTaskDialog={createTask}
      onChange={onChange}
    />
  );
}
