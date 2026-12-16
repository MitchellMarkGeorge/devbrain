import type { ReactElement } from 'react';
import { None } from '../../ui/icons';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuEmpty,
  DropdownMenuFilter,
  DropdownMenuList,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSearch,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type DropdownMenuContentProps,
} from '../../ui/DropdownMenu';
import { SwatchDot } from '../../ui/SwatchDot';
import type { Swatch } from '../../types';

export interface PickerProject {
  id: string;
  name: string;
  /** the project's colour: a swatch name or a CSS colour */
  color: Swatch | string;
}

/** The value for "No project". */
export const NO_PROJECT = '';

/** A project's dot in its colour, for a picker's icon slot: each choice shows what it is. */
export function ProjectGlyph({ color }: { color: PickerProject['color'] }) {
  return <SwatchDot color={color} />;
}

interface ProjectPickerItemsBase {
  projects: readonly PickerProject[];
  /** the search's hint */
  placeholder?: string;
  /** "No project" under the list; on by default */
  showNone?: boolean;
  /**
   * the app searches for what is typed and hasn't answered yet: the empty list says "Searching…"
   * rather than that nothing matches
   */
  searching?: boolean;
}

export type ProjectPickerItemsProps = ProjectPickerItemsBase &
  (
    | {
        /** one project (the task's Project property); `NO_PROJECT` for none */
        multiple?: false;
        value: string | undefined;
        onValueChange?: (value: string) => void;
      }
    | {
        /** several projects (Filter › Project): each ticked one is kept */
        multiple: true;
        value: readonly string[];
        onValueChange?: (value: string[]) => void;
      }
  );

/**
 * Figma's `ProjectPicker` inside any menu popup (a `DropdownMenuContent`, or a
 * `DropdownMenuSubContent` for Filter › Project): a search, the projects with their coloured
 * folders, the current ones ticked, then "No project". The search filters the list, so wrap the
 * menu (`DropdownMenu` or `DropdownMenuSub`) in a `DropdownMenuFilter`; or the app searches for
 * what is typed and passes what it found as `projects` (a `DropdownMenuFilter` with `filter={null}`
 * then, and `searching` until it answers).
 */
export function ProjectPickerItems(props: ProjectPickerItemsProps) {
  const { projects, placeholder = 'Search projects…', showNone = true, searching = false } = props;

  const items = props.multiple ? (
    <>
      {projects.map((project) => (
        <DropdownMenuCheckboxItem
          key={project.id}
          icon={<ProjectGlyph color={project.color} />}
          checked={props.value.includes(project.id)}
          onCheckedChange={(checked) =>
            props.onValueChange?.(
              checked
                ? [...props.value, project.id]
                : props.value.filter((id) => id !== project.id),
            )
          }
        >
          {project.name}
        </DropdownMenuCheckboxItem>
      ))}
      {showNone && <DropdownMenuSeparator />}
      {showNone && (
        <DropdownMenuCheckboxItem
          icon={None}
          checked={props.value.includes(NO_PROJECT)}
          onCheckedChange={(checked) =>
            props.onValueChange?.(
              checked
                ? [...props.value, NO_PROJECT]
                : props.value.filter((id) => id !== NO_PROJECT),
            )
          }
        >
          No project
        </DropdownMenuCheckboxItem>
      )}
    </>
  ) : (
    <DropdownMenuRadioGroup
      value={props.value}
      onValueChange={(value: unknown) => props.onValueChange?.(String(value))}
    >
      {projects.map((project) => (
        <DropdownMenuRadioItem
          key={project.id}
          value={project.id}
          closeOnClick
          icon={<ProjectGlyph color={project.color} />}
        >
          {project.name}
        </DropdownMenuRadioItem>
      ))}
      {showNone && <DropdownMenuSeparator />}
      {showNone && (
        <DropdownMenuRadioItem value={NO_PROJECT} closeOnClick icon={None}>
          No project
        </DropdownMenuRadioItem>
      )}
    </DropdownMenuRadioGroup>
  );

  return (
    <>
      <DropdownMenuSearch aria-label="Search projects" placeholder={placeholder} />
      <DropdownMenuList>{items}</DropdownMenuList>
      <DropdownMenuEmpty>{searching ? 'Searching…' : 'No projects match'}</DropdownMenuEmpty>
    </>
  );
}

export type ProjectPickerProps = ProjectPickerItemsProps & {
  /** the element that opens it: the Project pill, the Filter's Project button */
  trigger: ReactElement;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: DropdownMenuContentProps['side'];
  align?: DropdownMenuContentProps['align'];
};

/** A trigger and the project picker it opens (`picker-width`, 260px). */
export function ProjectPicker({
  trigger,
  open,
  defaultOpen,
  onOpenChange,
  side,
  align,
  ...items
}: ProjectPickerProps) {
  return (
    <DropdownMenuFilter>
      <DropdownMenu open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger render={trigger} />
        <DropdownMenuContent width="lg" side={side} align={align} aria-label="Project">
          <ProjectPickerItems {...items} />
        </DropdownMenuContent>
      </DropdownMenu>
    </DropdownMenuFilter>
  );
}
