import type { NoteId } from '@common/ids';
import { Add } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { DemoToolbarEnd } from '../../lists/ListToolbar/fixtures';
import { GroupHeading } from '../../lists/GroupHeading';
import type { NoteListGroup, NoteListRow } from '../../lists/NoteList';
import { PageToolbar } from '../../shell/Page';
import { NOTES } from './data';

/**
 * The notes page's header as the app draws it: New note (N) as a ghost button at its start, Filter
 * and Display at its end, 16px in so it lines up with the groups' bands.
 */
export function NotesHeader({ layout = 'list' }: { layout?: 'list' | 'cards' }) {
  return (
    <PageToolbar
      style={{ paddingInline: 'var(--space-4)' }}
      start={
        <Button variant="ghost" icon={Add} keys="N">
          New note
        </Button>
      }
      end={<DemoToolbarEnd list="notes" compact layout={layout} />}
    />
  );
}

/** The sample notes as `NoteList` rows. */
export const NOTE_ROWS: NoteListRow[] = NOTES.map((note, i) => ({
  ...note,
  id: `nte_screen_${i}` as NoteId,
}));

/** The sample notes grouped by when they were last edited, as the page groups them. */
export const NOTE_GROUPS: NoteListGroup[] = [
  { id: 'today', label: 'Today', notes: NOTE_ROWS.slice(0, 1) },
  { id: 'yesterday', label: 'Yesterday', notes: NOTE_ROWS.slice(1, 2) },
  { id: 'week', label: 'This week', notes: NOTE_ROWS.slice(2, 4) },
  { id: 'earlier', label: 'Earlier', notes: NOTE_ROWS.slice(4) },
].map(({ id, label, notes }) => ({
  id,
  notes,
  heading: (
    <GroupHeading label={label} icon={null} count={notes.length} onCollapsedChange={() => {}} />
  ),
}));
