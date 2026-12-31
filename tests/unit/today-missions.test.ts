import { describe, it, expect } from 'vitest';
import { buildMission, missionHeadline, MISSION_MINUTES, MISSION_CARDS, MISSION_TASKS, type MissionSnapshot } from '../../src/features/today/missions.js';

const NOW = new Date('2026-06-15T10:00:00').getTime();

function base(): MissionSnapshot {
  return { now: NOW, tasks: [], goals: [], minutesToday: 0, answersToday: 0 };
}

describe('missionHeadline (old one-liner)', () => {
  it('tasks due today', () => {
    const s = base();
    s.tasks = [{ title: 'Essay', dueDate: NOW, status: 'todo' }, { title: 'Math', dueDate: NOW - 1000, status: 'in_progress' }];
    expect(missionHeadline(s)).toBe('Complete 2 tasks due today');
  });
  it('nearest goal when no due tasks', () => {
    const s = base();
    s.goals = [{ title: 'Final', deadline: NOW + 2 * 86_400_000, status: 'active' }];
    expect(missionHeadline(s)).toContain('Work toward "Final"');
  });
  it('prompt when nothing at all', () => {
    const s = base();
    expect(missionHeadline(s)).toBe('Add your first study goal');
  });
});

describe('buildMission (new three objectives)', () => {
  it('all zero when nothing done', () => {
    const m = buildMission(base());
    expect(m.objectives.map(o => [o.id, o.value, o.done])).toEqual([
      ['minutes', 0, false],
      ['cards', 0, false],
      ['task', 0, false],
    ]);
  });
  it('minutes progress', () => {
    const s = base(); s.minutesToday = 7;
    expect(buildMission(s).objectives.find(o => o.id === 'minutes')?.percent).toBe(Math.round((7 / MISSION_MINUTES) * 100));
  });
  it('cards progress', () => {
    const s = base(); s.answersToday = 5;
    expect(buildMission(s).objectives.find(o => o.id === 'cards')?.percent).toBe(Math.round((5 / MISSION_CARDS) * 100));
  });
  it('task done today counts', () => {
    const s = base();
    s.tasks = [{ title: 'Done', dueDate: NOW, status: 'done', completedAt: NOW }];
    expect(buildMission(s).objectives.find(o => o.id === 'task')?.done).toBe(true);
  });
  it('task completed yesterday does not count', () => {
    const s = base();
    s.tasks = [{ title: 'Done', dueDate: NOW, status: 'done', completedAt: NOW - 86_400_000 }];
    expect(buildMission(s).objectives.find(o => o.id === 'task')?.done).toBe(false);
  });
  it('complete when all three done', () => {
    const s = base();
    s.minutesToday = MISSION_MINUTES;
    s.answersToday = MISSION_CARDS;
    s.tasks = [{ title: 'Done', dueDate: NOW, status: 'done', completedAt: NOW }];
    const m = buildMission(s);
    expect(m.complete).toBe(true);
    expect(m.doneCount).toBe(3);
  });
});