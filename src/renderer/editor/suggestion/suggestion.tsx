import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { ReactRenderer } from '@tiptap/react';
import Suggestion, { exitSuggestion, type SuggestionProps } from '@tiptap/suggestion';
import { forwardRef, useCallback, useId, useMemo, type ReactElement, type Ref } from 'react';
import { SuggestionPopup, type SuggestionMenuHandle } from '@renderer/components/editor/SlashMenu';
import { setMenuAria } from '../extensions/editor-host';

/**
 * A menu that opens when `char` is typed (the slash menu, "@" mentions): TipTap's Suggestion plugin
 * finds the query, and the design system draws the menu (`SlashMenu`, `MentionMenu`) in a
 * `SuggestionPopup` under the "/" typed. The caret stays in the editor, which passes ↑, ↓, Enter
 * and Tab to the menu through `handleRef`.
 *
 * The popup is a Base UI popup, as every other one in the app, rendered in the editor's React tree
 * (TipTap's ReactRenderer portals into EditorContent): Base UI knows it belongs to the dialog or
 * sheet the editor is in, wherever it is drawn. A press in it isn't a press outside that dialog,
 * and Esc closes the menu, not the dialog. Nothing here needs to know where the editor is.
 */
export interface MenuProps<T> {
  // the editor the menu is open in, as it is now (the "/" typed and the query in it)
  editor: Editor;
  // what is typed after the trigger character, as it is now
  query: string;
  // the items of the last search that finished, kept on screen while the next one runs
  items: T[];
  // the query `items` were found for: the one an empty list's "No results" is about
  itemsQuery: string;
  onSelect: (item: T) => void;
  handleRef: Ref<SuggestionMenuHandle>;
  // the list's id and the callback for its highlighted item, which the editor's element names
  // for a screen reader; pass both to the menu
  id: string;
  onActiveDescendantChange: (id: string | undefined) => void;
}

export interface MenuSource<T> {
  name: string;
  char: string;
  // allows spaces in the query ("@fix login")
  allowSpaces?: boolean;
  items: (query: string, editor: Editor) => T[] | Promise<T[]>;
  select: (editor: Editor, range: Range, item: T) => void;
  render: (props: MenuProps<T>) => ReactElement;
  onExit?: (editor: Editor) => void;
}

interface MenuViewProps<T> extends Omit<
  MenuProps<T>,
  'handleRef' | 'id' | 'onActiveDescendantChange'
> {
  render: (props: MenuProps<T>) => ReactElement;
  // the typed "/" and query, as TipTap measures it now; null while it can't
  clientRect: (() => DOMRect | null) | null | undefined;
  pluginKey: PluginKey;
  // the editor has closed the menu: it fades, then `onClosed` removes it
  closing?: boolean;
  onClosed?: () => void;
}

export function createSuggestionMenu<T>(source: MenuSource<T>) {
  // ReactRenderer gives a forwardRef component its ref, which the menus take as handleRef
  const MenuView = forwardRef<SuggestionMenuHandle, MenuViewProps<T>>(function MenuView(
    { render, editor, clientRect, pluginKey, closing, onClosed, ...props },
    ref,
  ) {
    const id = useId();
    const onActiveDescendantChange = useCallback(
      (activeId: string | undefined) => setMenuAria(editor, { listId: id, activeId }),
      [editor, id],
    );
    const anchor = useMemo(
      () => ({
        getBoundingClientRect: () => clientRect?.() ?? new DOMRect(),
        contextElement: editor.view.dom,
      }),
      [clientRect, editor],
    );
    return (
      <SuggestionPopup
        anchor={anchor}
        closing={closing}
        onClosed={onClosed}
        // as TipTap's own: a press outside the menu and the text closes it
        onOutsidePress={(event) => {
          if (event.target instanceof Node && editor.view.dom.contains(event.target)) return;
          exitSuggestion(editor.view, pluginKey);
        }}
      >
        {render({ ...props, editor, handleRef: ref, id, onActiveDescendantChange })}
      </SuggestionPopup>
    );
  });

  return Extension.create({
    name: source.name,

    addProseMirrorPlugins() {
      const pluginKey = new PluginKey(source.name);
      return [
        Suggestion<T, T>({
          editor: this.editor,
          pluginKey,
          char: source.char,
          allowSpaces: source.allowSpaces ?? false,
          debounce: 80,
          // never inside code, where "/" and "@" are just text
          allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
          items: ({ query, editor }) => source.items(query, editor),
          command: ({ editor, range, props }) => source.select(editor, range, props),
          render: () => {
            let renderer: ReactRenderer<SuggestionMenuHandle, MenuViewProps<T>> | null = null;
            // The last items found, and their query. On each keystroke the plugin updates the menu
            // twice: first with no items while it waits (debounce, then `items`), then with what
            // it found. Drawing the first would flash an empty menu ("No results") between every
            // keystroke, so the menu keeps the last items until the new ones arrive.
            let found = { query: '', items: [] as T[] };

            const viewProps = (props: SuggestionProps<T, T>): MenuViewProps<T> => {
              if (!props.loading) found = { query: props.query, items: props.items };
              return {
                query: props.query,
                items: found.items,
                itemsQuery: found.query,
                onSelect: (item) => props.command(item),
                editor: props.editor,
                render: source.render,
                clientRect: props.clientRect,
                pluginKey,
              };
            };

            return {
              onStart(props) {
                // drawn in the editor's React tree; SuggestionPopup puts it on the page
                renderer = new ReactRenderer(MenuView, {
                  editor: props.editor,
                  props: viewProps(props),
                });
              },
              onUpdate(props) {
                renderer?.updateProps(viewProps(props));
              },
              onKeyDown({ event }) {
                // Esc closes the menu (TipTap does) and goes no further. Base UI would close the
                // innermost popup first, but TipTap has closed the menu by the time the dialog
                // hears the key, so the dialog would close too.
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  return false;
                }
                return renderer?.ref?.onKeyDown(event) ?? false;
              },
              onExit(props) {
                // the menu leaves as an overlay does: it stays, closing, until it has faded
                // (SuggestionPopup's `onClosed`), and is removed then. The plugin is done with
                // it now: no key or item reaches a closing menu
                const closing = renderer;
                renderer = null;
                closing?.updateProps({ closing: true, onClosed: () => closing.destroy() });
                source.onExit?.(props.editor);
                // after the plugin's own update, which this runs inside
                queueMicrotask(() => setMenuAria(props.editor, null));
              },
            };
          },
        }),
      ];
    },
  });
}
