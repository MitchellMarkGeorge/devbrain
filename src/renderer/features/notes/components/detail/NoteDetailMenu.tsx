import { Code, Copy, OpenFolder, Delete } from '@renderer/components/ui/Icon/icons';
import type { Note } from '@common/types';
import { DropdownMenuItem, DropdownMenuSeparator, PageMenuButton } from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { useCommands } from '@renderer/keyboard';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { ProjectSubmenu } from '@renderer/features/tasks/components/menus/TaskMenus';
import { LinkSubmenu } from '../menus/NoteMenus';
import type { NoteActions } from '../../hooks/use-note-actions';

/**
 * The note page's "…" menu (Figma `7527:51820`): Link to ›, Change project ›, Duplicate (⌘D,
 * then opens the copy), Show in Finder (named for the platform), Copy as Markdown, Move to trash.
 */
export function NoteDetailMenu({
  note,
  actions,
  onTrash,
}: {
  note: Note;
  actions: NoteActions;
  onTrash: () => void;
}) {
  const openEntity = useOpenEntity();
  const { fileManager } = usePlatformWords();
  const duplicate = () =>
    actions.duplicate(note).then((copy) => {
      if (copy) openEntity(copy);
    });
  useCommands([{ id: 'page.duplicate', title: 'Duplicate', scope: 'global', run: duplicate }]);

  return (
    <PageMenuButton>
      <LinkSubmenu note={note} onPick={(link) => actions.setLink(note, link)} />
      <ProjectSubmenu
        projectId={note.projectId}
        label="Change project"
        onPick={(projectId) => actions.setProject([note], projectId)}
      />
      <DropdownMenuItem icon={Copy} shortcut="⌘D" onClick={() => duplicate()}>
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
      <DropdownMenuItem icon={Delete} shortcut="⌘⌫" variant="destructive" onClick={onTrash}>
        Move to trash
      </DropdownMenuItem>
    </PageMenuButton>
  );
}
