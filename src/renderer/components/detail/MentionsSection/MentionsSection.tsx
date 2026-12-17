import { Mention as MentionIcon } from '../../ui/icons';
import type { Mention } from '@common/types';
import { MentionList } from '../../lists/MentionList';
import { Badge } from '../../ui/Badge';
import { DetailSection, type DetailSectionProps } from '../DetailSection';
import { PillPopover, type PillPopoverProps } from '../PillPopover';
import styles from './MentionsSection.module.css';

/** "7 mentions", "1 mention" */
export function mentionsLabel(count: number): string {
  return `${count} ${count === 1 ? 'mention' : 'mentions'}`;
}

export interface MentionsSectionProps extends Omit<
  DetailSectionProps,
  'title' | 'count' | 'glyph' | 'action' | 'collapsible' | 'children' | 'onOpenChange' | 'open'
> {
  /** core's mentions, as `mentions.list` returns them */
  mentions: Mention[];
  /** opens a row's source */
  onOpen?: (mention: Mention) => void;
  /** how many rows before "Show n more"; 5 by default, 3 on a page */
  limit?: number;
  /**
   * on a detail page, among its sections: open, with no fold, the count as plain text and the
   * first 3 rows. The default when `tone="quiet"`; pass it for a page whose headings are a
   * section's own (the task page)
   */
  page?: boolean;
}

/**
 * "Mentioned in" in a sheet: a collapsible `DetailSection`, folded to its heading line by default
 * (`defaultOpen` opens it), with the count as a badge, over a `MentionList`. On a detail page
 * (`page`, or `tone="quiet"`) it is open and doesn't fold, the count as plain text, as the page's
 * other sections are, showing the first 3 rows.
 */
export function MentionsSection({
  mentions,
  onOpen,
  limit,
  defaultOpen = false,
  page,
  ...props
}: MentionsSectionProps) {
  const quiet = page ?? props.tone === 'quiet';
  return (
    <DetailSection
      collapsible={!quiet}
      defaultOpen={defaultOpen}
      title="Mentioned in"
      count={
        mentions.length === 0 ? undefined : quiet ? (
          mentions.length
        ) : (
          <Badge variant="secondary">{mentions.length}</Badge>
        )
      }
      {...props}
    >
      <MentionList
        mentions={mentions}
        onOpen={onOpen}
        limit={limit ?? (quiet ? 3 : undefined)}
        className={quiet ? styles.hang : undefined}
      />
    </DetailSection>
  );
}

export interface MentionsPillProps extends Omit<
  PillPopoverProps,
  'glyph' | 'label' | 'heading' | 'action' | 'children'
> {
  /** core's mentions, as `mentions.list` returns them */
  mentions: Mention[];
  /** opens a row's source */
  onOpen?: (mention: Mention) => void;
}

/**
 * "@ 7 mentions" on a page (a task's links line, a note's header), opening "Mentioned in" in a
 * `PillPopover`: every row, the list scrolling past ten or so.
 */
export function MentionsPill({ mentions, onOpen, ...props }: MentionsPillProps) {
  return (
    <PillPopover
      glyph={MentionIcon}
      label={mentionsLabel(mentions.length)}
      heading="Mentioned in"
      {...props}
    >
      <MentionList mentions={mentions} onOpen={onOpen} limit={Infinity} />
    </PillPopover>
  );
}
