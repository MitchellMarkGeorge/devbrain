import { Add, Open, OpenFolder } from '../../ui/icons';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '../../ui/DropdownMenu';
import { WorkspaceTile } from '../../entities/WorkspaceTile';
import type { Swatch } from '../../types';
import { usePlatformWords } from '../../lib/platform';

export interface WorkspaceSummary {
  id: string;
  name: string;
  color?: Swatch;
}

export interface WorkspaceSwitcherProps {
  /** the workspaces loaded so far: the list's pages, in order */
  workspaces: WorkspaceSummary[];
  /** there are more pages: "Show more…" after the workspaces loads the next (`onShowMore`) */
  hasMore?: boolean;
  /** the next page is loading: "Show more…" is disabled meanwhile */
  loadingMore?: boolean;
  onShowMore?: () => void;
  /** the open workspace's id: ticked */
  current: string;
  onSelect?: (id: string) => void;
  onCreate?: () => void;
  onOpenFolder?: () => void;
  /** reveals the open workspace's folder in the platform's file manager */
  onShowInFolder?: () => void;
}

/**
 * The workspace menu that `WorkspaceButton` opens: "Workspaces", each one with its 16px tile
 * (the open one ticked; the others open on click), then "New workspace…" and "Open folder…",
 * then "Show in Finder" for the open workspace ("Show in Explorer" on Windows, "Show in File
 * Manager" on Linux). Pass it as `WorkspaceButton`'s children.
 *
 * The workspaces are a page at a time: while there are more (`hasMore`), "Show more…" follows
 * them and loads the next page, the menu staying open.
 */
export function WorkspaceSwitcher({
  workspaces,
  hasMore = false,
  loadingMore = false,
  onShowMore,
  current,
  onSelect,
  onCreate,
  onOpenFolder,
  onShowInFolder,
}: WorkspaceSwitcherProps) {
  const { fileManager } = usePlatformWords();
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(id: string) => {
            if (id !== current) onSelect?.(id);
          }}
        >
          {workspaces.map((workspace) => (
            <DropdownMenuRadioItem
              key={workspace.id}
              value={workspace.id}
              // picking a workspace switches to it: the menu has done its job
              closeOnClick
              icon={<WorkspaceTile letter={workspace.name} color={workspace.color} size={16} />}
            >
              {workspace.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {hasMore && (
          <DropdownMenuItem inset closeOnClick={false} disabled={loadingMore} onClick={onShowMore}>
            Show more…
          </DropdownMenuItem>
        )}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Add} onClick={onCreate}>
        New workspace…
      </DropdownMenuItem>
      <DropdownMenuItem icon={OpenFolder} onClick={onOpenFolder}>
        Open folder…
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Open} onClick={onShowInFolder}>
        Show in {fileManager}
      </DropdownMenuItem>
    </>
  );
}
