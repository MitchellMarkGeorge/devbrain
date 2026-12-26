import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { More, Expand, Shrink } from '../../ui/icons';
import { cn, mergeClassName } from '../../lib/cn';
import { DialogContent, type DialogContentProps } from '../../ui/Dialog';
import { IconButton } from '../../ui/IconButton';
import { renderIcon, type IconSource } from '../../ui/Icon';
import { Switch } from '../../ui/Switch';
import {
  RichTextEditor,
  type RichTextEditorHandle,
  type RichTextEditorProps,
} from '@renderer/editor/RichTextEditor';
import styles from './CreateDialog.module.css';

export const createDialogVariants = cva(styles.content, {
  variants: {
    /**
     * `task`: 600px (tasks and subtasks). `event`: 480px. `document`: 800px and as tall as the
     * window allows, its body scrolling, for an item written as a page (projects).
     */
    size: { task: styles.sizeTask, event: styles.sizeEvent, document: styles.sizeDocument },
  },
  defaultVariants: { size: 'task' },
});

export interface CreateDialogContentProps
  extends
    Omit<DialogContentProps, 'size' | 'showClose'>,
    VariantProps<typeof createDialogVariants> {}

/**
 * The popup of a create dialog (New task, New project, New event): a `Dialog` with no × and no
 * header, its body then the `CreateDialogFooter` row. Put it in a `Dialog` as usual and give it
 * an `aria-label` ("New task"), since its title is a field.
 */
export function CreateDialogContent({ size, className, ...props }: CreateDialogContentProps) {
  return (
    <DialogContent
      showClose={false}
      className={mergeClassName(createDialogVariants({ size }), className)}
      {...props}
    />
  );
}

/**
 * The fields: 20px from the top and 16px from the sides, its blocks 16px apart. In a `document`
 * dialog: 32px from the top and sides, filling the dialog and scrolling.
 */
export function CreateDialogBody({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn(styles.body, className)} {...props} />;
}

/**
 * The new item's title as a borderless 24px field ("Task title" while empty), with its
 * description under it. 30px in a `document` dialog, as the page it makes shows it.
 */
export const CreateDialogTitleInput = forwardRef<
  HTMLInputElement,
  ComponentPropsWithoutRef<'input'>
>(function CreateDialogTitleInput({ className, ...props }, ref) {
  return <input ref={ref} type="text" className={cn(styles.title, className)} {...props} />;
});

export interface CreateDialogDescriptionProps extends Pick<
  RichTextEditorProps,
  | 'placeholder'
  | 'compact'
  | 'fill'
  | 'autoFocus'
  | 'onChange'
  | 'ownerId'
  | 'newTaskOptions'
  | 'openNewTaskDialog'
  | 'entityPill'
> {
  /** the editor's accessible name; "Description" by default */
  label?: string;
  /** the text it starts with, read once; empty by default */
  initialValue?: string;
  className?: string;
}

/**
 * The new item's description in the rich text editor, under the title or in a field (New event),
 * as the item's page and sheet show it: "@" mentions, pills, links and "/task" act in the
 * workspace, through the editor's host (EditorHostProvider), and each pill is drawn by
 * `entityPill` (the app's `WorkspaceEntityPill`). Borderless, 14px and at least 40px
 * tall, growing with its text. Its `ref` is the editor's handle: read the text with
 * `ref.current.markdown()` when the item is made; key it to start the next one empty.
 */
export const CreateDialogDescription = forwardRef<
  RichTextEditorHandle,
  CreateDialogDescriptionProps
>(function CreateDialogDescription(
  {
    label = 'Description',
    initialValue = '',
    placeholder = 'Add a description…',
    className,
    ...props
  },
  ref,
) {
  return (
    <div className={cn(styles.description, className)}>
      <RichTextEditor
        ref={ref}
        label={label}
        initialValue={initialValue}
        placeholder={placeholder}
        {...props}
      />
    </div>
  );
});

export interface CreateDialogExpandProps {
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  className?: string;
}

/**
 * Expand (or Collapse), a quiet icon button in the dialog's top right corner: turns a task's
 * dialog into the page variant (`size="document"`) and back. Expanded, the dialog lays its parts
 * out as a page: the title, the properties, then the description under a line, filling the room,
 * then the drafted tasks. Only CSS moves them, so the description's editor (and what is typed in
 * it) is the same one.
 */
export function CreateDialogExpand({
  expanded,
  onExpandedChange,
  className,
}: CreateDialogExpandProps) {
  return (
    <IconButton
      type="button"
      tone="muted"
      icon={expanded ? Shrink : Expand}
      label={expanded ? 'Collapse' : 'Expand'}
      className={cn(styles.expand, className)}
      onClick={() => onExpandedChange(!expanded)}
    />
  );
}

/** The title over the description, 6px apart. */
export function CreateDialogFields({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn(styles.fields, className)} {...props} />;
}

export interface CreateDialogPropertiesProps extends ComponentPropsWithoutRef<'div'> {
  /** opens the less common fields (start date, "Add subtasks"); a "…" at the end of the bar */
  onMore?: () => void;
  /** the "…" as a menu trigger instead: `<DropdownMenu>` with `DropdownMenuTrigger` around it */
  more?: ReactNode;
}

/**
 * Every property as a pill, 8px apart and wrapping (status, priority, due date, project, link),
 * then "…" on the right for the rest.
 */
export function CreateDialogProperties({
  onMore,
  more,
  className,
  children,
  ...props
}: CreateDialogPropertiesProps) {
  return (
    <div className={cn(styles.properties, className)} {...props}>
      <div className={styles.pills} role="group" aria-label="Properties">
        {children}
      </div>
      {more ??
        (onMore && (
          <IconButton size="sm" tone="muted" icon={More} label="More fields" onClick={onMore} />
        ))}
    </div>
  );
}

/** The event dialog's property list: rows of an icon and its value, 8px apart. */
export function CreateDialogFieldList({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn(styles.fieldList, className)} {...props} />;
}

export interface CreateDialogFieldProps extends ComponentPropsWithoutRef<'div'> {
  /** the 16px leading icon: clock, repeat, calendar, map pin, video, file */
  icon: IconSource;
  /** what the row sets, for screen readers ("When", "Location") */
  label: string;
}

/**
 * A row of the event dialog: a 16px `muted-foreground` icon, then pills or an input, 10px apart
 * and at least 32px tall. A multi-line value (the description) keeps the icon on its first line.
 */
export function CreateDialogField({
  icon,
  label,
  className,
  children,
  ...props
}: CreateDialogFieldProps) {
  return (
    <div role="group" aria-label={label} className={cn(styles.field, className)} {...props}>
      <span className={styles.fieldIcon}>{renderIcon(icon, 16)}</span>
      <div className={styles.fieldValue}>{children}</div>
    </div>
  );
}

export interface CreateDialogFooterProps extends ComponentPropsWithoutRef<'div'> {
  /**
   * shows the "Create more" switch on the left, which keeps the dialog open after ⌘↵ for the
   * next item. Leave it out where it doesn't apply (projects, events).
   */
  createMore?: boolean;
  onCreateMoreChange?: (createMore: boolean) => void;
}

/**
 * The last row, with no band: "Create more" (a switch) at its start, then the actions at its end:
 * a `default` Cancel, then the `primary` Create button, on ⌘↵ (`keys="⌘↵"`, not drawn).
 */
export function CreateDialogFooter({
  createMore,
  onCreateMoreChange,
  className,
  children,
  ...props
}: CreateDialogFooterProps) {
  return (
    <div className={cn(styles.footer, className)} {...props}>
      {createMore != null && (
        <Switch checked={createMore} onCheckedChange={(checked) => onCreateMoreChange?.(checked)}>
          Create more
        </Switch>
      )}
      <div className={styles.actions}>{children}</div>
    </div>
  );
}
