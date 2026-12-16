import { Projects, Favorite, Delete } from '@renderer/components/ui/icons';
import type { NoteListItem } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  SelectionBar,
  SelectionBarAction,
} from '@renderer/components';
import { useCommandShortcut, type ListPicker } from '@renderer/keyboard';
import { ProjectItems } from '@renderer/features/tasks/components/menus/TaskMenus';
import type { NoteActions } from '../../hooks/use-note-actions';
import styles from './NotesView.module.css';
import { PickerSearchFilter } from '@renderer/features/search/components/picker-search';

export interface NotesSelectionBarProps {
  /** the selected notes, loaded */
  notes: NoteListItem[];
  actions: NoteActions;
  onClear: () => void;
  /** the picker that is open (Move's, from its button or `m`), and the change of it */
  picker: ListPicker | null;
  onPickerChange: (picker: ListPicker | null) => void;
}

const ABOVE = { side: 'top', align: 'start', sideOffset: 8 } as const;

/**
 * The selection bar over the notes list, as the tasks list's (Proposals/Quiet/Notes, "two
 * selected"): the count, then Move (to a project; `m` opens it), Favorite (`f`) and Trash (⌘⌫) for
 * every selected note, each with its key, and clear. All three are shown, so it has no "more"
 * menu. A note has no status, priority or due date, so those aren't offered.
 */
export function NotesSelectionBar({
  notes,
  actions,
  onClear,
  picker,
  onPickerChange,
}: NotesSelectionBarProps) {
  const moveKeys = useCommandShortcut('row.openProjectMenu');
  const favoriteKeys = useCommandShortcut('row.favorite');
  const trashKeys = useCommandShortcut('row.trash');
  const allFavorites = notes.every((note) => note.favoritedAt);
  return (
    <div className={styles.bar}>
      <SelectionBar
        open={notes.length > 0}
        count={notes.length}
        floating={false}
        aria-label="Selected notes"
        onClear={onClear}
        showMore={false}
        actions={
          <>
            <PickerSearchFilter>
              <DropdownMenu
                open={picker === 'project'}
                onOpenChange={(open) =>
                  onPickerChange(open ? 'project' : picker === 'project' ? null : picker)
                }
              >
                <DropdownMenuTrigger
                  render={<SelectionBarAction icon={Projects} label="Move" keys={moveKeys} />}
                />
                <DropdownMenuContent {...ABOVE} width="lg" aria-label="Project">
                  <ProjectItems
                    projectId={undefined}
                    onPick={(id) => actions.setProject(notes, id)}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            </PickerSearchFilter>
            <SelectionBarAction
              icon={Favorite}
              keys={favoriteKeys}
              onClick={() => actions.toggleFavorite(notes)}
              label={allFavorites ? 'Unfavorite' : 'Favorite'}
            />
            <SelectionBarAction
              icon={Delete}
              keys={trashKeys}
              onClick={() => {
                actions.trash(notes).then((moved) => {
                  if (moved) onClear();
                });
              }}
              label="Trash"
            />
          </>
        }
      />
    </div>
  );
}
