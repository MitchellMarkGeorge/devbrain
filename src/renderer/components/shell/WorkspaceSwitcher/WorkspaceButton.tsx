import type { ReactNode } from 'react';
import { ChevronsUpDown } from '../../ui/icons';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/DropdownMenu';
import { Icon } from '../../ui/Icon';
import { WorkspaceTile } from '../../entities/WorkspaceTile';
import type { Swatch } from '../../types';
import styles from './WorkspaceButton.module.css';

export interface WorkspaceButtonProps {
  /** the workspace's name; its first letter goes on the tile */
  name: string;
  color?: Swatch;
  /** the workspace menu (`WorkspaceSwitcher`, or `DropdownMenuItem`s) */
  children?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * The open workspace, opening the workspace menu: a 28px capsule with the 20px tile, the name
 * (13px medium, cut short with "…" when there's no room) and an up-down chevron, filled while
 * pointed at and while the menu is open. The app puts it at the top of the sidebar (its
 * `SidebarHeader`), where it is as wide as its name, up to the room before New.
 */
export function WorkspaceButton({
  name,
  color,
  children,
  open,
  defaultOpen,
  onOpenChange,
}: WorkspaceButtonProps) {
  return (
    <DropdownMenu open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger className={styles.workspace} aria-label={`Workspace: ${name}`}>
        <WorkspaceTile letter={name} color={color} />
        <span className={styles.name}>{name}</span>
        <Icon icon={ChevronsUpDown} size={12} className={styles.chevron} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" width="lg">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
