import { Extension, isMacOS, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { safeExternalUrl } from '@common/safe-url';
import type { EditorHost, MentionType } from '../types';

declare module '@tiptap/core' {
  interface Storage {
    // mentionTypes: the kinds the open "@" menu searches, when a slash command picked one
    // linkEditing: the format toolbar shows the LinkToolbar for the selection (⌘K, or its Link)
    // menuAria: the open "/" or "@" menu's attributes on the editor's element (setMenuAria)
    editorHost: {
      host: EditorHost;
      mentionTypes: MentionType[] | null;
      linkEditing: boolean;
      menuAria: Record<string, string> | null;
    };
  }
}

/**
 * Holds the editor's host (RichTextEditor keeps it current), for the parts that run inside the
 * editor: the "@" menu's search and link clicks.
 *
 * A click on a link or image pill never navigates the window. It opens the URL through
 * host.onOpenUrl when safeExternalUrl accepts it: on ⌘/Ctrl-click while editing, so a plain click
 * can still place the caret, and on a plain click when read-only.
 */
export const EditorHostExtension = Extension.create({
  name: 'editorHost',

  addStorage() {
    return {
      host: {} as EditorHost,
      mentionTypes: null as MentionType[] | null,
      linkEditing: false,
      menuAria: null as Record<string, string> | null,
    };
  },

  addKeyboardShortcuts() {
    return {
      // Escape in the text closes a link editor left open; otherwise it is the app's
      Escape: ({ editor }) => {
        if (!editor.storage.editorHost.linkEditing) return false;
        setLinkEditing(editor, false);
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const storage = this.storage;
    const editor = this.editor;
    return [
      new Plugin({
        props: {
          // ⌘K edits the link of the selection, or of the link the caret is in; with neither it
          // is left to the app's ⌘K search. Read from the event, not bound as "Mod-k": a keymap
          // gives that binding ⌘⇧K too (it falls back to the unshifted name, and macOS reports
          // the letter in lower case with ⌘ held), which is the key mark's (html-elements.ts).
          handleKeyDown(_view, event) {
            const mod = isMacOS()
              ? event.metaKey && !event.ctrlKey
              : event.ctrlKey && !event.metaKey;
            if (!mod || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'k') {
              return false;
            }
            if (editor.state.selection.empty && !editor.isActive('link')) return false;
            setLinkEditing(editor, true);
            return true;
          },
          // the open menu's list and highlighted item, for a screen reader (setMenuAria)
          attributes: () => storage.menuAria ?? {},
          // A click that opens something selects nothing. ProseMirror would select what was
          // clicked as a node, and draw it selected: the pill (a click on a leaf selects it), or
          // the whole paragraph around a link (⌘/Ctrl-click selects the block clicked in), which
          // is left outlined behind the page or browser the click opened. The keys still select
          // a pill.
          handleClickOn(_view, _pos, node, _nodePos, _event, direct) {
            return direct && (node.type.name === 'entityLink' || node.type.name === 'imageLink');
          },
          handleClick(_view, _pos, event) {
            if (!(event.metaKey || event.ctrlKey)) return false;
            return (event.target as HTMLElement | null)?.closest('a[href]') != null;
          },
          // the DOM's own click, not ProseMirror's handleClick: the browser follows a link on
          // `click`, after ProseMirror has handled the mouseup, so only this can stop it
          handleDOMEvents: {
            click(view, event) {
              // an image in a link opens the link
              const target = event.target as HTMLElement | null;
              const link =
                target?.closest<HTMLElement>('a[href]') ??
                target?.closest<HTMLElement>('[data-image-src]');
              if (!link) return false;
              event.preventDefault();
              // a plain click while editing places the caret
              if (view.editable && !(event.metaKey || event.ctrlKey)) return false;
              const url = safeExternalUrl(link.getAttribute('href') ?? link.dataset.imageSrc);
              if (url) storage.host.onOpenUrl?.(url);
              return true;
            },
          },
        },
      }),
    ];
  },
});

// gives the editor its current host; RichTextEditor calls it after each render
export function setEditorHost(editor: Editor, host: EditorHost): void {
  editor.storage.editorHost.host = host;
}

// the format toolbar's bubble menu (FormatBubble.tsx), which takes 'show' and 'updatePosition'
export const FORMAT_TOOLBAR_KEY = new PluginKey('formatToolbar');

// opens or closes the link editor in the format toolbar. Opening shows the toolbar even with
// only a caret in a link; closing leaves it to the selection, once the editor has focus again.
export function setLinkEditing(editor: Editor, editing: boolean): void {
  if (editor.storage.editorHost.linkEditing === editing) return;
  editor.storage.editorHost.linkEditing = editing;
  editor.view.dispatch(
    editor.state.tr.setMeta(FORMAT_TOOLBAR_KEY, editing ? 'show' : 'updatePosition'),
  );
}

// places the toolbar again, once its content has changed size
export function repositionFormatToolbar(editor: Editor): void {
  editor.view.dispatch(editor.state.tr.setMeta(FORMAT_TOOLBAR_KEY, 'updatePosition'));
}

/**
 * Names the open "/" or "@" menu on the editor's element: the list (`aria-controls`) and its
 * highlighted item (`aria-activedescendant`), since focus stays in the editor while it is open.
 * null when the menu closes. ProseMirror sets the attributes on its next update, which the
 * empty transaction here starts.
 */
export function setMenuAria(
  editor: Editor,
  menu: { listId: string; activeId: string | undefined } | null,
): void {
  if (editor.isDestroyed) return;
  editor.storage.editorHost.menuAria = menu && {
    'aria-controls': menu.listId,
    'aria-autocomplete': 'list',
    ...(menu.activeId && { 'aria-activedescendant': menu.activeId }),
  };
  editor.view.dispatch(editor.state.tr.setMeta('menuAria', true));
}
