import { forwardRef, type KeyboardEvent, type MouseEvent } from 'react';
import { cva } from 'class-variance-authority';
import { Notes } from '../../ui/icons';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import type { NoteListItem } from '@common/types';
import { EntityPill, type OpenableEntity } from '../../entities/EntityPill';
import { linkTarget, PillHoverCard } from '../../entities/EntityHoverCard';
import { isFromNestedControl } from '../../lib/nested-control';
import { useFormat } from '../../lib/format';
import { Icon } from '../../ui/Icon';
import styles from './NoteCard.module.css';

export const noteCardVariants = cva(styles.card);

/** The fields of core's `NoteListItem` a note card reads; pass the row as it is. */
export type NoteCardData = Pick<
  NoteListItem,
  'title' | 'preview' | 'updatedAt' | 'project' | 'link'
>;

export interface NoteCardProps extends Omit<useRender.ComponentProps<'div'>, 'title'> {
  /**
   * core's note as it is: its title, its preview (three lines; "Empty note" when it has none),
   * when it was edited, and the pill of what it links to (else its project)
   */
  note: NoteCardData;
  /**
   * opens the note: a click on the card (not on its pill), or Enter while the card itself is
   * focused. A card that is a link (`render={<Link … />}`) needs none.
   */
  onOpen?: () => void;
  /**
   * opens what its pill points at, given its summary: the linked task or event, else the project.
   * Left out, a click on the pill does nothing (and still doesn't open the note).
   */
  onOpenEntity?: (entity: OpenableEntity) => void;
}

/**
 * A note as a card, drawn from core's `NoteListItem`: a rectangle with the field's fill and edge.
 * The file icon and the title, three lines of its preview in `muted-foreground`, then its link's
 * pill (else its project's) and when it was edited ("2h ago"). Every card has the same height
 * (140px), so lay them out in a `Grid minColumnWidth="240px"`, or three in Home's `HomeCards` row.
 * Opens the note through `onOpen`, or as a link
 * (`render={<a href=… />}`).
 */
export const NoteCard = forwardRef<HTMLDivElement, NoteCardProps>(function NoteCard(
  { note, render, onOpen, onOpenEntity, ...props },
  ref,
) {
  const { formatRelative } = useFormat('minute');
  const { link: linked, project } = note;
  const link = linked ? (
    <PillHoverCard target={linkTarget(linked)}>
      <EntityPill
        size="sm"
        entity={linked}
        onClick={onOpenEntity && (() => onOpenEntity(linked))}
      />
    </PillHoverCard>
  ) : project ? (
    <PillHoverCard target={{ type: 'project', ...project }}>
      <EntityPill
        size="sm"
        entity={{ type: 'project', ...project }}
        onClick={onOpenEntity && (() => onOpenEntity(project))}
      />
    </PillHoverCard>
  ) : null;
  return useRender({
    ref,
    defaultTagName: 'div',
    render,
    props: mergeProps<'div'>(
      {
        className: noteCardVariants(),
        tabIndex: 0,
        onClick: (event: MouseEvent<HTMLDivElement>) => {
          if (onOpen && !isFromNestedControl(event)) onOpen();
        },
        // Enter on the pill is the pill's: it opens what the pill points at, not the note
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
          if (onOpen && event.key === 'Enter' && event.target === event.currentTarget) onOpen();
        },
        children: (
          <>
            <div className={styles.head}>
              <Icon icon={Notes} size={14} className={styles.icon} />
              <span className={styles.title}>{note.title || 'Untitled'}</span>
            </div>
            {note.preview?.trim() ? (
              <div className={styles.preview}>{note.preview}</div>
            ) : (
              <div className={styles.preview} data-empty="">
                Empty note
              </div>
            )}
            <div className={styles.foot}>
              {link}
              <span className={styles.time}>{formatRelative(note.updatedAt)}</span>
            </div>
          </>
        ),
      },
      props,
    ),
  });
});
