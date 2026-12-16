import { Code, Copy, OpenFolder, Delete, Favorite } from '@renderer/components/ui/icons';
import type { Note } from '@common/types';
import { DropdownMenuItem, DropdownMenuSeparator, PageMenuButton } from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { useCommandShortcut, useCommands } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { ProjectSubmenu } from '@renderer/features/tasks/components/menus/TaskMenus';
import { LinkSubmenu } from '../menus/NoteMenus';
import type { NoteActions } from '../../hooks/use-note-actions';

/**
 * The note page's "…" menu (Figma `7527:51820`): Link to ›, Change project ›, Duplicate (⌘D,
 * then opens the copy), Show in Finder (named for the platform), Copy as Markdown, Move to trash (⌘⌫).
 * A note's sheet adds Add to favorites first (its header has no star), and leaves ⌘D and ⌘⌫ to the
 * page beside it (`pageKeys={false}`).
 */
export function NoteDetailMenu({
  note,
  actions,
  onTrash,
  favorite = false,
  pageKeys = true,
}: {
  note: Note;
  actions: NoteActions;
  onTrash: () => void;
  /** Add to favorites (or Remove from favorites), first: a sheet's, whose header has no star */
  favorite?: boolean;
  /** ⌘D duplicates the note and ⌘⌫ trashes it: the page's; a sheet's menu shows and binds no keys */
  pageKeys?: boolean;
}) {
  const openEntity = useOpenEntity();
  const { fileManager } = usePlatformWords();
  const duplicate = () =>
    actions.duplicate(note).then((copy) => {
      if (copy) openEntity(copy);
    });
  // ⌘D and ⌘⌫ are the page's, shown as the keymap binds them
  useCommands(
    pageKeys
      ? [
          { id: 'page.duplicate', title: 'Duplicate', scope: 'global', run: duplicate },
          { id: 'page.trash', title: 'Move to trash', scope: 'global', run: onTrash },
        ]
      : [],
  );
  const duplicateKeys = useCommandShortcut('page.duplicate');
  const trashKeys = useCommandShortcut('page.trash');

  return (
    <PageMenuButton>
      {favorite && (
        <>
          <DropdownMenuItem
            icon={Favorite}
            onClick={() => actions.setFavorite([note], note.favoritedAt === null)}
          >
            {note.favoritedAt === null ? 'Add to favorites' : 'Remove from favorites'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      <LinkSubmenu note={note} onPick={(link) => actions.setLink(note, link)} />
      <ProjectSubmenu
        projectId={note.projectId}
        label="Change project"
        onPick={(projectId) => actions.setProject([note], projectId)}
      />
      <DropdownMenuItem
        icon={Copy}
        shortcut={pageKeys ? duplicateKeys : undefined}
        onClick={() => duplicate()}
      >
        Duplicate
      </DropdownMenuItem>
      <DropdownMenuItem icon={OpenFolder} onClick={() => actions.showInFolder(note)}>
        Show in {fileManager}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Code} onClick={() => actions.copyAsMarkdown(note)}>
        Copy as Markdown
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={Delete}
        shortcut={pageKeys ? trashKeys : undefined}
        variant="destructive"
        onClick={onTrash}
      >
        Move to trash
      </DropdownMenuItem>
    </PageMenuButton>
  );
}
