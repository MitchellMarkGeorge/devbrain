import { useQuery } from '@tanstack/react-query';
import { hexColorSchema } from '@common/color';
import type { EventId } from '@common/ids';
import { EditorEntityPill } from '@renderer/editor/EntityPillView';
import type { EditorEntity, EntityLinkPillProps } from '@renderer/editor/types';
import { eventInstanceQuery } from '../api/events';
import { editorEntityRef, useEditorEntity, type EditorEntityRef } from '../hooks/use-editor-entity';
import { instanceSummary } from '../lib/entities';
import { ipcErrorCode } from '../lib/workspace/errors';
import type { OriginalStart } from '@common/types';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * An entity link in a page's editor (WorkspaceEditorHostProvider's `entityPill`): the entity as the
 * open workspace holds it now, from React Query, drawn again when core reports it changed. A link
 * whose id is no id of its type names no entity, so it is drawn as missing without a query. An
 * event link naming one occurrence of a series is that occurrence (`events.getInstance`), named by
 * its day and drawn cancelled once it is no longer on the calendar (or no longer in its series,
 * once the series' time or repeat changed).
 */
export function WorkspaceEntityPill(props: EntityLinkPillProps) {
  const target = editorEntityRef(props.type, props.id);
  if (!target) return <EditorEntityPill {...props} entity={null} />;
  if (target.type === 'event' && props.originalStart) {
    return <OccurrencePill {...props} eventId={target.id} originalStart={props.originalStart} />;
  }
  return <LoadedEntityPill {...props} target={target} />;
}

// the hook lives here, below the id check, so every render of it calls useQuery
function LoadedEntityPill({ target, ...props }: EntityLinkPillProps & { target: EditorEntityRef }) {
  const entity = useEditorEntity(target);
  return <EditorEntityPill {...props} entity={entity} />;
}

function OccurrencePill({
  eventId,
  originalStart,
  ...props
}: EntityLinkPillProps & { eventId: EventId; originalStart: OriginalStart }) {
  const api = useWorkspaceApi();
  const { data, error } = useQuery(eventInstanceQuery(api, { eventId, originalStart }));
  let entity: EditorEntity | null | undefined;
  if (data) {
    const summary = instanceSummary(data, originalStart);
    entity = {
      type: 'event',
      id: summary.id,
      title: summary.title,
      // checked, not resolved: the pill resolves it
      color: hexColorSchema.safeParse(summary.color).data,
      startAt: summary.startAt,
      originalStart: summary.originalStart,
      cancelled: summary.cancelled,
      notInSeries: summary.notInSeries,
    };
  } else if (error && ipcErrorCode(error) === 'not_found') entity = null;
  return <EditorEntityPill {...props} originalStart={originalStart} entity={entity} />;
}
