import { useQuery } from '@tanstack/react-query';
import type { MentionTargetId, OriginalStart } from '@common/types';
import { MentionsPill, MentionsSection } from '@renderer/components';
import { mentionsQuery } from '../api/mentions';

// What mentions a task, project, note or event (core/mentions), as its page and its sheet show
// it. Both leave themselves out until something mentions the item. A row opens its source where
// it lives, through the window's EntityOpenerProvider: an event on its day in the calendar, a
// series on the occurrence core names for it (occurrenceToOpen's).

/** "@ 7 mentions" on a page, opening the list in a popover; nothing while none */
export function ItemMentionsPill({ targetId }: { targetId: MentionTargetId }) {
  const mentions = useQuery(mentionsQuery(targetId));
  if (!mentions.data?.length) return null;
  return <MentionsPill mentions={mentions.data} data-testid="mentions-pill" />;
}

/**
 * "Mentioned in" in a sheet, folded to one line until opened; nothing while none. On an occurrence
 * of a series (`originalStart`), what mentions it and what mentions its series. On the task page
 * (`page`), open and quiet, as its other sections are.
 */
export function ItemMentionsSection({
  targetId,
  originalStart,
  page = false,
}: {
  targetId: MentionTargetId;
  originalStart?: OriginalStart;
  page?: boolean;
}) {
  const mentions = useQuery(mentionsQuery(targetId, originalStart));
  if (!mentions.data?.length) return null;
  return (
    <MentionsSection
      mentions={mentions.data}
      data-testid="mentions-section"
      {...(page && { tone: 'quiet', spacing: 'page' })}
    />
  );
}
