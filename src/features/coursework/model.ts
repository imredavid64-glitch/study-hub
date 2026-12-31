/**
 * Coursework model: assignments, grade forecast, resource library and study
 * places. Pure logic (no DOM, no storage) so it can be unit tested; the view in
 * index.ts handles rendering and persistence.
 *
 * Grades are percentages 0-100. A "grade" for the course is the weighted
 * average of graded assignments: sum(pct * weight) / sum(weight).
 */

export const COURSEWORK_DOC_ID = 'coursework-v1';

export type AssignmentStatus = 'todo' | 'in-progress' | 'submitted' | 'graded';

export const STATUSES: Array<{ id: AssignmentStatus; label: string }> = [
  { id: 'todo', label: 'To do' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'graded', label: 'Graded' },
];

export interface Assignment {
  id: string;
  title: string;
  subject: string;
  /** Due date as YYYY-MM-DD (local). */
  due: string;
  /** Share of the course grade, in percent. */
  weight: number;
  /** Points earned; null until graded. */
  earned: number | null;
  /** Points possible. */
  max: number;
  status: AssignmentStatus;
  createdAt: number;
}

export type ResourceKind = 'link' | 'note';

export interface Resource {
  id: string;
  title: string;
  subject: string;
  kind: ResourceKind;
  /** http(s) link; empty for notes. */
  url: string;
  /** Note text or a short description. */
  content: string;
  createdAt: number;
}

export const PLACE_TYPES = ['Library', 'Cafe', 'Campus', 'Home', 'Outdoors', 'Other'] as const;

export interface Place {
  id: string;
  name: string;
  type: string;
  address: string;
  notes: string;
  /** http(s) map or website link; may be empty. */
  url: string;
  createdAt: number;
}

export interface CourseworkData {
  version: 1;
  assignments: Assignment[];
  resources: Resource[];
  places: Place[];
  /** Target course grade (percent) used by the forecast, per normalised subject key; '*' is the default. */
  targets: Record<string, number>;
}

export function emptyData(): CourseworkData {
  return { version: 1, assignments: [], resources: [], places: [], targets: { '*': 90 } };
}

// --------------------------------------------------------------------- helpers

function num(v: unknown): number | null {
  if (typeof v === 'string' && v.trim() === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown, max = 2000): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Parse YYYY-MM-DD as a local date (not UTC, so "today" never shifts a day). */
export function parseDate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Reject rollovers such as 2025-02-31.
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

/** Whole calendar days from `now` until the due date (negative when overdue); null if the date is invalid. */
export function daysUntil(due: string, now: Date = new Date()): number | null {
  const d = parseDate(due);
  if (!d) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}

export function dueLabel(days: number | null): string {
  if (days === null) return 'No date';
  if (days < 0) return days === -1 ? '1 day overdue' : `${-days} days overdue`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `${days} days left`;
}

/** Only http(s) links are allowed so a saved "javascript:" URL can never become a clickable href. */
export function safeUrl(raw: string): string {
  const s = raw.trim();
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

/** Group key for subjects: case/whitespace-insensitive, blank becomes "General". */
export function subjectKey(subject: string): string {
  return subject.trim().replace(/\s+/g, ' ').toLowerCase() || 'general';
}

function subjectLabel(subject: string): string {
  return subject.trim().replace(/\s+/g, ' ') || 'General';
}

// ------------------------------------------------------------------ assignments

/** Graded = has a numeric score and a positive max. */
export function isGraded(a: Pick<Assignment, 'earned' | 'max'>): boolean {
  return a.earned !== null && Number.isFinite(a.earned) && a.max > 0;
}

/** Score as a percentage, or null when ungraded. */
export function percentOf(a: Pick<Assignment, 'earned' | 'max'>): number | null {
  return isGraded(a) ? ((a.earned as number) / a.max) * 100 : null;
}

export interface AssignmentInput {
  title: string;
  subject: string;
  due: string;
  weight: number | string;
  earned: number | string | null;
  max: number | string;
  status?: AssignmentStatus;
}

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Validate form input and produce the stored fields. A score always means
 * "graded", and clearing a score on a graded item drops it back to "submitted".
 */
export function validateAssignment(input: AssignmentInput): Validated<Omit<Assignment, 'id' | 'createdAt'>> {
  const title = str(input.title, 200);
  if (!title) return { ok: false, error: 'Give the assignment a title.' };
  if (!parseDate(input.due)) return { ok: false, error: 'Pick a valid due date.' };
  const weight = num(input.weight);
  if (weight === null || weight < 0 || weight > 100) return { ok: false, error: 'Weight must be between 0 and 100.' };
  const max = num(input.max);
  if (max === null || max <= 0) return { ok: false, error: 'Points possible must be greater than 0.' };
  const earned = input.earned === null ? null : num(input.earned);
  if (input.earned !== null && input.earned !== '' && earned === null) return { ok: false, error: 'Score must be a number.' };
  if (earned !== null && earned < 0) return { ok: false, error: 'Score cannot be negative.' };
  let status = input.status ?? 'todo';
  if (earned !== null) status = 'graded';
  else if (status === 'graded') status = 'submitted';
  return { ok: true, value: { title, subject: subjectLabel(str(input.subject, 80)), due: input.due, weight, earned, max, status } };
}

/** Open work first (soonest due, overdue at the top), then graded work newest first. */
export function sortAssignments(list: readonly Assignment[]): Assignment[] {
  const open = list.filter(a => !isGraded(a)).sort((a, b) => a.due.localeCompare(b.due));
  const done = list.filter(isGraded).sort((a, b) => b.due.localeCompare(a.due));
  return [...open, ...done];
}

/** Ungraded work that is overdue or due within `windowDays` (default a week), soonest first. */
export function highPriority(list: readonly Assignment[], now: Date = new Date(), windowDays = 7): Assignment[] {
  return list
    .filter(a => {
      if (isGraded(a) || a.status === 'submitted') return false;
      const d = daysUntil(a.due, now);
      return d !== null && d <= windowDays;
    })
    .sort((a, b) => a.due.localeCompare(b.due));
}

// ------------------------------------------------------------------------ grades

export interface CurrentGrade {
  /** Weighted grade over graded work, or null when nothing is graded. */
  percent: number | null;
  gradedCount: number;
  gradedWeight: number;
}

/**
 * Weighted current grade over graded assignments. If every graded assignment
 * has weight 0 the plain average is used instead, so the result is never NaN.
 */
export function currentGrade(list: readonly Assignment[]): CurrentGrade {
  const graded = list.filter(isGraded);
  if (graded.length === 0) return { percent: null, gradedCount: 0, gradedWeight: 0 };
  const gradedWeight = graded.reduce((s, a) => s + a.weight, 0);
  const percent =
    gradedWeight > 0
      ? graded.reduce((s, a) => s + (percentOf(a) as number) * a.weight, 0) / gradedWeight
      : graded.reduce((s, a) => s + (percentOf(a) as number), 0) / graded.length;
  return { percent, gradedCount: graded.length, gradedWeight };
}

const GPA_STEPS: Array<[number, number, string]> = [
  [93, 4.0, 'A'],
  [90, 3.7, 'A-'],
  [87, 3.3, 'B+'],
  [83, 3.0, 'B'],
  [80, 2.7, 'B-'],
  [77, 2.3, 'C+'],
  [73, 2.0, 'C'],
  [70, 1.7, 'C-'],
  [67, 1.3, 'D+'],
  [60, 1.0, 'D'],
  [0, 0, 'F'],
];

/** Letter grade and 4.0-scale GPA for a percentage (US-style cut-offs). */
export function gradeBand(percent: number): { letter: string; gpa: number } {
  const r = Math.round(percent);
  const step = GPA_STEPS.find(([min]) => r >= min) ?? GPA_STEPS[GPA_STEPS.length - 1];
  return { letter: step[2], gpa: step[1] };
}

export type NeededStatus =
  /** Nothing left to score (or only zero-weight work left); compare `current` to the target. */
  | 'no-remaining'
  /** The target is already locked in even with zeros on the remaining work. */
  | 'secured'
  /** Reachable: average `needed` percent on the remaining work. */
  | 'reachable'
  /** Even 100% on everything left falls short; `maxPossible` is the best outcome. */
  | 'unreachable';

export interface NeededResult {
  status: NeededStatus;
  /** Average percent required on the remaining work (can be <= 0 when secured, > 100 when unreachable). */
  needed: number | null;
  /** Course grade if all remaining work scores 100%. */
  maxPossible: number | null;
  /** Course grade if all remaining work scores 0%. */
  minPossible: number | null;
  remainingCount: number;
  remainingWeight: number;
  totalWeight: number;
  /** True when tracked weights do not add up to 100, so the forecast treats tracked work as the whole course. */
  weightsOff: boolean;
}

/**
 * What average score is needed on the ungraded work to finish at `target`%?
 *
 * The final grade is modelled as sum(pct * weight) / sum(weight) over every
 * tracked assignment, so weights that do not total 100 still give a sensible
 * answer (flagged via `weightsOff`). Zero-weight assignments never matter.
 */
export function neededOnRemaining(list: readonly Assignment[], target: number): NeededResult {
  const weighted = list.filter(a => a.weight > 0);
  const graded = weighted.filter(isGraded);
  const remaining = weighted.filter(a => !isGraded(a));
  const totalWeight = weighted.reduce((s, a) => s + a.weight, 0);
  const remainingWeight = remaining.reduce((s, a) => s + a.weight, 0);
  const earnedPoints = graded.reduce((s, a) => s + (percentOf(a) as number) * a.weight, 0);
  const base = {
    remainingCount: remaining.length,
    remainingWeight,
    totalWeight,
    weightsOff: Math.abs(totalWeight - 100) > 0.01 && totalWeight > 0,
  };
  if (totalWeight <= 0) return { ...base, status: 'no-remaining', needed: null, maxPossible: null, minPossible: null };

  const minPossible = earnedPoints / totalWeight;
  const maxPossible = (earnedPoints + remainingWeight * 100) / totalWeight;
  if (remainingWeight <= 0) return { ...base, status: 'no-remaining', needed: null, maxPossible, minPossible };

  const needed = (target * totalWeight - earnedPoints) / remainingWeight;
  const status: NeededStatus = needed <= 0 ? 'secured' : needed > 100 ? 'unreachable' : 'reachable';
  return { ...base, status, needed, maxPossible, minPossible };
}

/** Points needed on one assignment worth `max` points to reach `neededPercent`, rounded up to 0.1. */
export function pointsFor(neededPercent: number, max: number): number {
  const p = (clamp(neededPercent, 0, 100) / 100) * max;
  return Math.ceil(p * 10 - 1e-9) / 10 + 0; // + 0 turns -0 into 0
}

export interface SubjectForecast {
  key: string;
  subject: string;
  total: number;
  current: CurrentGrade;
  target: number;
  needed: NeededResult;
}

export const DEFAULT_TARGET = 90;

export function targetFor(targets: Record<string, number>, key: string): number {
  const t = targets[key] ?? targets['*'] ?? DEFAULT_TARGET;
  return Number.isFinite(t) ? clamp(t, 0, 100) : DEFAULT_TARGET;
}

/** Per-subject forecast, sorted by subject name. Subjects are matched case-insensitively. */
export function subjectForecasts(list: readonly Assignment[], targets: Record<string, number> = {}): SubjectForecast[] {
  const groups = new Map<string, { subject: string; items: Assignment[] }>();
  for (const a of list) {
    const key = subjectKey(a.subject);
    const g = groups.get(key);
    if (g) g.items.push(a);
    else groups.set(key, { subject: subjectLabel(a.subject), items: [a] });
  }
  return [...groups.entries()]
    .map(([key, g]) => {
      const target = targetFor(targets, key);
      return { key, subject: g.subject, total: g.items.length, current: currentGrade(g.items), target, needed: neededOnRemaining(g.items, target) };
    })
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/** Plain average of the per-subject current grades (subjects with no graded work are skipped); null if none. */
export function overallAverage(forecasts: readonly SubjectForecast[]): number | null {
  const percents = forecasts.map(f => f.current.percent).filter((p): p is number => p !== null);
  return percents.length ? percents.reduce((s, p) => s + p, 0) / percents.length : null;
}

// --------------------------------------------------------------------- resources

export interface ResourceInput {
  title: string;
  subject: string;
  /** A URL or free-form note text. */
  content: string;
}

/** A pasted http(s) URL becomes a link; anything else is a note. */
export function validateResource(input: ResourceInput): Validated<Omit<Resource, 'id' | 'createdAt'>> {
  const title = str(input.title, 200);
  if (!title) return { ok: false, error: 'Give the resource a title.' };
  const raw = str(input.content, 20_000);
  if (!raw) return { ok: false, error: 'Paste a link or write a note.' };
  const url = /^\S+$/.test(raw) ? safeUrl(raw) : '';
  if (/^https?:\/\//i.test(raw) && /^\S+$/.test(raw) && !url) return { ok: false, error: 'That link does not look valid.' };
  return {
    ok: true,
    value: { title, subject: subjectLabel(str(input.subject, 80)), kind: url ? 'link' : 'note', url, content: url ? '' : raw },
  };
}

/** Resources matching the text query and subject filter ('' = all), newest first. */
export function filterResources(list: readonly Resource[], query = '', subject = ''): Resource[] {
  const q = query.trim().toLowerCase();
  const key = subject ? subjectKey(subject) : '';
  return list
    .filter(r => (!key || subjectKey(r.subject) === key) && (!q || `${r.title} ${r.subject} ${r.content} ${r.url}`.toLowerCase().includes(q)))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Distinct subjects across assignments and resources, for pickers. */
export function knownSubjects(data: Pick<CourseworkData, 'assignments' | 'resources'>): string[] {
  const seen = new Map<string, string>();
  for (const s of [...data.assignments.map(a => a.subject), ...data.resources.map(r => r.subject)]) {
    if (s.trim() && !seen.has(subjectKey(s))) seen.set(subjectKey(s), subjectLabel(s));
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

// ------------------------------------------------------------------------ places

export interface PlaceInput {
  name: string;
  type: string;
  address: string;
  notes: string;
  url: string;
}

export function validatePlace(input: PlaceInput): Validated<Omit<Place, 'id' | 'createdAt'>> {
  const name = str(input.name, 120);
  if (!name) return { ok: false, error: 'Give the place a name.' };
  const rawUrl = str(input.url, 2000);
  const url = rawUrl ? safeUrl(rawUrl) : '';
  if (rawUrl && !url) return { ok: false, error: 'Link must start with http:// or https://.' };
  return {
    ok: true,
    value: { name, type: str(input.type, 40) || 'Other', address: str(input.address, 300), notes: str(input.notes, 1000), url },
  };
}

// ------------------------------------------------------------------ persistence

const STATUS_IDS = new Set<string>(STATUSES.map(s => s.id));

/**
 * Rebuild a trustworthy document from whatever was stored. Drops malformed
 * rows rather than throwing, so one bad record cannot lock the user out.
 */
export function sanitizeData(raw: unknown): CourseworkData {
  const out = emptyData();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const rows = (v: unknown): Array<Record<string, unknown>> =>
    Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [];
  const seen = new Set<string>();
  const idOf = (x: Record<string, unknown>): string | null => {
    const id = str(x.id, 100);
    if (!id || seen.has(id)) return null;
    seen.add(id);
    return id;
  };

  for (const x of rows(r.assignments)) {
    const id = idOf(x);
    const v = validateAssignment({
      title: str(x.title),
      subject: str(x.subject),
      due: str(x.due, 10),
      weight: num(x.weight) ?? 0,
      earned: x.earned === null || x.earned === undefined ? null : num(x.earned),
      max: num(x.max) ?? 0,
      status: STATUS_IDS.has(String(x.status)) ? (x.status as AssignmentStatus) : 'todo',
    });
    if (id && v.ok) out.assignments.push({ id, ...v.value, createdAt: num(x.createdAt) ?? 0 });
  }
  for (const x of rows(r.resources)) {
    const id = idOf(x);
    const title = str(x.title, 200);
    if (!id || !title) continue;
    const url = safeUrl(str(x.url));
    out.resources.push({
      id,
      title,
      subject: subjectLabel(str(x.subject, 80)),
      kind: url ? 'link' : 'note',
      url,
      content: str(x.content, 20_000),
      createdAt: num(x.createdAt) ?? 0,
    });
  }
  for (const x of rows(r.places)) {
    const id = idOf(x);
    const v = validatePlace({ name: str(x.name), type: str(x.type), address: str(x.address), notes: str(x.notes), url: str(x.url) });
    if (id && v.ok) out.places.push({ id, ...v.value, createdAt: num(x.createdAt) ?? 0 });
  }
  if (r.targets && typeof r.targets === 'object') {
    for (const [k, v] of Object.entries(r.targets as Record<string, unknown>)) {
      const n = num(v);
      if (n !== null) out.targets[k.slice(0, 100)] = clamp(n, 0, 100);
    }
  }
  if (out.targets['*'] === undefined) out.targets['*'] = DEFAULT_TARGET;
  return out;
}

// ---------------------------------------------------------------- Google Classroom import

export interface ClassroomImportResult {
  /** New assignments, ready to be given an id and createdAt. */
  added: Array<Omit<Assignment, 'id' | 'createdAt'>>;
  /** Items skipped because the same title, subject and due date already exist. */
  duplicates: number;
  /** Items that could not be used (no title or an invalid date). */
  invalid: number;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

function localToday(now: Date): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

const dupKey = (title: string, subject: string, due: string): string =>
  `${title.trim().toLowerCase()}|${subjectKey(subject)}|${due}`;

/**
 * Convert a Google Classroom JSON export (`{courses:[{name, courseWork:[…]}]}` or a single
 * course object) into assignments. Never throws on bad shapes; unusable items are counted.
 * Items already present in `existing` (same title, subject and due date) are skipped, as are
 * repeats inside the file itself, so importing the same file twice is a no-op.
 */
export function parseClassroomExport(raw: unknown, existing: readonly Assignment[] = [], now: Date = new Date()): ClassroomImportResult {
  const result: ClassroomImportResult = { added: [], duplicates: 0, invalid: 0 };
  if (!raw || typeof raw !== 'object') return result;
  const root = raw as { courses?: unknown };
  const courses: unknown[] = Array.isArray(root.courses) ? root.courses : [raw];
  const seen = new Set(existing.map(a => dupKey(a.title, a.subject, a.due)));

  for (const course of courses) {
    if (!course || typeof course !== 'object') continue;
    const c = course as { name?: unknown; courseWork?: unknown };
    if (!Array.isArray(c.courseWork)) continue;
    const courseName = typeof c.name === 'string' ? c.name.trim() : '';
    for (const work of c.courseWork) {
      if (!work || typeof work !== 'object') {
        result.invalid++;
        continue;
      }
      const w = work as { title?: unknown; dueDate?: unknown; maxPoints?: unknown };
      const title = (typeof w.title === 'string' && w.title.trim()) || courseName;
      const dd = w.dueDate as { year?: unknown; month?: unknown; day?: unknown } | undefined;
      const hasDue = dd && typeof dd === 'object';
      const due = hasDue ? `${Number(dd.year)}-${pad2(Number(dd.month))}-${pad2(Number(dd.day))}` : localToday(now);
      const maxPoints = typeof w.maxPoints === 'number' && w.maxPoints > 0 ? w.maxPoints : 100;
      const v = validateAssignment({ title, subject: courseName || 'Classroom', due, weight: 5, earned: null, max: maxPoints, status: 'todo' });
      if (!v.ok) {
        result.invalid++;
        continue;
      }
      const key = dupKey(v.value.title, v.value.subject, v.value.due);
      if (seen.has(key)) {
        result.duplicates++;
        continue;
      }
      seen.add(key);
      result.added.push(v.value);
    }
  }
  return result;
}
