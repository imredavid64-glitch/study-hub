import { describe, it, expect, beforeEach } from 'vitest';
import { state } from '../../src/core/state.js';

describe('StateManager', () => {
  beforeEach(() => {
    state.reset();
  });

  it('initializes with default goals and tasks', () => {
    const s = state.getState();
    expect(s.goals.length).toBeGreaterThan(0);
    expect(s.tasks.length).toBeGreaterThan(0);
    expect(s.sessions.length).toBeGreaterThan(0);
  });

  it('adds and deletes goals', () => {
    const goal = state.addGoal({
      title: 'Master Organic Chemistry',
      subject: 'Chemistry',
      deadline: Date.now() + 100000,
      targetHours: 15,
      priority: 'high',
      status: 'active',
      progress: 0,
      milestones: [],
    });

    expect(state.getState().goals.some(g => g.id === goal.id)).toBe(true);

    state.deleteGoal(goal.id);
    expect(state.getState().goals.some(g => g.id === goal.id)).toBe(false);
  });

  it('adds and updates tasks, awarding XP on completion', () => {
    state.setUser({
      id: 'test-user',
      name: 'Tester',
      major: 'CS',
      weeklyTargetHours: 20,
      targetGpa: 4.0,
      subjects: ['Math'],
      interests: '',
      learningStyle: 'mixed',
      difficulties: '',
      goals: '',
      xp: 100,
      currentStreak: 2,
      longestStreak: 5,
      totalStudyMinutes: 60,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const task = state.addTask({
      title: 'Read chapter 5',
      subject: 'Math',
      estimatedMinutes: 20,
      status: 'todo',
      priority: 'medium',
      tags: ['math'],
    });

    expect(state.getState().tasks.some(t => t.id === task.id)).toBe(true);

    state.updateTask(task.id, { status: 'done' });
    expect(state.getState().user?.xp).toBe(115); // +15 XP
  });

  it('records study session and awards XP', () => {
    state.setUser({
      id: 'test-user',
      name: 'Tester',
      major: 'CS',
      weeklyTargetHours: 20,
      targetGpa: 4.0,
      subjects: ['Math'],
      interests: '',
      learningStyle: 'mixed',
      difficulties: '',
      goals: '',
      xp: 0,
      currentStreak: 1,
      longestStreak: 1,
      totalStudyMinutes: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    state.addStudySession({
      subject: 'Physics',
      mode: 'cards',
      plannedMinutes: 20,
      actualMinutes: 20,
      quality: 9,
      startedAt: Date.now() - 20 * 60000,
    });

    expect(state.getState().user?.totalStudyMinutes).toBe(20);
    expect(state.getState().user?.xp).toBe(30); // 20 * 1.5 = 30 XP
  });

  it('adds notes', () => {
    const note = state.addNote({
      title: 'Newton Laws',
      subject: 'Physics',
      style: 'freeform',
      content: { freeform: 'F = ma' },
      tags: ['physics'],
      images: [],
      isFavorite: false,
    });

    expect(state.getState().notes.some(n => n.id === note.id)).toBe(true);
  });

  it('exports and imports data round-trip', () => {
    state.setUser({
      id: 'test-user',
      name: 'Tester',
      major: 'CS',
      weeklyTargetHours: 20,
      targetGpa: 4.0,
      subjects: ['Math'],
      interests: '',
      learningStyle: 'mixed',
      difficulties: '',
      goals: '',
      xp: 100,
      currentStreak: 2,
      longestStreak: 5,
      totalStudyMinutes: 60,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const json = state.exportData();
    const parsed = JSON.parse(json);
    expect(parsed.version).toBeDefined();
    expect(parsed.user?.name).toBe('Tester');
    expect(parsed.goals.length).toBeGreaterThan(0);

    // Modify state then import back
    state.deleteGoal(state.getState().goals[0].id);
    expect(state.getState().goals.length).toBe(parsed.goals.length - 1);

    const result = state.importData(json);
    expect(result.success).toBe(true);
    expect(state.getState().goals.length).toBe(parsed.goals.length);
  });

  it('rejects invalid import data', () => {
    const result = state.importData('{invalid json');
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();

    const result2 = state.importData(JSON.stringify({ version: 999 }));
    expect(result2.success).toBe(false);
  });

  it('adds and joins groups', () => {
    state.setUser({
      id: 'test-user',
      name: 'Tester',
      major: 'CS',
      weeklyTargetHours: 20,
      targetGpa: 4.0,
      subjects: ['Math'],
      interests: '',
      learningStyle: 'mixed',
      difficulties: '',
      goals: '',
      xp: 100,
      currentStreak: 2,
      longestStreak: 5,
      totalStudyMinutes: 60,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const group = state.addGroup({
      id: 'group-1',
      name: 'Study Group',
      description: 'Math study group',
      subject: 'Mathematics',
      ownerId: 'test-user',
      memberIds: ['test-user'],
      isPublic: true,
      joinCode: 'ABC123',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    expect(group.id).toBe('group-1');
    expect(state.getState().groups.some(g => g.id === 'group-1')).toBe(true);
    expect(state.getState().groups[0].memberIds).toContain('test-user');
    expect(state.getState().groupMemberships.some(m => m.groupId === 'group-1')).toBe(true);
  });

  it('starts and ends shared sessions', () => {
    state.startSharedSession({
      id: 'session-1',
      groupId: 'group-1',
      subject: 'Mathematics',
      mode: 'pomodoro',
      durationMinutes: 25,
      startedAt: Date.now(),
      participantIds: ['test-user'],
      status: 'active',
    });

    expect(state.getState().sharedSessions.length).toBe(1);
    expect(state.getState().sharedSessions[0].status).toBe('active');

    state.endSharedSession('session-1');
    expect(state.getState().sharedSessions[0].status).toBe('completed');
    expect(state.getState().sharedSessions[0].endedAt).toBeDefined();
  });

  it('undo and redo task completion', () => {
    const task = state.addTask({
      title: 'Read chapter 5',
      subject: 'Math',
      estimatedMinutes: 20,
      status: 'todo',
      priority: 'medium',
      tags: ['math'],
    });

    state.updateTask(task.id, { status: 'done' });
    expect(state.getState().tasks.find(t => t.id === task.id)?.status).toBe('done');

    state.undo();
    expect(state.getState().tasks.find(t => t.id === task.id)?.status).toBe('todo');

    state.redo();
    expect(state.getState().tasks.find(t => t.id === task.id)?.status).toBe('done');
  });

  it('canUndo and canRedo reflect stack state', () => {
    expect(state.canUndo()).toBe(false);
    expect(state.canRedo()).toBe(false);

    state.addTask({ title: 'x', subject: 'y', estimatedMinutes: 10, status: 'todo', priority: 'low', tags: [] });
    expect(state.canUndo()).toBe(true);
    expect(state.canRedo()).toBe(false);

    state.undo();
    expect(state.canRedo()).toBe(true);
  });

  it('adds and joins groups', () => {
    state.setUser({
      id: 'test-user',
      name: 'Tester',
      major: 'CS',
      weeklyTargetHours: 20,
      targetGpa: 4.0,
      subjects: ['Math'],
      interests: '',
      learningStyle: 'mixed',
      difficulties: '',
      goals: '',
      xp: 0,
      currentStreak: 0,
      longestStreak: 0,
      totalStudyMinutes: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const group = state.addGroup({
      id: 'group-test',
      name: 'Test Group',
      subject: 'Math',
      ownerId: 'test-user',
      memberIds: ['test-user'],
      isPublic: true,
      joinCode: 'TEST123',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    expect(state.getState().groups.some(g => g.id === group.id)).toBe(true);
    expect(state.getState().groupMemberships.some(m => m.groupId === group.id && m.userId === 'test-user')).toBe(true);

    const group2 = {
      id: 'group-2',
      name: 'Other Group',
      subject: 'Physics',
      ownerId: 'other',
      memberIds: ['other'],
      isPublic: true,
      joinCode: 'PHYS456',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.addGroup(group2);
    state.joinGroup(group2.id);
    expect(state.getState().groupMemberships.some(m => m.groupId === 'group-2' && m.userId === 'test-user')).toBe(true);
  });

  it('leaves a group', () => {
    state.setUser({
      id: 'test-user',
      name: 'Tester',
      major: 'CS',
      weeklyTargetHours: 20,
      targetGpa: 4.0,
      subjects: ['Math'],
      interests: '',
      learningStyle: 'mixed',
      difficulties: '',
      goals: '',
      xp: 0,
      currentStreak: 0,
      longestStreak: 0,
      totalStudyMinutes: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const group = state.addGroup({
      id: 'group-leave',
      name: 'Leave Group',
      subject: 'Math',
      ownerId: 'test-user',
      memberIds: ['test-user'],
      isPublic: true,
      joinCode: 'LEAVE1',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // Leave a group where user is the only member -> group deleted
    state.leaveGroup(group.id);
    expect(state.getState().groups.some(g => g.id === group.id)).toBe(false);
    expect(state.getState().groupMemberships.some(m => m.groupId === group.id)).toBe(false);
  });

  it('adds knowledge node and updates mastery', () => {
    state.addKnowledgeNode({
      id: 'node-1',
      concept: 'Derivatives',
      subject: 'Mathematics',
      connections: ['node-2'],
      strength: 0.5,
      lastReviewed: Date.now(),
      masteryLevel: 40,
    });

    expect(state.getState().knowledgeNodes.some(n => n.id === 'node-1')).toBe(true);

    state.updateNodeMastery('node-1', 80);
    const node = state.getState().knowledgeNodes.find(n => n.id === 'node-1');
    expect(node?.masteryLevel).toBe(80);
    expect(node?.lastReviewed).toBeDefined();
  });

  it('generates weakness predictions', () => {
    state.setUser({
      id: 'test-user',
      name: 'Tester',
      major: 'CS',
      weeklyTargetHours: 20,
      targetGpa: 4.0,
      subjects: ['Math', 'Physics'],
      interests: '',
      learningStyle: 'mixed',
      difficulties: '',
      goals: '',
      xp: 0,
      currentStreak: 0,
      longestStreak: 0,
      totalStudyMinutes: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // Add low-quality math sessions
    state.addStudySession({
      subject: 'Mathematics',
      topic: 'Calculus',
      mode: 'cards',
      plannedMinutes: 30,
      actualMinutes: 30,
      quality: 3,
      startedAt: Date.now(),
      endedAt: Date.now() + 30 * 60000,
    });

    // Add high-quality physics session + flashcards
    state.addStudySession({
      subject: 'Physics',
      topic: 'Mechanics',
      mode: 'cards',
      plannedMinutes: 30,
      actualMinutes: 30,
      quality: 8,
      startedAt: Date.now(),
      endedAt: Date.now() + 30 * 60000,
    });

    state.addFlashcard({
      deckId: 'deck-1',
      question: 'Newton law',
      answer: 'F = ma',
      subject: 'Physics',
      tags: [],
    });

    const predictions = state.getWeaknessPredictions();
    expect(predictions.length).toBeGreaterThan(0);

    const mathPred = predictions.find(p => p.subject === 'Mathematics');
    expect(mathPred?.riskLevel).toBe('medium'); // mixed quality: default 8 + added 3

    const physicsPred = predictions.find(p => p.subject === 'Physics');
    expect(physicsPred?.riskLevel).toBe('low');
  });
});
