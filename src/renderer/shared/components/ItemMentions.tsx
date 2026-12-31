import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Mention, MentionTargetId, OriginalStart } from '@common/types';
import { MentionsPill, MentionsSection } from '@renderer/components';
import { mentionsQuery } from '../api/mentions';
import { useOpenEntity } from '../hooks/use-open-entity';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

// What mentions a task, project, note or event (core/mentions), as its page and its sheet show
// it: a pill on a task and a note (page and sheet alike) and in an event's sheet, a section on
// a project's page. Both
// leave themselves out until something mentions the item.

// opens a row's source where it lives: an event on its day in the calendar, a series on the
// occurrence core names for it (occurrenceToOpen's)
function useOpenMention(): (mention: Mention) => void {
  const openEntity = useOpenEntity();
  return ({ source }) => openEntity(source.type === 'event' ? source : { id: source.id });
}

/** "@ 7 mentions" on a page, opening the list in a popover; nothing while none */
export function ItemMentionsPill({
  targetId,
  originalStart,
}: {
  targetId: MentionTargetId;
  /** an occurrence of a series: what mentions it and what mentions its series */
  originalStart?: OriginalStart;
}) {
  const api = useWorkspaceApi();
  const mentions = useQuery(mentionsQuery(api, targetId, originalStart));
  const openMention = useOpenMention();
  const [open, setOpen] = useState(false);
  if (!mentions.data?.length) return null;
  return (
    <MentionsPill
      mentions={mentions.data}
      open={open}
      onOpenChange={setOpen}
      onOpen={(mention) => {
        setOpen(false);
        openMention(mention);
      }}
      data-testid="mentions-pill"
    />
  );
}

/**
 * "Mentioned in" in a sheet, folded to one line until opened; nothing while none. On an occurrence
 * of a series (`originalStart`), what mentions it and what mentions its series. On a page
 * (`page`), open and quiet, as its other sections are.
 */
export function ItemMentionsSection({
  targetId,
  originalStart,
  page = false,
  headingLevel,
  tone = 'quiet',
}: {
  targetId: MentionTargetId;
  originalStart?: OriginalStart;
  page?: boolean;
  /** its heading's level: 2 where it sits directly under the page's title (a project's Overview) */
  headingLevel?: 2 | 3;
  /** with `page`: `default` for a section's own heading (the task page); `quiet` by default */
  tone?: 'default' | 'quiet';
}) {
  const api = useWorkspaceApi();
  const mentions = useQuery(mentionsQuery(api, targetId, originalStart));
  const openMention = useOpenMention();
  if (!mentions.data?.length) return null;
  return (
    <MentionsSection
      mentions={mentions.data}
      onOpen={openMention}
      data-testid="mentions-section"
      headingLevel={headingLevel}
      {...(page && { tone, page: true, spacing: 'page' })}
    />
  );
}
