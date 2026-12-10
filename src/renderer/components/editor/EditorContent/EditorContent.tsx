import { forwardRef, type ComponentPropsWithoutRef, type FormEvent } from 'react';
import { cn } from '../../lib/cn';
import styles from './EditorContent.module.css';

/**
 * The look of a note's blocks, for whichever editor library renders them: wrap the editor's
 * content element in it (or pass `editorContentClassName` to the library). It styles the HTML the
 * common editors emit:
 *
 * - `p`, `h1`–`h6`, `ul`, `ol`, `hr`, `a`, `strong`, `em`, `u`, `s`, `sub`, `sup`, inline `code`,
 *   `mark` (a `<kbd>` takes the `Kbd` component's class)
 * - to-dos: `ul[data-type='taskList'] > li[data-checked]` with a `label` holding a `Checkbox`, then
 *   a `div` (Tiptap's markup, the checkbox drawn by the editor's node view), checked ones struck
 *   through in `muted-foreground`; a node view's wrapper (`data-node-view-wrapper`) between the li
 *   and them takes no box
 * - code blocks: `pre[data-language]` (the language shows as a label) around `code`
 * - quotes: `blockquote`, a 2px bar on the left
 * - tables: `table` with `th`/`td`, an `edge` outline with rounded corners round a grid of
 *   `border` lines, the header row on a `muted` fill; dragged cells (`.selectedCell`) tinted, and
 *   the cells a delete would remove tinted red (`.tableCellDanger`)
 * - collapsible sections (Tiptap's details markup): `[data-type='details']` with its toggle
 *   button, `summary` and `[data-type='detailsContent']`, open on `.is-open`
 * - unsupported HTML shown as its source: `[data-raw-html]`, in mono `muted-foreground`
 * - a selected block (`.ProseMirror-selectednode`) and the caret between blocks (gap cursor)
 * - the selection: `::selection`, or a `span[data-selection]` for pictures
 * - placeholders: an empty block with `data-placeholder` shows it ("Press / for commands…"),
 *   on `.is-empty` (Tiptap) or `:empty`
 */
export const EditorContent = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  function EditorContent({ className, ...props }, ref) {
    return <div ref={ref} className={cn(styles.content, className)} {...props} />;
  },
);

/** The class `EditorContent` puts on its element, for a library that takes a class name. */
export const editorContentClassName = styles.content;

export interface EditorTitleProps extends ComponentPropsWithoutRef<'h1'> {
  /** shown while the title is empty: "Untitled" */
  placeholder?: string;
  /**
   * `default`: 24px, a note's; `page`: 28px (`text-title-page`), a task's page, its content beside
   * a rail; `lg`: 30px, a project's, the page over its work
   */
  size?: 'default' | 'page' | 'lg';
}

/**
 * A note's title over its content: the 24px semibold document title (30px at `lg`), "Untitled"
 * in `subtle-foreground` while it is empty. Make it `contentEditable` or render an input through
 * it.
 *
 * Editable, it is `plaintext-only`, so a paste or a drop of rich text (a heading copied from the
 * body) keeps its words, not its markup. It stays one line: an edit that leaves a line break
 * (a paste or drop of several lines, or the `<br>` the browser leaves in a cleared title) is set
 * back to one line, the breaks as spaces.
 */
export const EditorTitle = forwardRef<HTMLHeadingElement, EditorTitleProps>(function EditorTitle(
  { placeholder = 'Untitled', size = 'default', className, contentEditable, onInput, ...props },
  ref,
) {
  const editable = contentEditable === true || contentEditable === 'true';
  return (
    <h1
      ref={ref}
      data-placeholder={placeholder}
      className={cn(
        styles.title,
        size === 'page' && styles.titlePage,
        size === 'lg' && styles.titleLg,
        className,
      )}
      contentEditable={editable ? 'plaintext-only' : contentEditable}
      onInput={(event) => {
        if (editable) keepOneLine(event);
        onInput?.(event);
      }}
      {...props}
    />
  );
});

/** Sets a title an edit left more than one line of text in back to one line, the caret at its end. */
function keepOneLine(event: FormEvent<HTMLHeadingElement>) {
  const title = event.currentTarget;
  if (title.childElementCount === 0 && !/[\r\n]/.test(title.textContent ?? '')) return;
  const line = title.innerText.replace(/\s*[\r\n]+\s*/g, ' ');
  // emptied, so the placeholder shows (`:empty`)
  title.textContent = line.trim() === '' ? '' : line;
  window.getSelection()?.selectAllChildren(title);
  window.getSelection()?.collapseToEnd();
}
