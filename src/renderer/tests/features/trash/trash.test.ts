import { describe, expect, it } from 'vitest';
import type { NoteId, ProjectId, TaskId } from '@common/ids';
import { trashSearchSchema } from '@renderer/features/trash/api/search';
import {
  countOf,
  deleteAllConsequence,
  deleteConsequence,
  emptyTrashSummary,
} from '@renderer/features/trash/hooks/use-trash-actions';

// Trash's search params and the words its confirmations and toasts use.

describe('trashSearchSchema', () => {
  it('reads the tab and sort, dropping a bad value on its own', () => {
    expect(trashSearchSchema.parse({ tab: 'notes', sort: 'trashed' })).toEqual({
      tab: 'notes',
      sort: 'trashed',
    });
    expect(trashSearchSchema.parse({ tab: 'events', sort: 'trashed' })).toEqual({
      tab: undefined,
      sort: 'trashed',
    });
    expect(trashSearchSchema.parse({})).toEqual({});
  });
});

describe('deleteConsequence', () => {
  it('says what happens to what links to each kind (docs/deleting.md)', () => {
    const item = (entityType: 'tasks' | 'projects' | 'notes') => ({
      id: 'tsk_1' as TaskId,
      entityType,
      title: 'Plan',
    });
    // a trashed row doesn't know its subtasks: said as it applies
    expect(deleteConsequence(item('tasks'))).toContain('If it has subtasks, they go too');
    expect(deleteConsequence(item('tasks'))).toContain('A note linked to it is kept');
    expect(deleteConsequence(item('projects'))).toContain('no longer belong to a project');
    expect(deleteConsequence(item('notes'))).toContain('without the link');
  });
});

describe('deleteAllConsequence', () => {
  const task = { id: 'tsk_1' as TaskId, entityType: 'tasks' as const, title: 'Plan' };
  const note = { id: 'nte_1' as NoteId, entityType: 'notes' as const, title: 'Notes' };

  it("says what one item's delete does, as for one row", () => {
    expect(deleteAllConsequence([task])).toBe(deleteConsequence(task));
  });

  it('counts several, and says what happens to their subtasks and links', () => {
    const text = deleteAllConsequence([task, note]);
    expect(text).toContain('2 items will be removed from the trash for good');
    expect(text).toContain('subtasks');
    expect(text).toContain('without the link');
  });

  it('counts by kind when the rows are one kind, and leaves subtasks out with no task', () => {
    const notes = deleteAllConsequence([note, { ...note, id: 'nte_2' as NoteId }]);
    expect(notes).toContain('2 notes will be removed from the trash for good');
    expect(notes).not.toContain('subtasks');
    expect(countOf([task, { ...task, id: 'tsk_2' as TaskId }])).toBe('2 tasks');
    expect(countOf([task, note])).toBe('2 items');
  });
});

describe('emptyTrashSummary', () => {
  const empty = {
    taskIds: [] as TaskId[],
    projectIds: [] as ProjectId[],
    noteIds: [] as NoteId[],
    keptTaskIds: [] as TaskId[],
    filesNotRemoved: [] as NoteId[],
  };

  it('counts what was deleted', () => {
    expect(
      emptyTrashSummary({
        ...empty,
        taskIds: ['tsk_1' as TaskId, 'tsk_2' as TaskId],
        noteIds: ['nte_1' as NoteId],
      }),
    ).toEqual({ title: 'Deleted 3 items', description: undefined });
    expect(emptyTrashSummary({ ...empty, noteIds: ['nte_1' as NoteId] }).title).toBe(
      'Deleted 1 item',
    );
  });

  it('says what stayed, and why', () => {
    const summary = emptyTrashSummary({
      ...empty,
      keptTaskIds: ['tsk_1' as TaskId],
      filesNotRemoved: ['nte_1' as NoteId, 'nte_2' as NoteId],
    });
    expect(summary.title).toBe('Nothing was deleted');
    expect(summary.description).toBe(
      "1 task stayed, as it has subtasks outside the trash. 2 note files couldn't be removed from the notes folder.",
    );
  });
});
