import { describe, it, expect } from 'vitest';
import {
  newNote,
  filterNotes,
  sortNotes,
  toggleItem,
  noteToStudyItems,
  type Note,
  type CheckItem,
} from '../../src/features/workspace/keep-model.js';

describe('keep-model', () => {
  const baseNote: Note = {
    id: 'n1',
    kind: 'text',
    title: 'Test',
    body: 'Hello',
    items: [],
    color: 'default',
    pinned: false,
    archived: false,
    trashed: false,
    labels: [],
    imageIds: [],
    hideDone: false,
    order: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  it('newNote creates a valid note with defaults', () => {
    const note = newNote({ title: 'Test', body: 'Hello' });
    expect(note.title).toBe('Test');
    expect(note.body).toBe('Hello');
    expect(note.pinned).toBe(false);
    expect(note.archived).toBe(false);
    expect(note.trashed).toBe(false);
    expect(note.id).toMatch(/^keep_/);
  });

  it('filterNotes by search and label', () => {
    const notes: Note[] = [
      { ...baseNote, id: 'n1', title: 'Math formulas', body: 'E=mc2', labels: ['math'], pinned: true, updatedAt: 10 },
      { ...baseNote, id: 'n2', title: 'History date', body: '1776', labels: ['history'], updatedAt: 20 },
      { ...baseNote, id: 'n3', title: 'Archived note', body: 'old', archived: true, updatedAt: 30 },
    ];

    const active = filterNotes(notes, { view: 'notes', query: '', label: undefined });
    expect(active.length).toBe(2);

    const mathOnly = filterNotes(notes, { view: 'notes', query: '', label: 'math' });
    expect(mathOnly.length).toBe(1);
    expect(mathOnly[0].title).toBe('Math formulas');

    const searchRes = filterNotes(notes, { view: 'notes', query: '1776', label: undefined });
    expect(searchRes.length).toBe(1);
    expect(searchRes[0].title).toBe('History date');

    const archivedRes = filterNotes(notes, { view: 'archive', query: '', label: undefined });
    expect(archivedRes.length).toBe(1);
    expect(archivedRes[0].title).toBe('Archived note');
  });

  it('sortNotes: pinned first, then order, then updatedAt desc', () => {
    const notes: Note[] = [
      { ...baseNote, id: 'a', title: 'Normal 1', pinned: false, order: 0, updatedAt: 10 },
      { ...baseNote, id: 'b', title: 'Pinned', pinned: true, order: 0, updatedAt: 5 },
      { ...baseNote, id: 'c', title: 'Normal 2', pinned: false, order: 0, updatedAt: 20 },
    ];
    const sorted = sortNotes(notes);
    expect(sorted[0].title).toBe('Pinned');
    expect(sorted[1].title).toBe('Normal 2');
    expect(sorted[2].title).toBe('Normal 1');
  });

  it('toggleItem flips done state', () => {
    const items: CheckItem[] = [
      { id: 'c1', text: 'Task 1', done: false },
      { id: 'c2', text: 'Task 2', done: true },
    ];
    const updated = toggleItem(items, 'c1');
    expect(updated.find(i => i.id === 'c1')!.done).toBe(true);
    const updated2 = toggleItem(updated, 'c2');
    expect(updated2.find(i => i.id === 'c2')!.done).toBe(false);
  });

  it('noteToStudyItems parses "term :: definition" lines', () => {
    const note1 = { ...baseNote, kind: 'text' as const, body: 'Alpha :: First letter\nBeta :: Second letter\nInvalid line without separator' };
    const items1 = noteToStudyItems(note1);
    expect(items1.items.length).toBe(2);
    expect(items1.items[0].prompt).toBe('Alpha');
    expect(items1.items[0].answer).toBe('First letter');

    const note2 = { ...baseNote, kind: 'list' as const, items: [
      { id: '1', text: 'Water boils at 100C :: True', done: false },
      { id: '2', text: 'Unformated item', done: false },
    ] };
    const items2 = noteToStudyItems(note2);
    expect(items2.items.length).toBe(1);
    expect(items2.items[0].prompt).toBe('Water boils at 100C');
    expect(items2.items[0].answer).toBe('True');
  });
});
