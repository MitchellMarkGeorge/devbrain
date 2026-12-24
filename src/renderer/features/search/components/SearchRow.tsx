import { type ReactNode } from 'react';
import {
  Notes,
  Projects,
  Calendar,
  Tasks,
  Focus,
  Home,
  Settings,
  Trash,
  Integrations,
  type IconComponent,
} from '@renderer/components/ui/icons';
import {
  TaskStatus,
  type Event,
  type ExternalRef,
  type Meeting,
  type SearchEntityType,
  type SearchResult,
} from '@common/types';
import {
  ColourBar,
  CommandItem,
  glyphColor,
  Icon,
  isDetached,
  providerOf,
  resolveColor,
  SourcePill,
  StatusIcon,
  useFormat,
  type Format,
} from '@renderer/components';
import { type Command as AppCommand } from '@renderer/keyboard';
import { eventEntityRef, type EntityRef } from '@renderer/shared/lib/entities';
import { occurrenceOfResult, type ResultOccurrence } from '../lib/results';
import { highlightToText } from '@renderer/editor/highlight';
import { SearchHighlight } from './SearchHighlight';
import type { EntityItem } from '../hooks/use-at-rest';
import styles from './SearchDialog.module.css';

export const NEW_NOTE = 'note.new';

export type Row =
  // `meeting`: the one of a repeating event the row is
  | { kind: 'result'; key: string; result: SearchResult; meeting?: Meeting }
  // a recent entity, or a type's latest while nothing is typed; `meta` is its right-hand text
  | { kind: 'entity'; key: string; item: EntityItem; meta: string }
  | { kind: 'command'; key: string; command: AppCommand; shortcut?: string };

/**
 * A result's occurrence on the right of its row: the event's bar in its colour (green when it has
 * none, as its pill draws it), then "Weekly 1:1, Jun 16".
 */
function OccurrenceMeta({ title, day, color }: ResultOccurrence) {
  return (
    <span className={styles.occurrence}>
      <ColourBar color={resolveColor(color, 'green')} />
      <span className={styles.occurrenceText}>
        {title}, {day}
      </span>
    </span>
  );
}

export function SearchRow({ row, onOpen }: { row: Row; onOpen: (row: Row) => void }) {
  const format = useFormat();
  const shared = { value: row, onClick: () => onOpen(row) };
  switch (row.kind) {
    case 'result': {
      const { result } = row;
      const { entity } = result;
      const occurrence = occurrenceOfResult(result, format.formatDate);
      return (
        <CommandItem
          {...shared}
          variant="result"
          icon={entityIcon(
            result.entityType,
            result.entityType === 'task' ? result.entity.status : null,
            result.entityType === 'project'
              ? result.entity.color
              : result.entityType === 'event'
                ? (result.entity.color ?? result.entity.calendar.color)
                : null,
          )}
          trailing={'external' in entity ? sourcePill(entity.external, result.key) : undefined}
          description={result.body ? <SearchHighlight html={result.body} /> : undefined}
          meta={
            result.entityType === 'event'
              ? eventTime(
                  foundEventRef(result.entity, row.meeting, format.now).startAt,
                  result.entity.allDay,
                  format,
                )
              : occurrence && <OccurrenceMeta {...occurrence} />
          }
        >
          <SearchHighlight html={result.title} />
        </CommandItem>
      );
    }
    case 'entity': {
      const { item } = row;
      const { entity } = item;
      const status = item.entityType === 'tasks' ? item.entity.status : null;
      const color =
        item.entityType === 'projects'
          ? item.entity.color
          : item.entityType === 'events'
            ? (item.entity.color ?? item.entity.calendar.color)
            : null;
      return (
        <CommandItem
          {...shared}
          variant="result"
          icon={entityIcon(TYPE_OF[item.entityType], status, color)}
          trailing={'external' in entity ? sourcePill(entity.external) : undefined}
          meta={row.meta}
        >
          {entity.title || 'Untitled'}
        </CommandItem>
      );
    }
    case 'command':
      return (
        <CommandItem {...shared} icon={PAGE_ICONS[row.command.id]} shortcut={row.shortcut}>
          {row.command.title.replace(/^Go to /, '')}
        </CommandItem>
      );
  }
}

const TYPE_OF: Record<EntityItem['entityType'], SearchEntityType> = {
  tasks: 'task',
  notes: 'note',
  projects: 'project',
  events: 'event',
};

const TYPE_NAMES: Record<EntityItem['entityType'], string> = {
  tasks: 'Task',
  notes: 'Note',
  projects: 'Project',
  events: 'Event',
};

// a recent row's right side: an event's day and time ("Today 10:30 AM"), else what it is
export function entityMeta(item: EntityItem, format: Format): string {
  if (item.entityType !== 'events') return TYPE_NAMES[item.entityType];
  return eventTime(item.entity.startAt, item.entity.allDay, format);
}

// when an event is: "Today 10:30 AM", or its day alone for an all-day one
function eventTime(startAt: Date, allDay: boolean, format: Format): string {
  return allDay
    ? format.formatDue(startAt)
    : `${format.formatDue(startAt)} ${format.formatTime(startAt)}`;
}

/**
 * What a found event's row opens, and so the time it shows: the meeting it is, or the event where
 * it opens with none named (a one-off, or a repeating event with no meeting around now).
 */
export function foundEventRef(
  event: Event,
  meeting: Meeting | undefined,
  now: Date,
): EntityRef & { startAt: Date } {
  if (meeting) return { id: event.id, ...meeting };
  const ref = eventEntityRef(event, now);
  return { ...ref, startAt: ref.startAt ?? event.startAt };
}

/**
 * An entity's glyph: a task's status, a note's page, a project's folder in its colour, an event's
 * bar in its colour. Colours from core are untrusted; resolveColor parses them as #rrggbb.
 */
function entityIcon(
  type: SearchEntityType,
  status: TaskStatus | null,
  color: string | null,
): ReactNode {
  switch (type) {
    case 'task':
      return <StatusIcon status={status ?? TaskStatus.NOT_STARTED} />;
    case 'note':
      return <Icon icon={Notes} />;
    case 'project':
      return <Icon icon={Projects} style={{ color: glyphColor(resolveColor(color, 'blue')) }} />;
    case 'event':
      return (
        <span className={styles.bar}>
          <ColourBar color={resolveColor(color, 'green')} height={14} />
        </span>
      );
  }
}

/**
 * A synced item's key ("ENG-124") as its source pill; none for a local one or one with no key. A
 * search result's `keyHtml` is that key with what the query matched in bold, drawn in its place
 * when it is the same key: the index follows every write, so it differs only for a moment.
 */
function sourcePill(external: ExternalRef | null | undefined, keyHtml?: string | null): ReactNode {
  if (!external?.key) return undefined;
  return (
    <SourcePill provider={providerOf(external)} detached={isDetached({ external })}>
      {keyHtml && highlightToText(keyHtml) === external.key ? (
        <SearchHighlight html={keyHtml} />
      ) : (
        external.key
      )}
    </SourcePill>
  );
}

// "Go to" lists the commands that go to a page, `nav.<page>`, with these icons
export const PAGE_ICONS: Record<string, IconComponent> = {
  'nav.home': Home,
  'nav.focus': Focus,
  'nav.tasks': Tasks,
  'nav.projects': Projects,
  'nav.notes': Notes,
  'nav.calendar': Calendar,
  'nav.integrations': Integrations,
  'nav.settings': Settings,
  'nav.trash': Trash,
};
