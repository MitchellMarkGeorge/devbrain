import {
  Calendar,
  CalendarDate,
  Tasks,
  None,
  Time,
  Projects,
  Cards,
  Checklist,
  Edited,
  List,
  Kind,
  PlainText,
  Add,
  type IconComponent,
  Created,
} from '@renderer/components/ui/icons';
import type { ProjectId } from '@common/ids';
import { listParam } from '@renderer/shared/lib/search-params';
import {
  Button,
  ListDisplay,
  ListFilterButton,
  ListFilterRow,
  PageToolbar,
  type ListFilterField,
  ProjectGlyph,
  type ListToolbarOption,
} from '@renderer/components';
import { useCommandShortcut } from '@renderer/keyboard';
import { useProjectOptions } from '@renderer/features/tasks/hooks/use-project-options';
import {
  CLEAR_FILTERS,
  EDITED_FILTERS,
  NOTE_SORTS,
  type EditedFilter,
  type TasksFilter,
  type LinkFilter,
  type NoteGroupBy,
  type NoteSortParam,
  type NoteView,
  type NotesSearch,
  type ResolvedNotesSearch,
} from '../../api/search';
import styles from './NotesView.module.css';

type SetSearch = (patch: Partial<NotesSearch>) => void;

export const SORT_LABELS: Record<NoteSortParam, string> = {
  updated_at: 'Last edited',
  created_at: 'Created',
  title: 'Title',
};
const SORT_ICONS: Record<NoteSortParam, IconComponent> = {
  updated_at: Time,
  created_at: Created,
  title: PlainText,
};

/** A note's type, by what it is linked to: nothing, a task, or an event. */
export const LINK_LABELS: Record<LinkFilter, string> = {
  none: 'Standalone',
  task: 'Task notes',
  event: 'Event notes',
};
const LINK_ICONS: Record<LinkFilter, IconComponent> = {
  event: CalendarDate,
  task: Tasks,
  none: None,
};

const SORT_OPTIONS: ListToolbarOption<NoteSortParam>[] = NOTE_SORTS.map((sort) => ({
  value: sort,
  label: SORT_LABELS[sort],
  icon: SORT_ICONS[sort],
}));

const LAYOUTS: ListToolbarOption<NoteView>[] = [
  { value: 'list', label: 'List', icon: List },
  { value: 'card', label: 'Cards', icon: Cards },
];

// "None" first, as every list's grouping
const GROUP_BYS: ListToolbarOption<NoteGroupBy>[] = [
  { value: 'none', label: 'None', icon: None },
  { value: 'edited', label: 'Last edited', icon: Edited },
];

export const EDITED_LABELS: Record<EditedFilter, string> = {
  today: 'Today',
  week: 'Past 7 days',
  month: 'Past 30 days',
  older: 'Older',
};

/**
 * The fields the notes can be filtered by, with what the URL filters them to: the note's type
 * (what it is linked to), when it was last edited, whether tasks were made from it, and its
 * project. The project holds several values, the others one. The filters' row (`NotesHeader`) and
 * the Filter button both draw them.
 */
function useNoteFilterFields(
  resolved: ResolvedNotesSearch,
  setSearch: SetSearch,
): { fields: ListFilterField[]; clear: () => void } {
  const projects = useProjectOptions();
  const fields: ListFilterField[] = [
    {
      id: 'type',
      label: 'Type',
      icon: Kind,
      // standalone first: the notes that are no task's or event's
      options: (['none', 'task', 'event'] as const).map((link) => ({
        value: link,
        label: LINK_LABELS[link],
        icon: LINK_ICONS[link],
      })),
      value: resolved.link,
      onChange: (link) => setSearch({ link: link as LinkFilter | undefined }),
    },
    {
      id: 'edited',
      label: 'Edited',
      icon: Edited,
      options: EDITED_FILTERS.map((edited) => ({
        value: edited,
        label: EDITED_LABELS[edited],
        icon: Calendar,
      })),
      value: resolved.edited,
      onChange: (edited) => setSearch({ edited: edited as EditedFilter | undefined }),
    },
    {
      id: 'tasks',
      label: 'Has tasks',
      icon: Checklist,
      options: [
        { value: 'with', label: 'Yes', icon: Tasks },
        { value: 'without', label: 'No', icon: None },
      ],
      value: resolved.tasks,
      onChange: (tasks) => setSearch({ tasks: tasks as TasksFilter | undefined }),
    },
    {
      id: 'project',
      label: 'Project',
      icon: Projects,
      search: 'Search projects…',
      options: [
        ...projects.map((project) => ({
          value: project.id,
          label: project.name,
          icon: <ProjectGlyph color={project.color} />,
        })),
        { value: 'none', label: 'No project', icon: None },
      ],
      multiple: true,
      value: resolved.project,
      onChange: (project) => setSearch({ project: listParam(project as (ProjectId | 'none')[]) }),
    },
  ];
  return { fields, clear: () => setSearch(CLEAR_FILTERS) };
}

/**
 * The notes page's header, the Tasks page's way: New note (its key after it) as a ghost button at
 * the start, where the other lists have their views (notes have none), then Filter and Display at
 * the end; under them, only while any are set, the filters as chips (`ListFilterRow`). No title:
 * the title bar names the page.
 */
export function NotesHeader({
  resolved,
  setSearch,
  onNewNote,
}: {
  resolved: ResolvedNotesSearch;
  setSearch: SetSearch;
  onNewNote: () => void;
}) {
  const { fields, clear } = useNoteFilterFields(resolved, setSearch);
  const newNoteKeys = useCommandShortcut('note.new');
  const filtered = fields.some((field) =>
    field.multiple ? field.value.length > 0 : field.value !== undefined,
  );
  const list = resolved.view === 'list';
  return (
    <div className={styles.header} data-filtered={filtered ? '' : undefined}>
      <PageToolbar
        className={styles.toolbar}
        start={
          <Button variant="ghost" icon={Add} keys={newNoteKeys} onClick={onNewNote}>
            New note
          </Button>
        }
        end={
          <>
            <ListFilterButton fields={fields} onClear={clear} />
            <ListDisplay
              compact
              layout={{
                options: LAYOUTS,
                value: resolved.view,
                onChange: (view) => setSearch({ view }),
              }}
              // the cards are one grid, ungrouped
              groupBy={
                list
                  ? {
                      options: GROUP_BYS,
                      value: resolved.groupBy,
                      // grouped by when edited is the default, so it leaves the URL
                      onChange: (groupBy) =>
                        setSearch({ group_by: groupBy === 'edited' ? undefined : groupBy }),
                    }
                  : undefined
              }
              sort={{
                options: SORT_OPTIONS,
                value: resolved.sort,
                // a new sort takes its own natural order
                onChange: (sort) => setSearch({ sort, dir: undefined }),
                dir: resolved.dir,
                onDirChange: (dir) => setSearch({ dir }),
              }}
            />
          </>
        }
      />
      <div className={styles.filterRow}>
        <ListFilterRow fields={fields} onClear={clear} />
      </div>
    </div>
  );
}
