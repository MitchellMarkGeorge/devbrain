import { Mention as MentionIcon } from '../../ui/icons';
import type { Mention } from '@common/types';
import { MentionList } from '../../lists/MentionList';
import { Badge } from '../../ui/Badge';
import { DetailSection, type DetailSectionProps } from '../DetailSection';
import { PillPopover, type PillPopoverProps } from '../PillPopover';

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
  /** how many rows before "Show n more"; 5 by default, 3 when `tone="quiet"` */
  limit?: number;
}

/**
 * "Mentioned in" in a sheet: a collapsible `DetailSection`, folded to its heading line by default
 * (`defaultOpen` opens it), with the count as a badge, over a `MentionList`. On the task page
 * (`tone="quiet"`) it is open and doesn't fold, its heading quiet with the count as plain text, as
 * the page's Subtasks and Task note are, showing the first 3 rows.
 */
export function MentionsSection({
  mentions,
  onOpen,
  limit,
  defaultOpen = false,
  ...props
}: MentionsSectionProps) {
  const quiet = props.tone === 'quiet';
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
      <MentionList mentions={mentions} onOpen={onOpen} limit={limit ?? (quiet ? 3 : undefined)} />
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

/** A mentions pill's label: "Mentioned in 7", where it is read under a page's title. */
export function mentionedInLabel(count: number): string {
  return `Mentioned in ${count}`;
}

/**
 * "@ Mentioned in 7" on a page (a task's links line, a note's header), opening "Mentioned in" in a
 * `PillPopover`: every row, the list scrolling past ten or so.
 */
export function MentionsPill({ mentions, onOpen, ...props }: MentionsPillProps) {
  return (
    <PillPopover
      glyph={MentionIcon}
      label={mentionedInLabel(mentions.length)}
      heading="Mentioned in"
      {...props}
    >
      <MentionList mentions={mentions} onOpen={onOpen} limit={Infinity} />
    </PillPopover>
  );
}
