import {
  forwardRef,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { TaskStatus } from '@common/types';
import { Add } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { StatusIcon } from '../../entities/StatusIcon';
import { RichTextEditor, type RichTextEditorProps } from '@renderer/editor/RichTextEditor';
import styles from './TaskComposer.module.css';

/** What a `TaskComposer` adds: its title, and its description's markdown when one was written. */
export interface ComposedTask {
  title: string;
  description?: string;
}

export interface TaskComposerProps extends Omit<ComponentPropsWithoutRef<'div'>, 'onSubmit'> {
  /** the title's placeholder: "Subtask title" */
  placeholder?: string;
  /** the primary button: "Add subtask" */
  submitLabel?: string;
  /**
   * the add button's look: `primary` (the default) on a page; `default` in a dialog, whose own
   * Create is its one primary button
   */
  submitVariant?: 'primary' | 'default';
  /**
   * a description under the title, in the rich text editor, as a create dialog's is ("@", pills
   * and links act in the workspace, through the editor's host). Off, the title alone. ⌘↵ in it
   * adds the task, Esc closes the composer
   */
  description?: boolean;
  /** the description's placeholder: "Add a description…" */
  descriptionPlaceholder?: string;
  /** draws each entity link in the description: the app's `WorkspaceEntityPill` */
  entityPill?: RichTextEditorProps['entityPill'];
  /** the new task's properties as pills that open their pickers: priority, due date */
  pills?: ReactNode;
  /**
   * ↵ in the title (⌘↵ in the description), or the button, with a title: adds it, its description
   * trimmed (left out when blank). Both clear, and the title keeps focus for the next one
   */
  onSubmit: (task: ComposedTask) => void;
  /** Esc or Cancel: closes the composer */
  onCancel: () => void;
  /** focuses the title on mount; `true` by default */
  autoFocus?: boolean;
  /** the typed title, for pictures of the composer */
  defaultTitle?: string;
}

/**
 * The inline composer that adds a task where its list is (a task page's Subtasks, a create
 * dialog's drafted tasks), the Create task dialog's anatomy at a list's size: a card with the
 * not-started icon and the title, a description under it, then the pills and Cancel and the
 * primary button. ↵ adds and keeps it open for the next one; Esc closes it.
 */
export const TaskComposer = forwardRef<HTMLDivElement, TaskComposerProps>(function TaskComposer(
  {
    placeholder = 'Task title',
    submitLabel = 'Add task',
    submitVariant = 'primary',
    description = false,
    descriptionPlaceholder = 'Add a description…',
    entityPill,
    pills,
    onSubmit,
    onCancel,
    autoFocus = true,
    defaultTitle = '',
    className,
    ...props
  },
  ref,
) {
  const [title, setTitle] = useState(defaultTitle);
  const titleRef = useRef<HTMLInputElement>(null);
  // the description's markdown, as its editor last sent it (held in a ref, so ⌘↵ right after an
  // edit reads it, and typing draws nothing); the editor is keyed by how many tasks were added, so
  // the next starts empty
  const descriptionText = useRef('');
  const [added, setAdded] = useState(0);
  const canSubmit = title.trim().length > 0;

  function submit() {
    if (!canSubmit) return;
    onSubmit({
      title: title.trim(),
      description: descriptionText.current.trim() || undefined,
    });
    setTitle('');
    descriptionText.current = '';
    setAdded((count) => count + 1);
    titleRef.current?.focus();
  }

  // its keys stay its own: ↵ never submits a form around it, nor Esc closes a dialog
  function onKeyDown(event: KeyboardEvent<HTMLElement>, enterSubmits: boolean) {
    // a key an input method takes (the ↵ that accepts a conversion, the Esc that drops one) is
    // its own: it neither adds the task nor closes the composer
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (event.key === 'Enter' && (enterSubmits || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      submit();
    }
  }

  return (
    <div ref={ref} className={cn(styles.composer, className)} {...props}>
      <div className={styles.titleRow}>
        <span className={styles.icon} aria-hidden>
          <StatusIcon status={TaskStatus.NOT_STARTED} size={14} />
        </span>
        <input
          ref={titleRef}
          className={styles.title}
          value={title}
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus={autoFocus}
          onChange={(event) => setTitle(event.currentTarget.value)}
          onKeyDown={(event) => onKeyDown(event, true)}
        />
      </div>
      {description && (
        <div className={styles.description} onKeyDown={(event) => onKeyDown(event, false)}>
          <RichTextEditor
            key={added}
            className={styles.editor}
            label="Description"
            initialValue=""
            compact
            placeholder={descriptionPlaceholder}
            entityPill={entityPill}
            onChange={(markdown) => (descriptionText.current = markdown)}
          />
        </div>
      )}
      <div className={styles.foot}>
        {pills != null && <div className={styles.pills}>{pills}</div>}
        <div className={styles.actions}>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            variant={submitVariant}
            disabled={!canSubmit}
            onClick={submit}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
});

export interface TaskComposerTriggerProps extends ComponentPropsWithoutRef<'button'> {
  /** "Add subtask", "Add task" */
  children: ReactNode;
}

/**
 * Where a `TaskComposer` opens: a quiet row ending the list, a "+" where the rows' status icons
 * are and its label in the placeholder grey.
 */
export const TaskComposerTrigger = forwardRef<HTMLButtonElement, TaskComposerTriggerProps>(
  function TaskComposerTrigger({ children, className, ...props }, ref) {
    return (
      <button ref={ref} type="button" className={cn(styles.trigger, className)} {...props}>
        <span className={styles.icon} aria-hidden>
          <Icon icon={Add} size={14} />
        </span>
        {children}
      </button>
    );
  },
);
