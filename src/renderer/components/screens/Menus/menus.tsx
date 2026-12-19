/**
 * DevBrain's menus, as Figma's "R2 Batch 1: Menus & pickers" draws them: each a composition of
 * DropdownMenu parts (no menu needs a component of its own). The screens' stories open them over
 * a page; `MenuGallery` shows them side by side.
 */
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  Priority,
  Circle,
  Code,
  Copy,
  ParentTask,
  Projects,
  LinkTo,
  Add,
  Repeat,
  Restore,
  Open,
  NewNote,
  Favorite,
  Delete,
  Unlink,
  Close,
} from '../../ui/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPanel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  type DropdownMenuContentProps,
  type DropdownMenuSubTriggerProps,
} from '../../ui/DropdownMenu';
import { DatePicker } from '../../ui/DatePicker';
import { PriorityMenuContent } from '../../entities/PriorityMenu';
import { ProjectGlyph, type PickerProject } from '../../entities/ProjectPicker';
import { StatusIcon } from '../../entities/StatusIcon';
import { StatusMenuContent } from '../../entities/StatusMenu';

export const PROJECTS: PickerProject[] = [
  { id: 'auth', name: 'Auth Overhaul', color: 'blue' },
  { id: 'api', name: 'API Gateway v2', color: 'amber' },
  { id: 'ui', name: 'User Interface Revamp', color: 'indigo' },
  { id: 'ml', name: 'ML Platform', color: 'pink' },
  { id: 'ai', name: 'AI Action Items', color: 'green' },
];

const TRASH = '⌘⌫';

/**
 * A menu held open at a point of its container (a positioned element): the stand-in for a
 * right-click or a trigger the screen draws elsewhere. Not modal, so several can stay open.
 */
export function OpenMenu({
  x,
  y,
  children,
  trigger,
}: {
  x: number;
  y: number;
  /** the menu's popup: a DropdownMenuContent */
  children: ReactNode;
  /** a visible trigger at (x, y) instead of an invisible point */
  trigger?: ReactElement;
}) {
  const anchor: CSSProperties = { position: 'absolute', left: x, top: y };
  return (
    <DropdownMenu open modal={false}>
      {trigger ? (
        <div style={anchor}>
          <DropdownMenuTrigger render={trigger} />
        </div>
      ) : (
        <DropdownMenuTrigger
          aria-label="Menu"
          style={{ ...anchor, width: 1, height: 1, padding: 0, border: 0, opacity: 0 }}
        />
      )}
      {children}
    </DropdownMenu>
  );
}

type ContentProps = Omit<DropdownMenuContentProps, 'children'>;

/** A submenu item and its popup (a SubmenuTrigger needs its SubmenuRoot). */
function Submenu({
  icon,
  label,
  open,
  children,
}: {
  icon: DropdownMenuSubTriggerProps['icon'];
  label: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenuSub open={open || undefined}>
      <DropdownMenuSubTrigger icon={icon}>{label}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent width="sm">{children}</DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function DateItems() {
  return (
    <>
      <DropdownMenuItem icon={Calendar}>Today</DropdownMenuItem>
      <DropdownMenuItem icon={Calendar}>Tomorrow</DropdownMenuItem>
      <DropdownMenuItem icon={Calendar}>Next week</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger icon={Calendar}>Pick a date…</DropdownMenuSubTrigger>
        <DropdownMenuPanel aria-label="Due date">
          {(close) => <DatePicker quickPicks={[]} onChange={() => close()} />}
        </DropdownMenuPanel>
      </DropdownMenuSub>
    </>
  );
}

function LinkItems() {
  return (
    <>
      <DropdownMenuItem icon={Calendar}>Event…</DropdownMenuItem>
      <DropdownMenuItem icon={NewNote}>Note…</DropdownMenuItem>
    </>
  );
}

function ProjectItems() {
  return (
    <DropdownMenuRadioGroup defaultValue="auth">
      {PROJECTS.map((project) => (
        <DropdownMenuRadioItem
          key={project.id}
          value={project.id}
          icon={<ProjectGlyph color={project.color} />}
        >
          {project.name}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}

// ---------- rows ----------

/** Right-click on a task row (TaskContextMenu). `open` names the submenu held open. */
export function TaskContextMenu({
  open,
  ...props
}: ContentProps & { open?: 'status' | 'priority' }) {
  return (
    <DropdownMenuContent sideOffset={0} {...props}>
      <DropdownMenuItem icon={Open} shortcut="↵">
        Open task
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuSub open={open === 'status' || undefined}>
        <DropdownMenuSubTrigger icon={Circle}>Status</DropdownMenuSubTrigger>
        <StatusMenuContent submenu status={TaskStatus.IN_PROGRESS} />
      </DropdownMenuSub>
      <DropdownMenuSub open={open === 'priority' || undefined}>
        <DropdownMenuSubTrigger icon={Priority}>Priority</DropdownMenuSubTrigger>
        <PriorityMenuContent submenu priority={TaskPriority.HIGH} />
      </DropdownMenuSub>
      <Submenu icon={Calendar} label="Start date">
        <DateItems />
      </Submenu>
      <Submenu icon={Calendar} label="Due date">
        <DateItems />
      </Submenu>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Favorite} shortcut="f">
        Favorite
      </DropdownMenuItem>
      <DropdownMenuItem icon={ParentTask}>Open parent task</DropdownMenuItem>
      <DropdownMenuItem icon={Projects}>Open project</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Delete} shortcut={TRASH} variant="destructive">
        Move to trash
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

/** Right-click on a note card or row (NoteMenu). */
export function NoteMenu(props: ContentProps) {
  return (
    <DropdownMenuContent sideOffset={0} {...props}>
      <DropdownMenuItem icon={Open} shortcut="↵">
        Open note
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Favorite} shortcut="f">
        Favorite
      </DropdownMenuItem>
      <Submenu icon={LinkTo} label="Change link">
        <LinkItems />
      </Submenu>
      <Submenu icon={Projects} label="Change project">
        <ProjectItems />
      </Submenu>
      <DropdownMenuItem icon={Code}>Copy as Markdown</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Delete} shortcut={TRASH} variant="destructive">
        Move to trash
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

/** Right-click on a project row (ProjectMenu). */
export function ProjectMenu(props: ContentProps) {
  return (
    <DropdownMenuContent width="sm" sideOffset={0} {...props}>
      <DropdownMenuItem icon={Favorite} shortcut="f">
        Favorite
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Delete} shortcut={TRASH} variant="destructive">
        Move to trash
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

/** Right-click on a trashed item (TrashRowMenu). */
export function TrashRowMenu(props: ContentProps) {
  return (
    <DropdownMenuContent width="sm" sideOffset={0} {...props}>
      <DropdownMenuItem icon={Open} shortcut="↵">
        Open
      </DropdownMenuItem>
      <DropdownMenuItem icon={Restore}>Restore</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Delete} variant="destructive">
        Delete forever
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

/** The menu of a task page's linked event or task note pill (LinkPillMenu). */
export function LinkPillMenu({ link, ...props }: ContentProps & { link: 'event' | 'task-note' }) {
  const event = link === 'event';
  return (
    <DropdownMenuContent {...props}>
      <DropdownMenuItem icon={Open} shortcut="↵">
        {event ? 'Open event' : 'Open note'}
      </DropdownMenuItem>
      <DropdownMenuItem icon={Repeat}>
        {event ? 'Change linked event…' : 'Change task note…'}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Close}>{event ? 'Remove link' : 'Remove task note'}</DropdownMenuItem>
    </DropdownMenuContent>
  );
}

// ---------- detail pages' "…" ----------

export type DetailPage = 'task' | 'task-synced' | 'task-detached' | 'project' | 'note';

/** A page's "…" menu (DetailMenu): its own actions, Copy as Markdown, then Move to trash. */
export function DetailMenu({ page, ...props }: ContentProps & { page: DetailPage }) {
  const task = page.startsWith('task');
  return (
    <DropdownMenuContent align="end" {...props}>
      {task && (
        <>
          <DropdownMenuItem icon={Projects}>Convert to project</DropdownMenuItem>
          <Submenu icon={LinkTo} label="Link to">
            <LinkItems />
          </Submenu>
          <Submenu icon={ParentTask} label="Make subtask of">
            <DropdownMenuItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
              Refactor token refresh logic
            </DropdownMenuItem>
            <DropdownMenuItem icon={<StatusIcon status={TaskStatus.NOT_STARTED} />}>
              Audit token storage
            </DropdownMenuItem>
          </Submenu>
          <DropdownMenuItem icon={Copy} shortcut="⌘D">
            Duplicate
          </DropdownMenuItem>
        </>
      )}
      {page === 'project' && (
        <>
          <DropdownMenuItem icon={Add}>New task</DropdownMenuItem>
          <DropdownMenuItem icon={NewNote}>New note</DropdownMenuItem>
          <Submenu icon={Circle} label="Change colour">
            {PROJECTS.map((project) => (
              <DropdownMenuItem key={project.id} icon={<ProjectGlyph color={project.color} />}>
                {project.color[0].toUpperCase() + project.color.slice(1)}
              </DropdownMenuItem>
            ))}
          </Submenu>
        </>
      )}
      {page === 'note' && (
        <>
          <Submenu icon={LinkTo} label="Link to">
            <LinkItems />
          </Submenu>
          <Submenu icon={Projects} label="Change project">
            <ProjectItems />
          </Submenu>
          <DropdownMenuItem icon={Copy} shortcut="⌘D">
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem icon={Open}>Show in Finder</DropdownMenuItem>
        </>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Code}>Copy as Markdown</DropdownMenuItem>
      {(page === 'task-synced' || page === 'task-detached') && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={Open}>Open in Linear</DropdownMenuItem>
          <DropdownMenuItem icon={Copy}>Copy Linear URL</DropdownMenuItem>
          {page === 'task-synced' ? (
            <DropdownMenuItem icon={Unlink}>Detach from Linear</DropdownMenuItem>
          ) : (
            <DropdownMenuItem icon={Restore}>Reattach to Linear</DropdownMenuItem>
          )}
        </>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Delete} shortcut={TRASH} variant="destructive">
        Move to trash
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}
