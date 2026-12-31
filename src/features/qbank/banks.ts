/**
 * Pure question-bank logic: types, normalisation, CSV/JSON import + export, search,
 * session building and per-bank progress maths. No DOM, no storage.
 */

import type { QuizQuestion } from '../../core/types.js';
import { inferType, type AnswerRecord, type QuestionType } from './grading.js';

// ---------------------------------------------------------------- types

/** Raw `{q, o, a}` shape used by the curated data (ported from the old app). */
export interface SeedQuestion {
  q: string;
  o: string[] | null;
  a: string;
}

export interface BankSeed {
  id: string;
  name: string;
  exam: string;
  subject: string;
  icon: string;
  desc: string;
  questions: SeedQuestion[];
}

export interface Question {
  q: string;
  type: QuestionType;
  /** Options for multiple choice, otherwise null. */
  o: string[] | null;
  /** Correct answer. For choice questions this is exactly one of `o`. */
  a: string;
  explain?: string;
}

export interface Bank {
  id: string;
  name: string;
  exam: string;
  subject: string;
  icon: string;
  desc: string;
  custom?: boolean;
  questions: Question[];
}

export interface QuestionStat {
  correct: number;
  tried: number;
}

export interface BankProgress {
  attempts: number;
  /** Cumulative correct answers over all attempts. */
  correct: number;
  /** Cumulative questions answered over all attempts. */
  total: number;
  lastPct: number;
  bestPct: number;
  lastAt: number;
  byQuestion: Record<string, QuestionStat>;
}

export type ProgressMap = Record<string, BankProgress>;

export function emptyProgress(): BankProgress {
  return { attempts: 0, correct: 0, total: 0, lastPct: 0, bestPct: 0, lastAt: 0, byQuestion: {} };
}

// ------------------------------------------------------- normalisation

export interface NormalizeResult {
  question?: Question;
  error?: string;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
}

function pick(obj: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const k of keys) {
    if (k in obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return undefined;
}

/** Remove blank and exact (trimmed, case-sensitive) duplicate options, keeping the first. */
export function dedupeOptions(options: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of options) {
    const o = raw.trim();
    if (!o || seen.has(o)) continue;
    seen.add(o);
    out.push(o);
  }
  return out;
}

/**
 * Normalise one raw question object. Returns an error instead of a question when it cannot be graded.
 * Choice questions must have their answer among the options; a case/whitespace mismatch is repaired,
 * and a bare letter ("B") is resolved against the option list.
 */
export function normalizeQuestion(raw: unknown): NormalizeResult {
  if (!raw || typeof raw !== 'object') return { error: 'not an object' };
  const r = raw as Record<string, unknown>;
  const q = str(pick(r, ['q', 'question', 'prompt', 'text']));
  if (!q) return { error: 'missing question text' };
  let answerRaw = pick(r, ['a', 'answer', 'correct', 'correctAnswer', 'correctanswer']);
  if (Array.isArray(answerRaw)) answerRaw = answerRaw.map(str).filter(Boolean).join(' / ');
  const answer = str(answerRaw);
  if (!answer) return { error: `"${truncate(q)}": missing answer` };

  const optsRaw = pick(r, ['o', 'options', 'choices']);
  const options = Array.isArray(optsRaw) ? dedupeOptions(optsRaw.map(str)) : [];
  const explain = str(pick(r, ['explain', 'explanation', 'why'])) || undefined;
  const type = inferType({ o: options, q, type: r.type });

  if (type !== 'choice') {
    const out: Question = { q, type, o: null, a: answer };
    if (explain) out.explain = explain;
    return { question: out };
  }

  // Resolve the answer against the options.
  let match = options.find(o => o === answer);
  if (!match) {
    const key = answer.toLowerCase().replace(/\s+/g, ' ');
    match = options.find(o => o.toLowerCase().replace(/\s+/g, ' ') === key);
  }
  if (!match && /^[A-Za-z]$/.test(answer)) {
    const idx = answer.toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) match = options[idx];
  }
  if (!match) return { error: `"${truncate(q)}": answer "${truncate(answer)}" is not one of the options` };
  const out: Question = { q, type: 'choice', o: options, a: match };
  if (explain) out.explain = explain;
  return { question: out };
}

function truncate(s: string, n = 48): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function normalizeQuestions(raws: readonly unknown[]): { questions: Question[]; errors: string[] } {
  const questions: Question[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  raws.forEach((raw, i) => {
    const res = normalizeQuestion(raw);
    if (!res.question) {
      errors.push(`#${i + 1} ${res.error ?? 'invalid'}`);
      return;
    }
    const key = questionKey(res.question);
    if (seen.has(key)) {
      errors.push(`#${i + 1} "${truncate(res.question.q)}": duplicate question skipped`);
      return;
    }
    seen.add(key);
    questions.push(res.question);
  });
  return { questions, errors };
}

/** Convert a curated seed (old `{q,o,a}` format) to a Bank. Throws away nothing; use tests to validate. */
export function bankFromSeed(seed: BankSeed): Bank {
  return {
    id: seed.id,
    name: seed.name,
    exam: seed.exam,
    subject: seed.subject,
    icon: seed.icon,
    desc: seed.desc,
    questions: seed.questions.map(s => ({
      q: s.q,
      type: s.o && s.o.length >= 2 ? 'choice' : 'written',
      o: s.o && s.o.length >= 2 ? s.o.slice() : null,
      a: s.a,
    })),
  };
}

/** Stable key identifying a question inside a bank (progress is stored per key). */
export function questionKey(q: Pick<Question, 'q'>): string {
  return q.q.trim();
}

// ------------------------------------------------------------- CSV

/** RFC-4180-ish CSV parser: quoted fields, escaped quotes (""), CRLF/LF, newlines inside quotes. */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some(f => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f.trim() !== '')) rows.push(row);
  return rows;
}

const HEADER_ALIASES: Record<string, readonly string[]> = {
  q: ['question', 'q', 'prompt'],
  a: ['answer', 'a', 'correct', 'correctanswer'],
  type: ['type'],
  explain: ['explanation', 'explain'],
  options: ['options', 'choices'],
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

function optionAliases(letter: string, idx: number): string[] {
  const l = letter.toLowerCase();
  return [`option${l}`, `opt${l}`, `choice${l}`, `o${idx + 1}`, `option${idx + 1}`, `choice${idx + 1}`];
}

export interface ImportResult {
  name?: string;
  subject?: string;
  exam?: string;
  questions: Question[];
  errors: string[];
}

/** Parse CSV text with a header row (question|q|prompt, optionA..F, answer|a|correct, type, explanation). */
export function questionsFromCSV(text: string): ImportResult {
  const rows = parseCSV(text);
  if (rows.length === 0) return { questions: [], errors: ['The CSV is empty.'] };
  const header = rows[0].map(h => h.trim().toLowerCase().replace(/[\s_-]+/g, ''));
  const col = (aliases: readonly string[]): number => header.findIndex(h => aliases.includes(h));
  const qCol = col(HEADER_ALIASES.q);
  const aCol = col(HEADER_ALIASES.a);
  if (qCol < 0 || aCol < 0) {
    return { questions: [], errors: ['CSV needs a header row with a "question" column and an "answer" column.'] };
  }
  const typeCol = col(HEADER_ALIASES.type);
  const explainCol = col(HEADER_ALIASES.explain);
  const optionsCol = col(HEADER_ALIASES.options);
  const optCols = OPTION_LETTERS.map((l, i) => col(optionAliases(l, i))).filter(i => i >= 0);

  const raws: unknown[] = rows.slice(1).map(r => {
    let options: string[] = optCols.map(i => (r[i] ?? '').trim()).filter(Boolean);
    if (!options.length && optionsCol >= 0 && r[optionsCol]) {
      options = r[optionsCol].split(/\s*[|;]\s*/).filter(Boolean);
    }
    return {
      q: r[qCol] ?? '',
      a: r[aCol] ?? '',
      o: options,
      type: typeCol >= 0 ? r[typeCol] : undefined,
      explain: explainCol >= 0 ? r[explainCol] : undefined,
    };
  });
  return normalizeQuestions(raws);
}

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function bankToCSV(bank: Pick<Bank, 'questions'>): string {
  const maxOpts = Math.max(0, ...bank.questions.map(q => q.o?.length ?? 0));
  const n = Math.min(maxOpts, OPTION_LETTERS.length);
  const head = ['question', ...OPTION_LETTERS.slice(0, n).map(l => `option${l}`), 'answer', 'type', 'explanation'];
  const lines = [head.join(',')];
  for (const q of bank.questions) {
    const cells = [q.q, ...Array.from({ length: n }, (_, i) => q.o?.[i] ?? ''), q.a, q.type, q.explain ?? ''];
    lines.push(cells.map(csvCell).join(','));
  }
  return lines.join('\n');
}

// ------------------------------------------------------------- JSON

/**
 * Accepts: an array of questions, `{name, subject, exam, questions: [...]}`, or a single question object.
 * Questions may use the old `{q, o, a}` keys or `{question, options, answer}`.
 */
export function questionsFromJSON(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { questions: [], errors: [`Not valid JSON: ${e instanceof Error ? e.message : 'parse error'}`] };
  }
  let list: unknown[];
  let meta: Record<string, unknown> = {};
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).questions)) {
    meta = data as Record<string, unknown>;
    list = meta.questions as unknown[];
  } else if (data && typeof data === 'object') list = [data];
  else return { questions: [], errors: ['Expected an array of questions or an object with a "questions" array.'] };
  const res = normalizeQuestions(list);
  return {
    ...res,
    name: str(meta.name) || undefined,
    subject: str(meta.subject) || undefined,
    exam: str(meta.exam) || undefined,
  };
}

/** Auto-detect JSON vs CSV from pasted text. */
export function parseImport(text: string): ImportResult {
  const t = text.trim();
  if (!t) return { questions: [], errors: ['Nothing to import — paste some JSON or CSV first.'] };
  return t.startsWith('[') || t.startsWith('{') ? questionsFromJSON(t) : questionsFromCSV(t);
}

export function bankToJSON(bank: Pick<Bank, 'name' | 'subject' | 'exam' | 'questions'>): string {
  return JSON.stringify(
    {
      name: bank.name,
      subject: bank.subject,
      exam: bank.exam,
      questions: bank.questions.map(q => ({
        q: q.q,
        ...(q.o ? { o: q.o } : {}),
        a: q.a,
        type: q.type,
        ...(q.explain ? { explain: q.explain } : {}),
      })),
    },
    null,
    2,
  );
}

// ------------------------------------------------------ custom banks

export function makeCustomBank(
  id: string,
  input: { name: string; subject?: string; exam?: string; desc?: string; questions?: Question[] },
): Bank {
  return {
    id,
    name: input.name.trim() || 'Untitled bank',
    exam: input.exam?.trim() || 'Custom',
    subject: input.subject?.trim() || 'General',
    icon: '✏️',
    desc: input.desc?.trim() || '',
    custom: true,
    questions: input.questions ? input.questions.slice() : [],
  };
}

// ---------------------------------------------------------- search

export interface BankFilter {
  query?: string;
  exam?: string;
  subject?: string;
}

function tokens(s: string): string[] {
  return s.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Banks whose name/exam/subject/description match every query word, optionally filtered by exam/subject. */
export function filterBanks(banks: readonly Bank[], f: BankFilter): Bank[] {
  const words = tokens(f.query ?? '');
  return banks.filter(b => {
    if (f.exam && b.exam !== f.exam) return false;
    if (f.subject && b.subject !== f.subject) return false;
    if (!words.length) return true;
    const hay = `${b.name} ${b.exam} ${b.subject} ${b.desc}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

export interface QuestionHit {
  bank: Bank;
  question: Question;
}

/** Find questions across banks whose text or answer contains every query word. */
export function searchQuestions(banks: readonly Bank[], query: string, limit = 30): QuestionHit[] {
  const words = tokens(query);
  if (!words.length) return [];
  const hits: QuestionHit[] = [];
  for (const bank of banks) {
    for (const question of bank.questions) {
      const hay = `${question.q} ${question.a}`.toLowerCase();
      if (words.every(w => hay.includes(w))) {
        hits.push({ bank, question });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}

export function distinct(values: readonly string[]): string[] {
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
}

// --------------------------------------------------------- sessions

export type Rng = () => number;

export function shuffleWith<T>(arr: readonly T[], rng: Rng = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface SessionQuestion {
  question: Question;
  /** Options in presentation order (choice only). */
  options: string[] | null;
}

export interface SessionOptions {
  /** Max questions; omit or <=0 for all. */
  count?: number;
  /** Shuffle question order (default true). */
  shuffleQuestions?: boolean;
  /** Shuffle option order (default true). */
  shuffleOptions?: boolean;
  rng?: Rng;
}

export function buildSession(questions: readonly Question[], opts: SessionOptions = {}): SessionQuestion[] {
  const rng = opts.rng ?? Math.random;
  let pool = opts.shuffleQuestions === false ? questions.slice() : shuffleWith(questions, rng);
  if (opts.count && opts.count > 0) pool = pool.slice(0, opts.count);
  return pool.map(question => ({
    question,
    options: question.o ? (opts.shuffleOptions === false ? question.o.slice() : shuffleWith(question.o, rng)) : null,
  }));
}

// --------------------------------------------------------- progress

/** Weak = tried at least twice and right less than half the time. */
export function isWeak(stat: QuestionStat | undefined): boolean {
  return !!stat && stat.tried >= 2 && stat.correct / stat.tried < 0.5;
}

export function weakQuestions(bank: Pick<Bank, 'questions'>, progress: BankProgress | undefined): Question[] {
  if (!progress) return [];
  return bank.questions.filter(q => isWeak(progress.byQuestion[questionKey(q)]));
}

export interface SessionOutcome {
  key: string;
  /** Fully correct (score 1). Partial credit counts as not-correct for per-question stats. */
  correct: boolean;
}

/** Fold a finished session into a bank's progress. Pure: returns a new object. */
export function recordSession(
  prev: BankProgress | undefined,
  outcomes: readonly SessionOutcome[],
  totalQuestions: number,
  percent: number,
  now = Date.now(),
): BankProgress {
  const p = prev ?? emptyProgress();
  const byQuestion: Record<string, QuestionStat> = {};
  for (const [k, v] of Object.entries(p.byQuestion)) byQuestion[k] = { ...v };
  let correct = 0;
  for (const o of outcomes) {
    const s = byQuestion[o.key] ?? { correct: 0, tried: 0 };
    s.tried += 1;
    if (o.correct) { s.correct += 1; correct += 1; }
    byQuestion[o.key] = s;
  }
  return {
    attempts: p.attempts + 1,
    correct: p.correct + correct,
    total: p.total + Math.max(totalQuestions, outcomes.length),
    lastPct: percent,
    bestPct: Math.max(p.bestPct ?? 0, percent),
    lastAt: now,
    byQuestion,
  };
}

export interface BankStats {
  questions: number;
  /** Distinct questions tried at least once. */
  seen: number;
  /** Tried, and right at least 80% of the time (min 2 tries). */
  mastered: number;
  weak: number;
  /** Cumulative accuracy percent over every answered question, or null if none. */
  accuracy: number | null;
  /** Share of the bank seen, 0-100. */
  coverage: number;
}

export function bankStats(bank: Pick<Bank, 'questions'>, progress: BankProgress | undefined): BankStats {
  const n = bank.questions.length;
  let seen = 0;
  let mastered = 0;
  let weak = 0;
  if (progress) {
    for (const q of bank.questions) {
      const s = progress.byQuestion[questionKey(q)];
      if (!s || s.tried === 0) continue;
      seen++;
      if (isWeak(s)) weak++;
      else if (s.tried >= 2 && s.correct / s.tried >= 0.8) mastered++;
    }
  }
  return {
    questions: n,
    seen,
    mastered,
    weak,
    accuracy: progress && progress.total > 0 ? Math.round((progress.correct / progress.total) * 100) : null,
    coverage: n ? Math.round((seen / n) * 100) : 0,
  };
}

export function outcomesFromRecords(
  session: readonly SessionQuestion[],
  records: readonly AnswerRecord[],
): SessionOutcome[] {
  const byIdx = new Map<number, AnswerRecord>();
  for (const r of records) byIdx.set(r.index, r);
  const out: SessionOutcome[] = [];
  session.forEach((s, i) => {
    const r = byIdx.get(i);
    if (!r || r.skipped) return;
    out.push({ key: questionKey(s.question), correct: r.score >= 1 });
  });
  return out;
}

// ------------------------------------------------- online adapter

/** Subjects offered by the reused Open Trivia service (src/services/questionBank.ts). */
export const ONLINE_SUBJECTS: readonly { subject: string; offlineOnly?: boolean }[] = [
  { subject: 'Computer Science' },
  { subject: 'Mathematics' },
  { subject: 'Science' },
  { subject: 'History' },
  { subject: 'Geography' },
  { subject: 'Literature' },
  { subject: 'Mythology' },
  { subject: 'Art' },
  { subject: 'Music' },
  { subject: 'Film' },
  { subject: 'Television' },
  { subject: 'Video Games' },
  { subject: 'Board Games' },
  { subject: 'Gadgets' },
  { subject: 'Comics' },
  { subject: 'Sports' },
  { subject: 'Politics' },
  { subject: 'Celebrities' },
  { subject: 'Animals' },
  { subject: 'Vehicles' },
  // Only present in the service's built-in offline starter sets.
  { subject: 'Physics', offlineOnly: true },
  { subject: 'Chemistry', offlineOnly: true },
  { subject: 'Biology', offlineOnly: true },
];

/**
 * Convert the service's `QuizQuestion`s into Questions. Handles both shapes the service produces:
 * Open Trivia results (`correctAnswer` is an index into `options`) and built-in starters
 * (`correctAnswer` is a string that is NOT included in `options`).
 */
export function fromQuizQuestions(list: readonly QuizQuestion[], rng: Rng = Math.random): Question[] {
  const out: Question[] = [];
  for (const item of list) {
    const options = (item.options ?? []).map(str);
    let answer: string;
    if (typeof item.correctAnswer === 'number') answer = options[item.correctAnswer] ?? '';
    else if (Array.isArray(item.correctAnswer)) answer = item.correctAnswer.map(str).filter(Boolean).join(' / ');
    else answer = str(item.correctAnswer);
    if (!answer) continue;
    let all = options;
    if (options.length && !options.some(o => o === answer)) all = shuffleWith([...options, answer], rng);
    const res = normalizeQuestion({
      q: item.question,
      o: all,
      a: answer,
      explain: item.explanation,
      type: item.type === 'multiple' || item.type === 'truefalse' ? 'choice' : item.type === 'fillblank' ? 'fill' : item.type,
    });
    if (res.question) out.push(res.question);
  }
  return out;
}

/** Wrap online questions as a throwaway Bank so practice code can treat it like any other. */
export function onlineBank(subject: string, difficulty: string, questions: Question[]): Bank {
  return {
    id: `online:${subject.toLowerCase()}:${difficulty || 'any'}`,
    name: `${subject} (online)`,
    exam: 'Online',
    subject,
    icon: '🌐',
    desc: 'Open Trivia DB',
    questions,
  };
}
