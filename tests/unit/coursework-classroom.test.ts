import { describe, it, expect } from 'vitest';
import { parseClassroomExport, type Assignment } from '../../src/features/coursework/model';

const NOW = new Date(2026, 11, 24);

describe('parseClassroomExport', () => {
  it('maps courses and coursework, padding dates', () => {
    const r = parseClassroomExport(
      { courses: [{ name: 'Biology', courseWork: [{ title: 'Lab 1', dueDate: { year: 2027, month: 3, day: 5 } }, { title: 'Quiz', maxPoints: 20 }] }] },
      [],
      NOW,
    );
    expect(r.added).toHaveLength(2);
    expect(r.added[0]).toMatchObject({ title: 'Lab 1', subject: 'Biology', due: '2027-03-05', weight: 5, earned: null, max: 100, status: 'todo' });
    expect(r.added[1]).toMatchObject({ due: '2026-12-24', max: 20 });
  });

  it('accepts a single course object and falls back to the course name', () => {
    const r = parseClassroomExport({ name: 'History', courseWork: [{ dueDate: { year: 2027, month: 1, day: 2 } }] }, [], NOW);
    expect(r.added).toHaveLength(1);
    expect(r.added[0]).toMatchObject({ title: 'History', subject: 'History' });
  });

  it('skips duplicates in the file and against existing work', () => {
    const existing: Assignment[] = [{ id: 'a', title: 'Lab 1', subject: 'biology', due: '2027-03-05', weight: 5, earned: null, max: 100, status: 'todo', createdAt: 0 }];
    const work = { title: 'Lab 1', dueDate: { year: 2027, month: 3, day: 5 } };
    const r = parseClassroomExport({ courses: [{ name: 'Biology', courseWork: [work, work, { title: 'Lab 2', dueDate: { year: 2027, month: 3, day: 6 } }, { title: 'Lab 2', dueDate: { year: 2027, month: 3, day: 6 } }] }] }, existing, NOW);
    expect(r.added.map(a => a.title)).toEqual(['Lab 2']);
    expect(r.duplicates).toBe(3);
  });

  it('counts unusable items and tolerates junk', () => {
    const r = parseClassroomExport({ courses: [null, 5, { courseWork: 'x' }, { name: '', courseWork: [null, { title: 'Bad', dueDate: { year: 2027, month: 2, day: 31 } }, {}] }] }, [], NOW);
    expect(r.added).toHaveLength(0);
    expect(r.invalid).toBe(3);
    for (const junk of [null, undefined, 'str', 42, [], {}]) expect(parseClassroomExport(junk, [], NOW).added).toEqual([]);
  });
});
