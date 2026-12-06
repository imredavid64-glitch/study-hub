/** Persistence for lessons and attempts in db 'misc' with key prefixes. */
import { db } from '../../core/db.js';
import type { Lesson, Attempt } from './types.js';

const LESSON_PREFIX = 'video:';
const ATTEMPT_PREFIX = 'videoAttempt:';

export async function listLessons(): Promise<Lesson[]> {
  const entries = await db.entries<Lesson>('misc');
  return entries
    .filter(([k]) => k.startsWith(LESSON_PREFIX))
    .map(([, v]) => v)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getLesson(id: string): Promise<Lesson | undefined> {
  return db.get<Lesson>('misc', LESSON_PREFIX + id);
}

export async function saveLesson(lesson: Lesson): Promise<Lesson> {
  const next = { ...lesson, updatedAt: Date.now() };
  await db.put('misc', LESSON_PREFIX + next.id, next);
  return next;
}

export async function deleteLesson(id: string): Promise<void> {
  await db.delete('misc', LESSON_PREFIX + id);
}

export async function duplicateLesson(id: string): Promise<Lesson | undefined> {
  const lesson = await getLesson(id);
  if (!lesson) return undefined;
  const now = Date.now();
  const copy: Lesson = {
    ...lesson,
    id: `video_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: `${lesson.title} (copy)`,
    createdAt: now,
    updatedAt: now,
    // Don't copy personal notes or local blob (user must re-attach)
    notes: [],
    source: lesson.source.kind === 'local' ? { ...lesson.source, blobId: undefined } : lesson.source,
  };
  await db.put('misc', LESSON_PREFIX + copy.id, copy);
  return copy;
}

export async function listAttempts(lessonId?: string): Promise<Attempt[]> {
  const entries = await db.entries<Attempt>('misc');
  return entries
    .filter(([k, v]) => k.startsWith(ATTEMPT_PREFIX) && (!lessonId || v.lessonId === lessonId))
    .map(([, v]) => v)
    .sort((a, b) => b.startedAt - a.startedAt);
}

export async function getAttempt(id: string): Promise<Attempt | undefined> {
  return db.get<Attempt>('misc', ATTEMPT_PREFIX + id);
}

export async function saveAttempt(attempt: Attempt): Promise<Attempt> {
  await db.put('misc', ATTEMPT_PREFIX + attempt.id, attempt);
  return attempt;
}

export async function deleteAttempt(id: string): Promise<void> {
  await db.delete('misc', ATTEMPT_PREFIX + id);
}

/** Export a lesson as JSON (without local blob). */
export function exportLesson(lesson: Lesson): string {
  const { notes, ...exportable } = lesson;
  return JSON.stringify(exportable, null, 2);
}

/** Import a lesson from JSON. Generates new ID, clears blobId for local sources. */
export function importLesson(json: string): Lesson {
  const parsed = JSON.parse(json);
  const now = Date.now();
  return {
    ...parsed,
    id: `video_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: `${parsed.title} (imported)`,
    createdAt: now,
    updatedAt: now,
    notes: [],
    source: parsed.source?.kind === 'local' ? { ...parsed.source, blobId: undefined } : parsed.source,
  };
}

/** YouTube thumbnail URL (only used when online). */
export function youtubeThumbnail(videoId: string, quality: 'default' | 'hq' | 'mq' | 'sd' | 'maxres' = 'hq'): string {
  const map: Record<string, string> = {
    default: 'default',
    hq: 'hqdefault',
    mq: 'mqdefault',
    sd: 'sddefault',
    maxres: 'maxresdefault',
  };
  return `https://img.youtube.com/vi/${videoId}/${map[quality]}.jpg`;
}

/** Extract YouTube video ID from URL or return the ID if already an ID. */
export function extractYouTubeId(input: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/v\/|youtube\.com\/shorts\/)([^&\n?#]+)/,
    /^[a-zA-Z0-9_-]{11}$/,
  ];
  for (const p of patterns) {
    const m = input.match(p);
    if (m) return m[1] ?? m[0];
  }
  return null;
}