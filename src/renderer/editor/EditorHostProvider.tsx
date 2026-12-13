import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { EditorHost, EditorHostOptions, EntityLinkPill } from './types';

/**
 * Where every RichTextEditor under it gets its host: the actions it can't take itself ("@"
 * search, opening a pill or a link, Turn into task, "/task") and the pill drawn for each entity
 * link. The app provides the workspace's once, at its root (WorkspaceEditorHostProvider, in
 * src/renderer/shared/components), so a design-system component that shows an editor (a create
 * dialog's description, the task composer's) renders RichTextEditor itself and needs no slot;
 * Storybook and the editor's tests provide a fake one.
 *
 * `host` is one host for every editor, or a function making each editor's from its options (the
 * item its text belongs to, where a task made from it goes, the "/task" opener): the editor calls
 * it again only when those change. Outside a provider an editor has a bare host: pills show the
 * label stored in the markdown, "@" finds nothing, a pill or link click does nothing, and there's
 * no Turn into task or "/task".
 */
export interface EditorHostProviderProps {
  host: EditorHost | ((options: EditorHostOptions) => EditorHost);
  // draws each entity link: it finds the entity and draws it with EditorEntityPill
  entityPill?: EntityLinkPill;
  children?: ReactNode;
}

interface HostSource {
  host: EditorHostProviderProps['host'];
  entityPill?: EntityLinkPill;
}

const BARE: HostSource = { host: {} };

const HostSourceContext = createContext<HostSource>(BARE);

export function EditorHostProvider({ host, entityPill, children }: EditorHostProviderProps) {
  const value = useMemo(() => ({ host, entityPill }), [host, entityPill]);
  return <HostSourceContext.Provider value={value}>{children}</HostSourceContext.Provider>;
}

/** One editor's host and entity pill, from the nearest EditorHostProvider (or a bare host). */
export function useEditorHost({ ownerId, newTaskOptions, openNewTaskDialog }: EditorHostOptions): {
  host: EditorHost;
  entityPill: EntityLinkPill | undefined;
} {
  const { host: source, entityPill } = useContext(HostSourceContext);
  const projectId = newTaskOptions?.projectId;
  const linkedNoteId = newTaskOptions?.linkedNoteId;
  const host = useMemo(
    () =>
      typeof source === 'function'
        ? source({ ownerId, newTaskOptions: { projectId, linkedNoteId }, openNewTaskDialog })
        : source,
    [source, ownerId, projectId, linkedNoteId, openNewTaskDialog],
  );
  return { host, entityPill };
}
