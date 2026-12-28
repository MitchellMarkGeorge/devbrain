import { EditorContent as TiptapEditorContent, useEditor, type Editor } from '@tiptap/react';
import { cn } from '@renderer/components/lib/cn';
import { EditorContent } from '@renderer/components/editor/EditorContent';
import { toast } from '@renderer/components/ui/Toast';
import { Placeholder } from '@tiptap/extensions';
import { closeHistory } from '@tiptap/pm/history';
import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { CalloutView } from './CalloutView';
import { CodeBlockView } from './CodeBlockView';
import { TaskItemView } from './TaskItemView';
import { EditorHostContext, EntityLinkView, ImageLinkView } from './EntityPillView';
import { FormatBubble } from './FormatBubble';
import { LinkBubble } from './LinkBubble';
import { MarkdownClipboard } from './extensions/clipboard';
import { EditorHostExtension, setEditorHost } from './extensions/editor-host';
import { TableControlsExtension } from './extensions/table-controls';
import { WritingKeys } from './extensions/writing-keys';
import { createDocumentExtensions } from './markdown';
import type { MarkdownProblem } from './markdown/extension';
import { EntityMenu } from './suggestion/entity-menu';
import { SlashMenu } from './suggestion/slash-menu';
import { TableControls } from './TableControls';
import { useEditorHost } from './EditorHostProvider';
import type { EditorHostOptions, EntityLinkPill } from './types';
import '@renderer/styles/tiptap.css';
import styles from './RichTextEditor.module.css';

/**
 * DevBrain's rich text editor: markdown in, markdown out. Used for note bodies, task, project and
 * event descriptions, and (read-only) synced descriptions.
 *
 * - `initialValue` is the markdown as stored, read once, when the editor is made: the editor holds
 *   its text from then on, and a later `initialValue` changes nothing. `onChange` hears the
 *   markdown after each edit, and never on load: opening a note and closing it again leaves its
 *   file alone. An edit rewrites only the blocks it changed: the rest of the markdown is the
 *   stored text, as written (docs/editor.md, "What a save changes"). Undoing back to the start
 *   gives back `initialValue` exactly.
 * - A text from outside (a sync, a reattach) is loaded through the editor's handle, its `ref`
 *   (`RichTextEditorHandle.load`), which `onChange` doesn't hear either. In the app
 *   `useEditorAutosave` does it, for a change its content query reports (docs/editor.md).
 * - What it can't do itself comes from the nearest EditorHostProvider (the app's, at the window's
 *   root): "@" search, Turn into task, "/task", and opening links (safe http/https only: from
 *   the card under a link the pointer rests on or the caret is in, with ⌘/Ctrl-click while
 *   editing and a plain click when read-only) and entity pills. Its own props
 *   say what the provider needs to know: `ownerId`, `newTaskOptions`, `openNewTaskDialog`. Outside
 *   a provider those do nothing.
 * - A page sizes it through `--editor-min-height` (a CSS variable on a container: the text's
 *   minimum, 120px if none) and `fill`, never by styling its insides (docs/editor.md).
 * - An image pasted or dropped alone is left out, with a toast saying so: the format holds no
 *   images yet (extensions/clipboard.ts).
 * - Each entity link is drawn by its `entityPill` prop, which finds its entity (the app's
 *   `WorkspaceEntityPill` reads React Query); without one, a pill shows the label stored in the
 *   markdown.
 */

export interface RichTextEditorProps extends EditorHostOptions {
  // the text it starts with, read once
  initialValue: string;
  onChange?: (markdown: string) => void;
  editable?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  // the accessible name, such as "Note" or "Description"
  label: string;
  // in a small space (a compact create dialog): a table's controls are drawn minimal, its handles
  // on its edges and no "+", add bars or toolbar outside it (TableControls.tsx)
  compact?: boolean;
  // fills its container's height (a flex column's room), the text with it, so a click anywhere
  // under the text starts typing there: New project's description, an expanded New task's. The
  // text's minimum height is the container's `--editor-min-height` (120px if it sets none).
  fill?: boolean;
  className?: string;
  // draws each entity link: finds the entity and draws it with EditorEntityPill (the app's
  // WorkspaceEntityPill); fixed for the editor's life. Without one, a pill shows its stored label
  entityPill?: EntityLinkPill;
  // the editor, for a toolbar or tests
  onReady?: (editor: Editor) => void;
}

/** What a page does with its editor, through its `ref`. */
export interface RichTextEditorHandle {
  /**
   * Replaces the content with `markdown`, a text from outside the editor (a sync, a reattach),
   * without counting as an edit: `onChange` doesn't hear it. The next edit starts an undo step of
   * its own, and undoing back to `markdown` sends it exactly.
   */
  load(markdown: string): void;
  /**
   * The markdown the content stands for: the text last loaded, exactly as given, while the content
   * is still what it loaded (opened, or undone back to it); once edited, that text with the
   * blocks that changed written anew. It is what `onChange` sends.
   */
  markdown(): string;
}

// what the user is told when the markdown layer fails; the note's file is safe either way
const PROBLEM_TOASTS: Record<MarkdownProblem, { title: string; description: string }> = {
  unreadable: {
    title: "This text can't be shown as rich text",
    description: "It's shown as plain text and can't be edited here. Nothing was changed.",
  },
  unsaveable: {
    title: "Your last change couldn't be saved",
    description: 'What was saved before is kept. Copy your changes before you leave.',
  },
};

// a pasted or dropped image, which the format can't hold yet (extensions/clipboard.ts)
const IMAGE_REFUSED_TOAST = { title: "Images can't be added yet" };

// the room kept around the caret when the view scrolls to it: about three lines under it, so
// the text being typed has the page's foot in view, and one above
const CARET_ROOM = { top: 24, right: 0, bottom: 72, left: 0 };

export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
  function RichTextEditor(
    {
      initialValue,
      onChange,
      editable = true,
      placeholder = 'Start writing, or press / for commands…',
      autoFocus = false,
      label,
      compact = false,
      fill = false,
      className,
      entityPill,
      onReady,
      ownerId,
      newTaskOptions,
      openNewTaskDialog,
    }: RichTextEditorProps,
    ref,
  ) {
    const host = useEditorHost({ ownerId, newTaskOptions, openNewTaskDialog });
    // built once: the placeholder and the entity pill are fixed for an editor's life
    const [extensions] = useState(() => [
      ...createDocumentExtensions({
        entityLink: EntityLinkView.configure({ pill: entityPill }),
        imageLink: ImageLinkView,
        callout: CalloutView,
        codeBlock: CodeBlockView,
        taskItem: TaskItemView,
      }),
      EditorHostExtension,
      MarkdownClipboard.configure({ onImageRefused: () => toast(IMAGE_REFUSED_TOAST) }),
      // an empty heading says what it is ("Heading 2"), an empty paragraph the editor's hint; the
      // caret's block only, and never a block inside another (a list item, a quote)
      Placeholder.configure({
        placeholder: ({ node }) =>
          node.type.name === 'heading' ? `Heading ${String(node.attrs.level)}` : placeholder,
      }),
      SlashMenu,
      EntityMenu,
      // after the document's extensions, so its keys come before TipTap's (a later extension's
      // keys are tried first); it stands aside while a menu is open
      WritingKeys,
      // after the menus, so ↵ in a cell picks a menu item while one is open
      TableControlsExtension,
    ]);
    const editor = useEditor({
      extensions,
      content: initialValue,
      contentType: 'markdown',
      editable,
      autofocus: autoFocus ? 'end' : false,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      // its base styles come from styles/tiptap.css, in a layer beneath the components'
      injectCSS: false,
      editorProps: {
        // room around the caret when the view scrolls to follow it, so the line being typed
        // never sits against the window's edge (ProseMirror's own is 5px)
        scrollThreshold: CARET_ROOM,
        scrollMargin: CARET_ROOM,
        attributes: {
          class: styles.content,
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': label,
          spellcheck: 'true',
        },
      },
    });

    // the parts inside the editor (the "@" menu, link clicks) read the host from its storage
    useEffect(() => {
      setEditorHost(editor, host);
    });

    // The markdown the content stands for is the editor's to give (DocumentMarkdown): it holds
    // the text last loaded and writes the content keeping it, so a note only opened, or edited
    // and undone, is saved as it was, and an edit rewrites only its own blocks.
    useImperativeHandle(
      ref,
      () => ({
        load(text) {
          editor.commands.setContent(text, { contentType: 'markdown', emitUpdate: false });
          editor.view.dispatch(closeHistory(editor.state.tr));
        },
        markdown: () => editor.saveMarkdown(),
      }),
      [editor],
    );

    useEffect(() => {
      // back to how it was loaded, it sends the stored text, unchanged
      const send = () => onChange?.(editor.saveMarkdown());
      editor.on('update', send);
      return () => {
        editor.off('update', send);
      };
    }, [editor, onChange]);

    useEffect(() => {
      onReady?.(editor);
    }, [editor, onReady]);

    // A text the layer could not read is shown as plain text, read-only, and says so above it for
    // as long as it is shown (a state of the note, not an event). One it could not write keeps its
    // last saved text (DocumentMarkdown), and that failure is an error toast.
    const [problem, setProblem] = useState(() => editor.storage.documentMarkdown.problem);
    useEffect(() => {
      const storage = editor.storage.documentMarkdown;
      storage.onProblem = setProblem;
      return () => {
        storage.onProblem = null;
      };
    }, [editor]);
    useEffect(() => {
      if (problem === 'unsaveable') toast({ tone: 'error', ...PROBLEM_TOASTS.unsaveable });
    }, [problem]);

    const canEdit = editable && problem !== 'unreadable';
    useEffect(() => {
      editor.setEditable(canEdit, false);
    }, [editor, canEdit]);

    return (
      <EditorHostContext.Provider value={host}>
        {problem === 'unreadable' && (
          <p role="status" className={styles.notice} data-testid="editor-unreadable">
            <span className={styles.noticeTitle}>{PROBLEM_TOASTS.unreadable.title}.</span>{' '}
            {PROBLEM_TOASTS.unreadable.description}
          </p>
        )}
        <EditorContent
          className={cn(styles.host, fill && styles.fill, className)}
          data-readonly={canEdit ? undefined : ''}
        >
          <TiptapEditorContent editor={editor} className={styles.mount} />
          {canEdit && <TableControls editor={editor} minimal={compact} />}
        </EditorContent>
        {canEdit && (
          <FormatBubble
            editor={editor}
            onOpenUrl={host.onOpenUrl}
            canCreateTask={host.createTask !== undefined}
          />
        )}
        <LinkBubble editor={editor} onOpenUrl={host.onOpenUrl} />
      </EditorHostContext.Provider>
    );
  },
);
