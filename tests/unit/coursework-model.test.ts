import { describe, it, expect } from 'vitest';
import {
  currentGrade,
  daysUntil,
  dueLabel,
  emptyData,
  filterResources,
  gradeBand,
  highPriority,
  isGraded,
  knownSubjects,
  neededOnRemaining,
  overallAverage,
  parseDate,
  percentOf,
  pointsFor,
  safeUrl,
  sanitizeData,
  sortAssignments,
  subjectForecasts,
  subjectKey,
  validateAssignment,
  validatePlace,
  validateResource,
  type Assignment,
  type Resource,
} from '../../src/features/coursework/model.js';

function a(over: Partial<Assignment> = {}): Assignment {
  return { id: 'a' + Math.random(), title: 'HW', subject: 'Math', due: '2026-03-10', weight: 10, earned: null, max: 100, status: 'todo', createdAt: 1, ...over };
}

describe('dates', () => {
  it('parses valid dates and rejects rollovers', () => {
    expect(parseDate('2026-03-10')).not.toBeNull();
    expect(parseDate('2026-02-31')).toBeNull();
    expect(parseDate('10/03/2026')).toBeNull();
    expect(parseDate('')).toBeNull();
  });
  it('counts calendar days regardless of time of day', () => {
    const now = new Date(2026, 2, 10, 23, 59);
    expect(daysUntil('2026-03-10', now)).toBe(0);
    expect(daysUntil('2026-03-13', now)).toBe(3);
    expect(daysUntil('2026-03-08', now)).toBe(-2);
    expect(daysUntil('nope', now)).toBeNull();
  });
  it('labels due dates', () => {
    expect(dueLabel(null)).toBe('No date');
    expect(dueLabel(-1)).toBe('1 day overdue');
    expect(dueLabel(-3)).toBe('3 days overdue');
    expect(dueLabel(0)).toBe('Due today');
    expect(dueLabel(1)).toBe('Due tomorrow');
    expect(dueLabel(5)).toBe('5 days left');
  });
});

describe('percentOf / isGraded', () => {
  it('is null when ungraded or max is not positive', () => {
    expect(percentOf({ earned: null, max: 100 })).toBeNull();
    expect(percentOf({ earned: 5, max: 0 })).toBeNull();
    expect(isGraded({ earned: NaN, max: 10 })).toBe(false);
  });
  it('treats a zero score as graded', () => {
    expect(percentOf({ earned: 0, max: 50 })).toBe(0);
    expect(percentOf({ earned: 45, max: 50 })).toBe(90);
  });
});

describe('validateAssignment', () => {
  const ok = { title: ' Essay ', subject: '  physics ', due: '2026-03-10', weight: '20', earned: '', max: '50' };
  it('accepts good input, trims, and treats blank score as ungraded', () => {
    const r = validateAssignment(ok);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toMatchObject({ title: 'Essay', subject: 'physics', weight: 20, earned: null, max: 50, status: 'todo' });
    }
  });
  it('a score implies graded; clearing it demotes graded to submitted', () => {
    const graded = validateAssignment({ ...ok, earned: 40 });
    expect(graded.ok && graded.value.status).toBe('graded');
    const cleared = validateAssignment({ ...ok, status: 'graded' });
    expect(cleared.ok && cleared.value.status).toBe('submitted');
  });
  it('defaults a blank subject to General', () => {
    const r = validateAssignment({ ...ok, subject: '   ' });
    expect(r.ok && r.value.subject).toBe('General');
  });
  it.each([
    [{ title: '  ' }, /title/i],
    [{ due: '' }, /due date/i],
    [{ weight: 101 }, /weight/i],
    [{ weight: -1 }, /weight/i],
    [{ weight: 'x' }, /weight/i],
    [{ max: 0 }, /points possible/i],
    [{ earned: -3 }, /negative/i],
    [{ earned: 'abc' }, /number/i],
  ])('rejects %j', (patch, msg) => {
    const r = validateAssignment({ ...ok, ...patch } as typeof ok);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(msg);
  });
});

describe('sorting and priority', () => {
  const now = new Date(2026, 2, 10);
  const over = a({ id: 'over', due: '2026-03-08' });
  const soon = a({ id: 'soon', due: '2026-03-14' });
  const later = a({ id: 'later', due: '2026-04-01' });
  const done = a({ id: 'done', due: '2026-03-01', earned: 80 });
  const sub = a({ id: 'sub', due: '2026-03-11', status: 'submitted' });

  it('sorts open work by due date, then graded work newest first', () => {
    expect(sortAssignments([later, done, soon, over]).map(x => x.id)).toEqual(['over', 'soon', 'later', 'done']);
  });
  it('flags overdue and due-this-week ungraded work only', () => {
    expect(highPriority([later, done, soon, over, sub], now).map(x => x.id)).toEqual(['over', 'soon']);
  });
  it('respects a custom window and ignores invalid dates', () => {
    expect(highPriority([later, soon, a({ due: 'bad' })], now, 30).map(x => x.id)).toEqual([soon.id, later.id]);
  });
});

describe('currentGrade', () => {
  it('is null with no graded items', () => {
    expect(currentGrade([])).toEqual({ percent: null, gradedCount: 0, gradedWeight: 0 });
    expect(currentGrade([a(), a()]).percent).toBeNull();
  });
  it('weights by assignment weight, ignoring ungraded work', () => {
    const g = currentGrade([a({ weight: 30, earned: 90 }), a({ weight: 10, earned: 50 }), a({ weight: 60 })]);
    expect(g.percent).toBeCloseTo(80); // (90*30 + 50*10) / 40
    expect(g.gradedCount).toBe(2);
    expect(g.gradedWeight).toBe(40);
  });
  it('still works when weights do not add up to 100', () => {
    expect(currentGrade([a({ weight: 5, earned: 100 })]).percent).toBe(100);
    expect(currentGrade([a({ weight: 500, earned: 50 }), a({ weight: 500, earned: 100 })]).percent).toBe(75);
  });
  it('falls back to a plain average when all graded weights are 0', () => {
    expect(currentGrade([a({ weight: 0, earned: 60 }), a({ weight: 0, earned: 100 })]).percent).toBe(80);
  });
  it('handles different max values', () => {
    expect(currentGrade([a({ weight: 10, earned: 9, max: 10 }), a({ weight: 10, earned: 150, max: 200 })]).percent).toBe(82.5);
  });
});

describe('gradeBand', () => {
  it('maps percentages to letters and GPA', () => {
    expect(gradeBand(100)).toEqual({ letter: 'A', gpa: 4 });
    expect(gradeBand(92.6)).toEqual({ letter: 'A', gpa: 4 });
    expect(gradeBand(90)).toEqual({ letter: 'A-', gpa: 3.7 });
    expect(gradeBand(75)).toEqual({ letter: 'C', gpa: 2 });
    expect(gradeBand(59)).toEqual({ letter: 'F', gpa: 0 });
    expect(gradeBand(-5).letter).toBe('F');
  });
});

describe('neededOnRemaining', () => {
  it('computes the average needed on remaining work', () => {
    // 50% of the course graded at 80%; to end on 90 we need 100% on the rest.
    const r = neededOnRemaining([a({ weight: 50, earned: 80 }), a({ weight: 50 })], 90);
    expect(r.status).toBe('reachable');
    expect(r.needed).toBeCloseTo(100);
    expect(r.maxPossible).toBeCloseTo(90);
    expect(r.minPossible).toBeCloseTo(40);
    expect(r.remainingCount).toBe(1);
    expect(r.weightsOff).toBe(false);
  });
  it('with nothing graded the needed score is the target', () => {
    const r = neededOnRemaining([a({ weight: 40 }), a({ weight: 60 })], 85);
    expect(r.status).toBe('reachable');
    expect(r.needed).toBeCloseTo(85);
  });
  it('reports unreachable targets with the best possible grade', () => {
    const r = neededOnRemaining([a({ weight: 80, earned: 50 }), a({ weight: 20 })], 90);
    expect(r.status).toBe('unreachable');
    expect(r.needed).toBeCloseTo(250);
    expect(r.maxPossible).toBeCloseTo(60);
  });
  it('reports a secured target when zeros on the rest would still pass', () => {
    const r = neededOnRemaining([a({ weight: 90, earned: 100 }), a({ weight: 10 })], 80);
    expect(r.status).toBe('secured');
    expect(r.needed as number).toBeLessThanOrEqual(0);
    expect(r.minPossible).toBeCloseTo(90);
  });
  it('handles everything graded', () => {
    const r = neededOnRemaining([a({ weight: 100, earned: 70 })], 90);
    expect(r.status).toBe('no-remaining');
    expect(r.needed).toBeNull();
    expect(r.minPossible).toBeCloseTo(70);
    expect(r.maxPossible).toBeCloseTo(70);
  });
  it('handles an empty list and zero-weight-only lists without NaN', () => {
    for (const list of [[], [a({ weight: 0 }), a({ weight: 0, earned: 50 })]]) {
      const r = neededOnRemaining(list, 90);
      expect(r.status).toBe('no-remaining');
      expect(r.needed).toBeNull();
      expect(r.maxPossible).toBeNull();
    }
  });
  it('normalises when weights do not total 100 and flags it', () => {
    // Only 40% of weight tracked: treat tracked work as the whole course.
    const under = neededOnRemaining([a({ weight: 20, earned: 90 }), a({ weight: 20 })], 80);
    expect(under.weightsOff).toBe(true);
    expect(under.totalWeight).toBe(40);
    expect(under.needed).toBeCloseTo(70); // (80*40 - 90*20) / 20
    // Over 100 is handled the same way.
    const over = neededOnRemaining([a({ weight: 100, earned: 100 }), a({ weight: 100 })], 90);
    expect(over.weightsOff).toBe(true);
    expect(over.needed).toBeCloseTo(80);
  });
  it('treats a zero score as graded work, not remaining', () => {
    const r = neededOnRemaining([a({ weight: 50, earned: 0 }), a({ weight: 50 })], 50);
    expect(r.remainingCount).toBe(1);
    expect(r.needed).toBeCloseTo(100);
  });
  it('a target of 0 is always secured', () => {
    expect(neededOnRemaining([a({ weight: 50 })], 0).status).toBe('secured');
  });
});

describe('pointsFor', () => {
  it('converts a percent to points, rounding up to 0.1', () => {
    expect(pointsFor(85, 40)).toBe(34);
    expect(pointsFor(83.3, 30)).toBe(25);
    expect(pointsFor(100.1 + 50, 20)).toBe(20); // clamped to 100%
    expect(pointsFor(-10, 20)).toBe(0);
  });
});

describe('subjectForecasts', () => {
  it('groups case-insensitively and uses per-subject targets', () => {
    const list = [
      a({ subject: 'Math', weight: 50, earned: 80 }),
      a({ subject: ' math ', weight: 50 }),
      a({ subject: 'Physics', weight: 100, earned: 60 }),
      a({ subject: '', weight: 10 }),
    ];
    const out = subjectForecasts(list, { '*': 90, physics: 50 });
    expect(out.map(s => s.subject)).toEqual(['General', 'Math', 'Physics']);
    const math = out.find(s => s.key === 'math')!;
    expect(math.total).toBe(2);
    expect(math.current.percent).toBe(80);
    expect(math.target).toBe(90);
    expect(math.needed.status).toBe('reachable');
    expect(math.needed.needed).toBeCloseTo(100);
    const phys = out.find(s => s.key === 'physics')!;
    expect(phys.target).toBe(50);
    expect(phys.needed.status).toBe('no-remaining');
    expect(out.find(s => s.key === 'general')!.current.percent).toBeNull();
  });
  it('falls back to the default target when none is stored', () => {
    expect(subjectForecasts([a()], {})[0].target).toBe(90);
    expect(subjectForecasts([a()], { '*': Number.NaN })[0].target).toBe(90);
  });
  it('subjectKey normalises blanks and spacing', () => {
    expect(subjectKey('  Computer   Science ')).toBe('computer science');
    expect(subjectKey('')).toBe('general');
  });
});

describe('overallAverage', () => {
  it('averages subjects that have graded work and skips the rest', () => {
    const f = subjectForecasts([a({ subject: 'Math', earned: 80 }), a({ subject: 'Art', earned: 100 }), a({ subject: 'Gym' })]);
    expect(overallAverage(f)).toBe(90);
  });
  it('is null when nothing is graded', () => {
    expect(overallAverage([])).toBeNull();
    expect(overallAverage(subjectForecasts([a()]))).toBeNull();
  });
});

describe('urls and resources', () => {
  it('only allows http(s) links', () => {
    expect(safeUrl('https://example.com/a b')).toBe('https://example.com/a%20b');
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('data:text/html,hi')).toBe('');
    expect(safeUrl('example.com')).toBe('');
    expect(safeUrl('http://')).toBe('');
  });
  it('turns a pasted URL into a link and other text into a note', () => {
    const link = validateResource({ title: 'Khan', subject: 'Math', content: ' https://khanacademy.org ' });
    expect(link.ok && link.value).toMatchObject({ kind: 'link', url: 'https://khanacademy.org/', content: '' });
    const note = validateResource({ title: 'Ch5', subject: '', content: 'see https://x.com for more' });
    expect(note.ok && note.value).toMatchObject({ kind: 'note', url: '', subject: 'General' });
  });
  it('rejects blank titles, blank content and broken links', () => {
    expect(validateResource({ title: '', subject: '', content: 'x' }).ok).toBe(false);
    expect(validateResource({ title: 't', subject: '', content: '  ' }).ok).toBe(false);
    expect(validateResource({ title: 't', subject: '', content: 'http://' }).ok).toBe(false);
  });
  it('filters by query and subject, newest first', () => {
    const mk = (id: string, title: string, subject: string, createdAt: number): Resource => ({ id, title, subject, kind: 'note', url: '', content: '', createdAt });
    const list = [mk('1', 'Limits notes', 'Math', 1), mk('2', 'Optics', 'Physics', 2), mk('3', 'Derivatives', 'math', 3)];
    expect(filterResources(list).map(r => r.id)).toEqual(['3', '2', '1']);
    expect(filterResources(list, '', 'MATH').map(r => r.id)).toEqual(['3', '1']);
    expect(filterResources(list, 'optic').map(r => r.id)).toEqual(['2']);
    expect(filterResources(list, 'zzz')).toEqual([]);
  });
  it('lists distinct known subjects', () => {
    const data = emptyData();
    data.assignments.push(a({ subject: 'Math' }), a({ subject: 'physics' }));
    data.resources.push({ id: 'r', title: 't', subject: ' math ', kind: 'note', url: '', content: '', createdAt: 1 }, { id: 's', title: 't', subject: '', kind: 'note', url: '', content: '', createdAt: 1 });
    expect(knownSubjects(data)).toEqual(['Math', 'physics']);
  });
});

describe('validatePlace', () => {
  it('requires a name and an http(s) link when given', () => {
    expect(validatePlace({ name: ' ', type: '', address: '', notes: '', url: '' }).ok).toBe(false);
    expect(validatePlace({ name: 'Lib', type: '', address: '', notes: '', url: 'ftp://x' }).ok).toBe(false);
    const ok = validatePlace({ name: ' Main Library ', type: '', address: '1 High St', notes: 'Quiet floor 3', url: 'https://maps.example.com/x' });
    expect(ok.ok && ok.value).toMatchObject({ name: 'Main Library', type: 'Other', url: 'https://maps.example.com/x' });
  });
});

describe('sanitizeData', () => {
  it('returns an empty document for missing or corrupt input', () => {
    for (const bad of [undefined, null, 5, 'x', [], true]) {
      expect(sanitizeData(bad)).toEqual(emptyData());
    }
  });
  it('drops malformed rows but keeps good ones', () => {
    const d = sanitizeData({
      assignments: [
        { id: '1', title: 'Good', subject: 'Math', due: '2026-03-10', weight: 10, earned: 8, max: 10 },
        { id: '2', title: '', due: '2026-03-10', weight: 10, max: 10 },
        { id: '3', title: 'Bad date', due: 'soon', weight: 10, max: 10 },
        { id: '1', title: 'Dup id', due: '2026-03-10', weight: 10, max: 10 },
        null,
        'junk',
        { title: 'No id', due: '2026-03-10', weight: 10, max: 10 },
      ],
      resources: [{ id: 'r1', title: 'Link', url: 'javascript:alert(1)', content: 'x' }, { id: 'r2' }],
      places: [{ id: 'p1', name: 'Cafe', url: 'bad' }, { id: 'p2', name: 'Lib', url: 'https://l.example' }],
      targets: { '*': 85, math: '95', physics: 'abc', hi: 500 },
    });
    expect(d.assignments.map(x => x.id)).toEqual(['1']);
    expect(d.assignments[0].status).toBe('graded');
    expect(d.resources).toHaveLength(1);
    expect(d.resources[0].url).toBe(''); // unsafe link stripped
    expect(d.resources[0].kind).toBe('note');
    expect(d.places.map(p => p.id)).toEqual(['p2']);
    expect(d.targets).toEqual({ '*': 85, math: 95, hi: 100 });
  });
  it('is idempotent', () => {
    const once = sanitizeData({
      assignments: [{ id: '1', title: 'A', subject: 'x', due: '2026-03-10', weight: 5, earned: null, max: 20, status: 'in-progress' }],
      resources: [{ id: 'r', title: 'R', url: 'https://a.example', createdAt: 5 }],
    });
    expect(sanitizeData(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});
