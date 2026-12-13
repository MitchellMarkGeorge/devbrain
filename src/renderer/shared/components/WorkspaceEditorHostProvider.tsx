import type { ReactNode } from 'react';
import { EditorHostProvider } from '@renderer/editor/EditorHostProvider';
import { useWorkspaceEditorHost } from '../hooks/use-workspace-editor-host';
import { WorkspaceEntityPill } from './WorkspaceEntityPill';

/**
 * Every RichTextEditor's host in the window, acting in the open workspace: its pills show their
 * entities as the workspace holds them now (WorkspaceEntityPill), "@" searches it, links open
 * through `workspace.openUrl` and a pill opens its entity where it lives
 * (useWorkspaceEditorHost). The root layout holds it, around the dialogs, so a page's editor and
 * a design-system component's (a create dialog's description, the task composer's) act the same.
 */
export function WorkspaceEditorHostProvider({ children }: { children: ReactNode }) {
  const host = useWorkspaceEditorHost();
  return (
    <EditorHostProvider host={host} entityPill={WorkspaceEntityPill}>
      {children}
    </EditorHostProvider>
  );
}
