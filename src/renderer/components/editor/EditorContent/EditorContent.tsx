import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type FormEvent,
  type HTMLAttributes,
  type Ref,
} from 'react';
import { cn } from '../../lib/cn';
import styles from './EditorContent.module.css';

export type EditorContentSize = 'default' | 'reading';

export interface EditorContentProps extends ComponentPropsWithoutRef<'div'> {
  /** `default`: 14px / 20px; `reading`: 15px / 24px, long-form text on a page of its own */
  size?: EditorContentSize;
}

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
 *
 * `size` is the text's: `default`, 14px on a 20px line, for text that is one part of something
 * (a description, a sheet, a dialog); `reading`, 15px on a 24px line, where the text is the page
 * (a note's). The page chooses it; nothing outside styles the text's size.
 */
export const EditorContent = forwardRef<HTMLDivElement, EditorContentProps>(function EditorContent(
  { size = 'default', className, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(styles.content, size === 'reading' && styles.reading, className)}
      {...props}
    />
  );
});

/** The class `EditorContent` puts on its element, for a library that takes a class name. */
export const editorContentClassName = styles.content;

export interface EditorTitleProps extends HTMLAttributes<HTMLElement> {
  /** shown while the title is empty: "Untitled" */
  placeholder?: string;
  /**
   * `default`: 24px, a note's; `page`: 28px (`text-title-page`), a task's page; `lg`: 30px, a project's, the page over its work
   */
  size?: 'default' | 'page' | 'lg';
}

/**
 * A note's title over its content: the 24px semibold document title (30px at `lg`), "Untitled"
 * in `subtle-foreground` while it is empty. Make it `contentEditable` or render an input through
 * it.
 *
 * It is the page's `h1`. Editable, the text inside it is the field: a `textbox` named by
 * `aria-label` ("Title"), so the heading is named by the title itself, as a sheet's is, and a
 * screen reader hears that it can be edited. The ref, the handlers and the other props go to that
 * field; shown only, to the heading, which then drops the `aria-label` and reads as its text.
 *
 * Editable, it is `plaintext-only`, so a paste or a drop of rich text (a heading copied from the
 * body) keeps its words, not its markup. It stays one line: an edit that leaves a line break
 * (a paste or drop of several lines, or the `<br>` the browser leaves in a cleared title) is set
 * back to one line, the breaks as spaces.
 */
export const EditorTitle = forwardRef<HTMLElement, EditorTitleProps>(function EditorTitle(
  {
    placeholder = 'Untitled',
    size = 'default',
    className,
    contentEditable,
    onInput,
    'aria-label': label,
    ...props
  },
  ref,
) {
  const editable = contentEditable === true || contentEditable === 'true';
  const classes = cn(
    styles.title,
    size === 'page' && styles.titlePage,
    size === 'lg' && styles.titleLg,
    className,
  );
  if (!editable) {
    return (
      <h1
        ref={ref as Ref<HTMLHeadingElement>}
        data-placeholder={placeholder}
        className={classes}
        contentEditable={contentEditable}
        {...props}
      />
    );
  }
  return (
    <h1 className={classes}>
      <span
        ref={ref}
        role="textbox"
        aria-label={label}
        data-placeholder={placeholder}
        className={styles.titleField}
        contentEditable="plaintext-only"
        onInput={(event) => {
          keepOneLine(event);
          onInput?.(event);
        }}
        {...props}
      />
    </h1>
  );
});

/** Sets a title an edit left more than one line of text in back to one line, the caret at its end. */
function keepOneLine(event: FormEvent<HTMLElement>) {
  const title = event.currentTarget;
  if (title.childElementCount === 0 && !/[\r\n]/.test(title.textContent ?? '')) return;
  const line = title.innerText.replace(/\s*[\r\n]+\s*/g, ' ');
  // emptied, so the placeholder shows (`:empty`)
  title.textContent = line.trim() === '' ? '' : line;
  window.getSelection()?.selectAllChildren(title);
  window.getSelection()?.collapseToEnd();
}
