import { useState, type ReactNode, type Ref } from 'react';
import { Add, Notes } from '../../ui/icons';
import { menuStyles } from '../../ui/DropdownMenu';
import { Icon } from '../../ui/Icon';
import {
  SuggestionMenu,
  type SuggestionGroup,
  type SuggestionMenuHandle,
  type SuggestionMenuProps,
} from '../SlashMenu';
import { StatusIcon } from '../../entities/StatusIcon';
import type { TaskStatus, OriginalStart } from '@common/types';
import { cssColor, type Swatch } from '../../types';
import styles from './MentionMenu.module.css';
import { originalStartKey } from '@common/original-starts';

/**
 * Something "@" can mention, with its quiet text on the right (`meta`). An event item with an
 * `originalStart` is one meeting of a repeating event: its row is the series' title, with that
 * meeting's day as its `meta`, as a link picker draws one.
 */
export type MentionItem =
  | { kind: 'task'; id: string; title: string; status: TaskStatus; meta?: ReactNode }
  | { kind: 'note'; id: string; title: string; meta?: ReactNode }
  | {
      kind: 'event';
      id: string;
      title: string;
      color: Swatch | string;
      meta?: ReactNode;
      originalStart?: OriginalStart;
    };

export interface MentionMenuProps extends Omit<
  SuggestionMenuProps<MentionItem>,
  | 'groups'
  | 'getKey'
  | 'renderItem'
  | 'note'
  | 'highlighted'
  | 'onHighlightedChange'
  | 'defaultHighlighted'
> {
  /** the matches for what was typed after "@", already searched: Tasks, Notes, Events */
  groups: SuggestionGroup<MentionItem>[];
  handleRef?: Ref<SuggestionMenuHandle>;
  /**
   * What was typed, as the title of a note to make: adds a last row, Create note “<title>”, under
   * the matches or, with none, under `empty`. Leave it out (or blank) for no row.
   */
  createNote?: string;
  /** the Create note row was picked, with its title */
  onCreateNote?: (title: string) => void;
}

// the Create note row, among the items
const CREATE = 'create';
type Row = MentionItem | { kind: typeof CREATE; title: string };

const keyOf = (row: Row) =>
  row.kind === CREATE
    ? CREATE
    : `${row.kind}:${row.id}:${(row.kind === 'event' && row.originalStart && originalStartKey(row.originalStart)) || ''}`;

// wrapped, so the menu item's muted icon colour doesn't reach a task's status colours
function Glyph({ item }: { item: Row }) {
  return (
    <span className={styles.glyph} data-kind={item.kind} aria-hidden>
      {item.kind === 'task' ? (
        <StatusIcon status={item.status} size={16} />
      ) : item.kind === 'note' ? (
        <Icon icon={Notes} size={16} />
      ) : item.kind === CREATE ? (
        <Icon icon={Add} size={16} />
      ) : (
        <span className={styles.bar} style={{ background: cssColor(item.color) }} />
      )}
    </span>
  );
}

/**
 * The editor's "@" menu, 320px wide under the caret: matching tasks (their status icon), notes
 * and events (their calendar's bar), each with a quiet date on the right in the menu's `meta`
 * style (a task's due date, when a note changed, an event's day). A repeating event is listed as
 * its meetings, each a row of its own with its day. The app searches; the menu shows the groups it
 * is given and lets ↑, ↓ and Enter pick.
 *
 * With `createNote`, a last row offers to make a note with that title. The first match is
 * highlighted, so Enter never makes a note while something matches unless ↓ or the pointer chose
 * the row; with no matches the row is the only one, under the `empty` text.
 */
export function MentionMenu({
  groups,
  createNote,
  onCreateNote,
  onSelect,
  empty = 'Nothing matches',
  ...props
}: MentionMenuProps) {
  const title = createNote?.trim() ?? '';
  // The highlight is held here for the Create row's sake: chosen for one title, it is let go when
  // the title changes, so a row the pointer happened to rest on doesn't stay highlighted while the
  // matches for what is typed next arrive above it. A match keeps its highlight as before.
  const [highlighted, setHighlighted] = useState<{ key: string; title: string } | null>(null);
  const none = groups.every((group) => group.items.length === 0);
  const rows: SuggestionGroup<Row>[] = title
    ? [...groups, { label: 'Create', hideLabel: true, items: [{ kind: CREATE, title }] }]
    : groups;
  return (
    <SuggestionMenu<Row>
      aria-label="Mention"
      className={styles.menu}
      groups={rows}
      getKey={keyOf}
      highlighted={
        highlighted && (highlighted.key !== CREATE || highlighted.title === title)
          ? highlighted.key
          : null
      }
      onHighlightedChange={(key) => setHighlighted({ key, title })}
      onSelect={(row) => (row.kind === CREATE ? onCreateNote?.(row.title) : onSelect?.(row))}
      empty={empty}
      // with only the Create row, the list still says nothing matched
      note={none ? empty : undefined}
      renderItem={(item) => (
        <>
          <Glyph item={item} />
          <span className={menuStyles.itemLabel}>
            {item.kind === CREATE ? `Create note “${item.title}”` : item.title}
          </span>
          {item.kind !== CREATE && item.meta != null && (
            <span className={menuStyles.meta}>{item.meta}</span>
          )}
        </>
      )}
      {...props}
    />
  );
}
