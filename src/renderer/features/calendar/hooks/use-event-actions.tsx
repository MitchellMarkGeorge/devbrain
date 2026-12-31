import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import type { Event } from '@common/types';
import { useModals } from '@renderer/app/modals';
import { useConfirm } from '@renderer/shared/hooks/use-confirm';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { repeatPhrase } from '../lib/repeat';
import {
  deleteScopes,
  editScopes,
  planDelete,
  planEdit,
  seriesOccurrenceOf,
  type DeleteCall,
  type EditCall,
  type EventPatch,
  type EventTarget,
  type OccurrenceScope,
} from '../lib/occurrence';
import { ScopeDialog } from '../components/edit/ScopeDialog';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import type { WorkspaceApi } from '@renderer/ipc';

/** "Mon, Jun 22" */
export function dayText(date: Date): string {
  return DateTime.fromJSDate(date).toFormat('ccc, LLL d');
}

export function runEdit({ ipc }: WorkspaceApi, call: EditCall): Promise<Event> {
  return call.route === 'update'
    ? ipc.events.update.mutate(call.input)
    : ipc.events.updateOccurrence.mutate(call.input);
}

function runDelete({ ipc }: WorkspaceApi, call: DeleteCall): Promise<void> {
  return call.route === 'delete'
    ? ipc.events.delete.mutate(call.input)
    : ipc.events.deleteOccurrence.mutate(call.input);
}

export interface EditOptions {
  /** what the change is, for the series question: "2:00 – 3:00 PM" ("…should change to …?") */
  summary?: string;
  /** what the change is to, for the series question instead: "title and time" */
  changed?: string;
  /**
   * saved: the event that now holds the change (an occurrence's own row, a new series), and for an
   * occurrence the series as it was before
   */
  onSaved?: (event: Event, scope: OccurrenceScope, series?: Event) => void;
  /** the choices a series' occurrence offers, of those the change allows (all three) */
  scopes?: readonly OccurrenceScope[];
  /** nothing was saved: the series question was cancelled, or the write failed */
  onNotSaved?: () => void;
}

/**
 * Edits and deletes an event from the sheet. A one-off is changed at once (a delete asks first,
 * as `confirmBeforeDeleting` says); an occurrence of a series always asks which occurrences
 * (`ScopeDialog`), then calls that choice's route (`planEdit`, `planDelete`).
 */
export function useEventActions() {
  const api = useWorkspaceApi();
  const { trpc, ipc } = api;
  const modals = useModals();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const showEditError = useMutationErrorToast("Couldn't save the event");
  const showDeleteError = useMutationErrorToast("Couldn't delete the event");

  // the series: the target itself, or fetched for an override
  const seriesOf = useCallback(
    async (target: EventTarget, seriesId: Event['id']) =>
      target.event.id === seriesId
        ? target.event
        : queryClient.query(trpc.events.get.queryOptions({ id: seriesId })),
    [trpc, queryClient],
  );

  const edit = useCallback(
    async (target: EventTarget, patch: EventPatch, options: EditOptions = {}) => {
      const save = (scope: OccurrenceScope, series?: Event) =>
        runEdit(api, planEdit(target, scope, patch, series)).then(
          (saved) => options.onSaved?.(saved, scope, series),
          (error: unknown) => {
            options.onNotSaved?.();
            showEditError(error);
          },
        );
      const occurrence = seriesOccurrenceOf(target);
      if (!occurrence) return save('all');
      let series: Event;
      try {
        series = await seriesOf(target, occurrence.seriesId);
      } catch (error) {
        options.onNotSaved?.();
        showEditError(error);
        return;
      }
      const repeats = repeatPhrase(series.recurrenceRule, series.startAt);
      const day = dayText(occurrence.start);
      let chosen = false;
      const offered = editScopes(patch, series.recurrenceRule).filter(
        (choice) => !options.scopes || options.scopes.includes(choice.scope),
      );
      modals.open((props) => (
        <ScopeDialog
          {...props}
          // Cancel, Esc or a click outside: nothing was saved
          onOpenChange={(open) => {
            if (!open && !chosen) options.onNotSaved?.();
            props.onOpenChange(open);
          }}
          title={`Change "${series.title}"?`}
          description={
            options.changed
              ? `${series.title} repeats ${repeats}, and you changed its ${options.changed}. Which events should change?`
              : `${series.title} repeats ${repeats}. Which events should change${
                  options.summary ? ` to ${options.summary}` : ''
                }?`
          }
          choices={offered}
          describe={(scope) =>
            scope === 'this'
              ? `Only ${day}. The rest of the series stays as it is.`
              : scope === 'following'
                ? `${day} and every later ${series.title}.`
                : `Every ${series.title} in the series.`
          }
          actionLabel="Save"
          onChoose={(scope) => {
            chosen = true;
            void save(scope, series);
          }}
        />
      ));
    },
    [api, modals, seriesOf, showEditError],
  );

  const remove = useCallback(
    async (target: EventTarget, onDeleted?: () => void) => {
      const del = (scope: OccurrenceScope) =>
        runDelete(api, planDelete(target, scope))
          .then(() => onDeleted?.())
          .catch((error: unknown) => showDeleteError(error));
      const description =
        'Its event note is kept and no longer linked to an event. Linked tasks stay as they are.';
      const occurrence = seriesOccurrenceOf(target);
      if (!occurrence) {
        // always asked: an event has no trash to come back from, and "Ask before deleting
        // forever" is about the trash
        const ok = await confirm({
          kind: 'always',
          title: `Delete "${target.event.title}"?`,
          description,
          irreversible: true,
          actionLabel: 'Delete event',
        });
        if (ok) await del('all');
        return;
      }
      let series: Event;
      try {
        series = await seriesOf(target, occurrence.seriesId);
      } catch (error) {
        showDeleteError(error);
        return;
      }
      const day = dayText(occurrence.start);
      modals.open((props) => (
        <ScopeDialog
          {...props}
          title={`Delete "${series.title}"?`}
          description={description}
          irreversible
          choices={deleteScopes(series.recurrenceRule)}
          describe={(scope) =>
            scope === 'this'
              ? `Only ${day}.`
              : scope === 'following'
                ? `${day} and every later ${series.title}.`
                : `Every ${series.title} in the series.`
          }
          actionLabel="Delete event"
          destructive
          onChoose={(scope) => del(scope)}
        />
      ));
    },
    [api, confirm, modals, seriesOf, showDeleteError],
  );

  // stars the event (a series as a whole, a synced one too), as a task's or note's "…" does
  const showFavoriteError = useMutationErrorToast("Couldn't change the favorite");
  const setFavorite = useCallback(
    (event: Pick<Event, 'id'>, favorite: boolean) =>
      void ipc.events.setFavorite
        .mutate({ id: event.id, favorite })
        .catch((error: unknown) => showFavoriteError(error)),
    [ipc, showFavoriteError],
  );

  return { edit, remove, setFavorite };
}
