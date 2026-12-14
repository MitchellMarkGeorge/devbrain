import { useMemo, useRef, useState } from 'react';
import type { ProjectListItem } from '@common/types';
import { ProjectList, type ProjectListGroup, type ProjectListHandle } from '@renderer/components';
import { KeyScope, useListCommands, type ListPicker } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useProjectActions } from '../../hooks/use-project-actions';
import { ProjectsContextMenu } from './ProjectsContextMenu';
import { PROJECT_PICKERS, ProjectsSelectionBar } from './ProjectsSelectionBar';
import styles from './ProjectsView.module.css';

/** The flat list's rows, or the All view's groups. */
export type ProjectListFrameProps = {
  onEndReached?: () => void;
} & (
  | { projects: ProjectListItem[]; groups?: never }
  | { groups: ProjectListGroup<ProjectListItem>[]; projects?: never }
);

/**
 * A `ProjectList` as the projects page mounts it, as the tasks pages mount theirs
 * (`TaskListFrame`): in an ambient `list` key scope with the list keys (↵ open, S status, D due, F
 * favorite, ⌘⌫ trash, on the selection or the focused row), the right-click menu, and the selection
 * bar floating over its bottom. Flat, or grouped by status (the All view), where a row leaves its
 * status pill out as its heading names it.
 */
export function ProjectListFrame({ projects, groups, onEndReached }: ProjectListFrameProps) {
  const list = useRef<ProjectListHandle<ProjectListItem>>(null);
  const openEntity = useOpenEntity();
  const actions = useProjectActions();
  // the selected projects, by id
  const [selected, setSelected] = useState<string[]>([]);
  // the selection bar's picker that is open: its button's, or its key's (S D)
  const [picker, setPicker] = useState<ListPicker | null>(null);
  const listed = useMemo(
    () => projects ?? groups.flatMap((group) => group.projects),
    [projects, groups],
  );
  const selectedProjects = listed.filter((project) => selected.includes(project.id));

  // the list keys, the list's own: on the selected rows, or the focused one. Its scope is ambient,
  // so they work on arriving at the page, wherever focus was left outside another region
  const keys = useListCommands(list, {
    open: (project) => openEntity({ id: project.id }),
    toggleFavorite: (rows) => actions.toggleFavorite(rows),
    trash: (rows) => {
      actions.trashAll(rows).then((moved) => {
        if (moved) setSelected([]);
      });
    },
    openPicker: setPicker,
    pickers: PROJECT_PICKERS,
  });

  const shared = {
    ref: list,
    'aria-label': 'Projects',
    selected,
    onSelectedChange: setSelected,
    onOpen: (project: ProjectListItem) => openEntity({ id: project.id }),
    onEndReached,
  };

  return (
    <ProjectsContextMenu
      projects={listed}
      actions={actions}
      render={<div className={styles.region} />}
    >
      {/* the bar is outside the list's key scope: keys on its buttons (↵ on Clear) are theirs */}
      <KeyScope name="list" ambient commands={keys} render={<div className={styles.region} />}>
        {groups ? (
          <ProjectList
            {...shared}
            data-scroll-restoration-id="grouped-project-list"
            groups={groups}
            showStatus={false}
          />
        ) : (
          <ProjectList {...shared} data-scroll-restoration-id="project-list" projects={projects} />
        )}
      </KeyScope>
      <ProjectsSelectionBar
        projects={selectedProjects}
        actions={actions}
        picker={picker}
        onPickerChange={setPicker}
        onClear={() => {
          setSelected([]);
          // the bar is going: focus back to the list's focused row
          list.current?.moveFocus(0);
        }}
      />
    </ProjectsContextMenu>
  );
}
