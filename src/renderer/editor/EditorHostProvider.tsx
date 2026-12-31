import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { EditorHost, EditorHostOptions } from './types';

/**
 * Where every RichTextEditor under it gets its host: the actions it can't take itself ("@"
 * search, opening a pill or a link, Turn into task, "/task"). The app provides the workspace's once, around its pages (WorkspaceEditorHostProvider, in
 * src/renderer/shared/components), and `useModals` passes it on to their dialogs, so a design-system component that shows an editor (a create
 * dialog's description, the task composer's) renders RichTextEditor itself and needs no slot;
 * Storybook and the editor's tests provide a fake one.
 *
 * `host` is one host for every editor, or a function making each editor's from its options (the
 * item its text belongs to, where a task made from it goes, the "/task" opener): the editor calls
 * it again only when those change. Outside a provider an editor has a bare host: "@" finds
 * nothing, a pill or link click does nothing, and there's no Turn into task, "/task" or Create note. The pill
 * drawn for each entity link is the editor's own `entityPill` prop, not the host's.
 */
export interface EditorHostProviderProps {
  host: EditorHost | ((options: EditorHostOptions) => EditorHost);
  children?: ReactNode;
}

type HostSource = EditorHostProviderProps['host'];

const BARE: EditorHost = {};

/** The host in place, for what draws a part of the page elsewhere (a dialog) to pass on. */
export const EditorHostContext = createContext<HostSource>(BARE);

export function EditorHostProvider({ host, children }: EditorHostProviderProps) {
  return <EditorHostContext.Provider value={host}>{children}</EditorHostContext.Provider>;
}

/** One editor's host, from the nearest EditorHostProvider (or a bare host). */
export function useEditorHost({
  ownerId,
  newTaskOptions,
  openNewTaskDialog,
}: EditorHostOptions): EditorHost {
  const source = useContext(EditorHostContext);
  const projectId = newTaskOptions?.projectId;
  const linkedNoteId = newTaskOptions?.linkedNoteId;
  const host = useMemo(
    () =>
      typeof source === 'function'
        ? source({ ownerId, newTaskOptions: { projectId, linkedNoteId }, openNewTaskDialog })
        : source,
    [source, ownerId, projectId, linkedNoteId, openNewTaskDialog],
  );
  return host;
}
