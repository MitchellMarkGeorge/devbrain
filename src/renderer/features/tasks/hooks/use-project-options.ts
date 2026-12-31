import { createElement, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { ProjectId } from '@common/ids';
import { ProjectStatus, type Project, type ProjectSummary } from '@common/types';
import {
  ProjectGlyph,
  resolveColor,
  type ListMultiFilterField,
  type PickerProject,
} from '@renderer/components';
import { None, Projects } from '@renderer/components/ui/icons';
import type { WorkspaceApi } from '@renderer/ipc';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import {
  PICKER_SEARCH_LIMIT,
  usePickerSearch,
  useTypedSearch,
  type PickerSearch,
} from '@renderer/features/search/components/picker-search';

/**
 * The open projects (all but completed ones) a picker shows while nothing is typed: the first
 * page, never the whole list. What isn't on it, search finds as the user types.
 */
export const openProjectsQuery = ({ trpc }: WorkspaceApi) =>
  trpc.projects.list.queryOptions({
    filter: { excludeCompleted: true },
    limit: PICKER_SEARCH_LIMIT,
  });

/**
 * Every project, completed ones too, as a list's Project filter shows them while nothing is typed:
 * the first page. A completed project's tasks are still there to filter to.
 */
export const filterProjectsQuery = ({ trpc }: WorkspaceApi) =>
  trpc.projects.list.queryOptions({ limit: PICKER_SEARCH_LIMIT });

/** What a project picker offers, and whether a search typed in it hasn't answered yet. */
export interface ProjectChoices {
  projects: Project[];
  searching: boolean;
}

// the first page loaded while nothing is typed, else what search found, open ones only for a
// picker that files into a project (`openOnly`)
function choicesOf(
  loaded: Project[] | undefined,
  search: PickerSearch<'project'>,
  openOnly: boolean,
): ProjectChoices {
  return {
    projects: search.results
      ? search.results
          .map((result) => result.entity)
          .filter((project) => !openOnly || project.status !== ProjectStatus.COMPLETED)
      : (loaded ?? []),
    searching: search.searching,
  };
}

/**
 * The projects a picker offers, inside a `PickerSearchFilter`: the first page of open projects,
 * then what search finds among them once something is typed. `enabled` false loads nothing.
 */
export function useProjectChoices(enabled = true): ProjectChoices {
  const api = useWorkspaceApi();
  const loaded = useQuery({ ...openProjectsQuery(api), enabled });
  return choicesOf(loaded.data?.items, usePickerSearch(['project'], { enabled }), true);
}

/**
 * The projects a list's Project filter offers, for what is typed in its search row (`query`):
 * the ones it is filtered to first, each read by its id (`projects.get`) so it is named however
 * far down the list it is, then the first page of projects, or what search found, completed ones
 * included (`filterProjectsQuery`). Choosing one more reads just that one; a chosen one not read yet is left out until it is.
 */
export function useProjectFilterChoices(query: string, chosen: readonly string[]): ProjectChoices {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const loaded = useQuery(filterProjectsQuery(api));
  const named = useQueries({
    queries: chosen
      .filter((id) => id !== 'none')
      .map((id) => trpc.projects.get.queryOptions({ id: id as ProjectId })),
    combine: (results) => results.flatMap((result) => (result.data ? [result.data] : [])),
  });
  const choices = choicesOf(loaded.data?.items, useTypedSearch(query, ['project']), false);
  const namedIds = new Set(named.map((project) => project.id));
  return {
    projects: [...named, ...choices.projects.filter((project) => !namedIds.has(project.id))],
    searching: choices.searching,
  };
}

/** A project as a picker's row: its id, name and folder colour. */
export function toPickerProject(project: ProjectSummary): PickerProject {
  return {
    id: project.id,
    name: project.title,
    color: resolveColor(project.color, 'blue') ?? 'blue',
  };
}

/**
 * A list's Project filter (the tasks' and the notes'): the projects it is filtered to, then the
 * first page of projects or what its search row finds, completed ones too, then "No project" (`none`).
 */
export function useProjectFilterField(
  value: readonly string[],
  onChange: (value: string[]) => void,
): ListMultiFilterField {
  const [query, setQuery] = useState('');
  const { projects, searching } = useProjectFilterChoices(query, value);
  return {
    id: 'project',
    label: 'Project',
    icon: Projects,
    search: 'Search projects…',
    query,
    onQueryChange: setQuery,
    searching,
    options: [
      ...projects.map(toPickerProject).map((project) => ({
        value: project.id,
        label: project.name,
        icon: createElement(ProjectGlyph, { color: project.color }),
      })),
      { value: 'none', label: 'No project', icon: None },
    ],
    multiple: true,
    value,
    onChange,
  };
}
