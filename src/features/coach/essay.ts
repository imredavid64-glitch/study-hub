/**
 * Essay Feedback Lab + Rubric Feedback Helper logic. The heuristic checks are
 * deterministic and work offline; `parseEssayAI` validates model output into
 * the same shape so the UI never cares which mode produced a result. No DOM.
 */
import { asRecord, num, str, strList, unwrap } from './generate.js';
import { clip, normalizeWhitespace, splitParagraphs, splitSentences, tokenize, STOPWORDS, wordCount } from './text.js';

export type AssignmentKind = 'essay' | 'research' | 'presentation' | 'project';
export type CriterionId = 'thesis' | 'structure' | 'evidence' | 'clarity';

export interface Criterion {
  id: CriterionId;
  label: string;
  /** 0-10 */
  score: number;
  comment: string;
}

export interface EssayStats {
  words: number;
  sentences: number;
  paragraphs: number;
  avgSentenceWords: number;
  longSentences: number;
  readingMinutes: number;
}

export interface RubricRow {
  criterion: string;
  /** Share of the grade, percent. Rows sum to 100. */
  weight: number;
  /** 0-10 */
  score: number;
  /** Points (or percentage points) earned on this row. */
  earned: number;
  comment: string;
}

export interface EssayFeedback {
  kind: AssignmentKind;
  /** 0-100 */
  overall: number;
  summary: string;
  criteria: Criterion[];
  strengths: string[];
  improvements: string[];
  stats: EssayStats;
  rubric?: RubricRow[];
  pointsPossible?: number;
  pointsEarned?: number;
}

export interface EssayRecord {
  id: string;
  createdAt: number;
  mode: 'ai' | 'offline';
  variant: 'essay' | 'rubric';
  title: string;
  excerpt: string;
  feedback: EssayFeedback;
}

export const MAX_ESSAY_RECORDS = 30;
export const MAX_ESSAY_CHARS = 12_000;
export const MIN_ESSAY_WORDS = 15;

export const ASSIGNMENT_KINDS: { id: AssignmentKind; label: string }[] = [
  { id: 'essay', label: 'Essay' },
  { id: 'research', label: 'Research paper' },
  { id: 'presentation', label: 'Presentation' },
  { id: 'project', label: 'Project proposal' },
];

const CRITERION_IDS: CriterionId[] = ['thesis', 'structure', 'evidence', 'clarity'];

/** Rubric rows per assignment kind: label for each criterion and its weight (percent). */
const RUBRICS: Record<AssignmentKind, Record<CriterionId, { label: string; weight: number }>> = {
  essay: {
    thesis: { label: 'Thesis and argument', weight: 25 },
    structure: { label: 'Organisation and structure', weight: 25 },
    evidence: { label: 'Evidence and support', weight: 30 },
    clarity: { label: 'Clarity and style', weight: 20 },
  },
  research: {
    thesis: { label: 'Research question / thesis', weight: 20 },
    structure: { label: 'Organisation', weight: 20 },
    evidence: { label: 'Sources and evidence', weight: 40 },
    clarity: { label: 'Clarity and academic tone', weight: 20 },
  },
  presentation: {
    thesis: { label: 'Main message', weight: 25 },
    structure: { label: 'Flow and structure', weight: 30 },
    evidence: { label: 'Supporting detail', weight: 20 },
    clarity: { label: 'Clarity of delivery', weight: 25 },
  },
  project: {
    thesis: { label: 'Goal and problem statement', weight: 30 },
    structure: { label: 'Plan structure', weight: 25 },
    evidence: { label: 'Justification and evidence', weight: 20 },
    clarity: { label: 'Clarity', weight: 25 },
  },
};

const DEFAULT_LABELS: Record<CriterionId, string> = { thesis: 'Thesis', structure: 'Structure', evidence: 'Evidence', clarity: 'Clarity' };

const THESIS_RE =
  /\b(this (?:essay|paper|report|proposal|presentation)|i (?:will )?(?:argue|contend|believe|propose)|(?:we|it) (?:can )?(?:argue|be argued)|argues?|thesis|claims?|in this (?:essay|paper|report)|will (?:examine|explore|discuss|show|demonstrate|analy[sz]e)|should|must|ought|because|therefore|aims? to)\b/i;
const TRANSITION_RE =
  /\b(however|moreover|furthermore|in addition|additionally|on the other hand|for example|for instance|consequently|as a result|therefore|thus|similarly|in contrast|nevertheless|first(?:ly)?|second(?:ly)?|third(?:ly)?|finally|meanwhile|although|whereas|despite)\b/gi;
const CONCLUSION_RE = /\b(in conclusion|to conclude|in summary|to sum up|overall|ultimately|in short|all in all|to summari[sz]e)\b/i;
const EVIDENCE_RE =
  /\b(for example|for instance|such as|according to|research|studies|study|survey|data|evidence|statistics?|percent|experiment|report(?:s|ed)?|found that|shows? that|demonstrates?)\b/gi;
const CITATION_RE = /\([A-Z][A-Za-z'-]+(?: (?:et al\.|and|&) ?[A-Z]?[A-Za-z.'-]*)?,? ?(?:19|20)\d{2}[a-z]?\)|\[\d{1,3}\]/g;
const FILLER_RE = /\b(very|really|a lot|lots of|things?|stuff|basically|actually|literally|kind of|sort of|just|quite|pretty much)\b/gi;
const PASSIVE_RE = /\b(?:is|are|was|were|been|being|be)\s+(?:\w+ly\s+)?(?:\w{3,}ed|made|done|given|shown|seen|taken|known|found|written|built|chosen)\b/gi;

const clamp10 = (n: number): number => Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;
const count = (re: RegExp, text: string): number => (text.match(re) ?? []).length;

export function essayStats(text: string): EssayStats {
  const clean = normalizeWhitespace(text);
  const sentences = splitSentences(clean);
  const words = wordCount(clean);
  const longSentences = sentences.filter(s => wordCount(s) > 35).length;
  return {
    words,
    sentences: sentences.length,
    paragraphs: splitParagraphs(clean).length,
    avgSentenceWords: sentences.length ? Math.round((words / sentences.length) * 10) / 10 : 0,
    longSentences,
    readingMinutes: Math.max(1, Math.round(words / 220)),
  };
}

function contentWords(text: string): Set<string> {
  return new Set(tokenize(text).filter(t => t.length > 3 && !STOPWORDS.has(t)));
}

function scoreThesis(paragraphs: string[], words: number): { score: number; comment: string; candidate: string | null } {
  const intro = paragraphs[0] ?? '';
  const introSentences = splitSentences(intro);
  // A thesis usually sits in the first sentences or ends the introduction.
  const pool = paragraphs.length > 1 ? [...introSentences.slice(0, 3), ...introSentences.slice(-1)] : introSentences.slice(0, 3);
  const candidate = pool.find(s => THESIS_RE.test(s) && wordCount(s) >= 8) ?? null;
  let score = 3;
  let comment: string;
  if (candidate) {
    score += 4;
    const len = wordCount(candidate);
    if (len >= 12 && len <= 45) score += 1;
    const last = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1] : '';
    const overlap = [...contentWords(candidate)].filter(w => contentWords(last).has(w)).length;
    if (overlap >= 2) score += 1;
    comment = `Likely thesis: "${clip(candidate, 160)}"${overlap >= 2 ? ' The conclusion echoes it, which ties the essay together.' : ' Make sure the conclusion comes back to it.'}`;
  } else {
    comment = 'No clear thesis found in the introduction. State your main claim in one sentence near the start, for example "This essay argues that … because …".';
  }
  if (words < 40) score = Math.min(score, 4);
  return { score: clamp10(score), comment, candidate };
}

function scoreStructure(paragraphs: string[], text: string, words: number): { score: number; comment: string } {
  const n = paragraphs.length;
  const transitions = count(TRANSITION_RE, text);
  const last = paragraphs[n - 1] ?? '';
  const hasConclusion = n >= 2 && (CONCLUSION_RE.test(last) || CONCLUSION_RE.test(splitSentences(last)[0] ?? ''));
  const longest = Math.max(0, ...paragraphs.map(wordCount));
  let score = 2;
  if (n >= 3) score += 3;
  if (n >= 4) score += 1;
  if (hasConclusion) score += 2;
  score += transitions >= 3 ? 2 : transitions >= 1 ? 1 : 0;
  if (longest > 220) score -= 1;
  if (n === 1 && words > 150) score = Math.min(score, 3);
  if (words < 40) score = Math.min(score, 4);
  const notes: string[] = [`${n} paragraph${n === 1 ? '' : 's'}`, `${transitions} transition word${transitions === 1 ? '' : 's'}`];
  const tips: string[] = [];
  if (n < 3) tips.push('Aim for an introduction, at least one body paragraph per point, and a conclusion.');
  if (!hasConclusion && n >= 2) tips.push('Close with a conclusion that answers "so what?" (try opening it with "In conclusion" or "Overall").');
  if (transitions < 3 && words > 120) tips.push('Link paragraphs with transitions such as "however", "for example" or "as a result".');
  if (longest > 220) tips.push('Split your longest paragraph so each one has a single job.');
  return { score: clamp10(score), comment: `${notes.join(', ')}.${tips.length ? ' ' + tips.join(' ') : ' The shape reads clearly.'}` };
}

function scoreEvidence(text: string, words: number): { score: number; comment: string } {
  const markers = count(EVIDENCE_RE, text);
  const citations = count(CITATION_RE, text);
  const figures = count(/(?<![\w[(])\d+(?:[.,]\d+)?%?(?![\w\])])/g, text.replace(/^\s*\d+[.)]\s/gm, ''));
  const quotes = count(/["“][^"”\n]{15,}["”]/g, text);
  const hits = markers + citations * 2 + Math.min(figures, 4) + quotes;
  const expected = Math.max(2, words / 120);
  let score = 2 + 6 * Math.min(1, hits / expected) + (citations > 0 ? 1.5 : 0) + (quotes > 0 ? 0.5 : 0);
  if (words < 40) score = Math.min(score, 4);
  const found = [`${markers} evidence cue${markers === 1 ? '' : 's'}`, `${citations} citation${citations === 1 ? '' : 's'}`, `${figures} number${figures === 1 ? '' : 's'}`, `${quotes} quotation${quotes === 1 ? '' : 's'}`];
  const tip = score < 6 ? ' Back each claim with a concrete example, statistic, quotation or source (and cite it).' : citations === 0 ? ' Add citations so a reader can check your sources.' : ' Evidence is well spread.';
  return { score: clamp10(score), comment: `Found ${found.join(', ')}.${tip}` };
}

function scoreClarity(text: string, stats: EssayStats): { score: number; comment: string } {
  const filler = count(FILLER_RE, text);
  const passive = count(PASSIVE_RE, text);
  const fillerPer100 = stats.words ? (filler / stats.words) * 100 : 0;
  const passiveRatio = stats.sentences ? passive / stats.sentences : 0;
  const longRatio = stats.sentences ? stats.longSentences / stats.sentences : 0;
  const lowerI = count(/(^|[\s(])i(?=[\s',.!?])/g, text);
  let score = 8;
  const tips: string[] = [];
  if (stats.avgSentenceWords > 28) {
    score -= 3;
    tips.push(`Sentences average ${stats.avgSentenceWords} words; aim for 15-22.`);
  } else if (stats.avgSentenceWords > 24) {
    score -= 1.5;
    tips.push(`Sentences average ${stats.avgSentenceWords} words; trim a few.`);
  } else if (stats.avgSentenceWords > 0 && stats.avgSentenceWords < 8) {
    score -= 2;
    tips.push('Sentences are very short and choppy; combine related ideas.');
  }
  if (longRatio > 0.2) {
    score -= 2;
    tips.push(`${stats.longSentences} sentences run past 35 words; split them.`);
  } else if (longRatio > 0.1) {
    score -= 1;
    tips.push(`${stats.longSentences} very long sentence${stats.longSentences === 1 ? '' : 's'}; consider splitting.`);
  }
  if (fillerPer100 > 2) {
    score -= 1;
    tips.push(`${filler} filler/vague words (e.g. "very", "things", "a lot"); use precise wording.`);
  }
  if (passiveRatio > 0.3) {
    score -= 1;
    tips.push('Lots of passive voice; name who does what.');
  }
  if (lowerI > 0) {
    score -= 1;
    tips.push('Capitalise the pronoun "I".');
  }
  if (stats.words < 40) score = Math.min(score, 4);
  return { score: clamp10(score), comment: tips.length ? tips.join(' ') : `Readable: ${stats.avgSentenceWords} words per sentence on average, little filler.` };
}

function overallOf(criteria: Criterion[], kind: AssignmentKind): number {
  let total = 0;
  for (const c of criteria) total += c.score * (RUBRICS[kind][c.id].weight / 100);
  return Math.round(total * 10);
}

function summaryFor(overall: number, stats: EssayStats, mode: 'offline' | 'ai' = 'offline'): string {
  const band = overall >= 80 ? 'a strong draft' : overall >= 65 ? 'a solid draft with clear room to improve' : overall >= 50 ? 'a workable draft that needs development' : 'an early draft';
  const measure = `${stats.words} words, ${stats.paragraphs} paragraph${stats.paragraphs === 1 ? '' : 's'}, about ${stats.readingMinutes} min to read.`;
  return mode === 'offline' ? `This looks like ${band} (${measure}) These checks are rule-based, so they flag structure and style, not whether your ideas are right.` : `${band} (${measure})`;
}

/** Deterministic essay review: thesis, structure, evidence and clarity, each 0-10 with a concrete comment. */
export function analyzeEssayHeuristic(text: string, kind: AssignmentKind = 'essay'): EssayFeedback {
  const clean = normalizeWhitespace(text).slice(0, MAX_ESSAY_CHARS * 4);
  const stats = essayStats(clean);
  const paragraphs = splitParagraphs(clean);
  const results: Record<CriterionId, { score: number; comment: string }> = {
    thesis: scoreThesis(paragraphs, stats.words),
    structure: scoreStructure(paragraphs, clean, stats.words),
    evidence: scoreEvidence(clean, stats.words),
    clarity: scoreClarity(clean, stats),
  };
  const criteria: Criterion[] = CRITERION_IDS.map(id => ({ id, label: DEFAULT_LABELS[id], ...results[id] }));
  const strengths: string[] = [];
  const improvements: string[] = [];
  for (const c of criteria) {
    if (c.score >= 7) strengths.push(`${c.label}: ${firstSentence(c.comment)}`);
    else if (c.score <= 6) improvements.push(`${c.label}: ${c.comment}`);
  }
  if (!strengths.length) strengths.push(`You have ${stats.words} words down to work with; revising is much easier than starting.`);
  if (!improvements.length) improvements.push('Read it aloud once; your ear catches clumsy phrasing your eye skips.');
  const overall = overallOf(criteria, kind);
  return { kind, overall, summary: summaryFor(overall, stats), criteria, strengths, improvements, stats };
}

function firstSentence(s: string): string {
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  return m ? m[0] : s;
}

/**
 * Rubric view of a feedback result: weighted rows per assignment kind and, if
 * the points possible are known, points earned. Pure transformation, so it is
 * identical for AI and offline results.
 */
export function applyRubric(feedback: EssayFeedback, kind: AssignmentKind, pointsPossible?: number): EssayFeedback {
  const total = pointsPossible && pointsPossible > 0 ? pointsPossible : 100;
  const rubric: RubricRow[] = feedback.criteria.map(c => {
    const def = RUBRICS[kind][c.id];
    return {
      criterion: def.label,
      weight: def.weight,
      score: c.score,
      earned: Math.round(((c.score / 10) * (def.weight / 100) * total) * 10) / 10,
      comment: c.comment,
    };
  });
  const overall = overallOf(feedback.criteria, kind);
  const result: EssayFeedback = { ...feedback, kind, overall, rubric };
  if (pointsPossible && pointsPossible > 0) {
    result.pointsPossible = pointsPossible;
    result.pointsEarned = Math.round(rubric.reduce((s, r) => s + r.earned, 0) * 10) / 10;
  }
  return result;
}

// ------------------------------------------------------------------ AI path

export function buildEssayPrompt(text: string, kind: AssignmentKind, meta: { title?: string; subject?: string } = {}): string {
  const body = text.length > MAX_ESSAY_CHARS ? text.slice(0, MAX_ESSAY_CHARS) + '\n[truncated]' : text;
  const kindLabel = ASSIGNMENT_KINDS.find(k => k.id === kind)?.label ?? 'essay';
  return `You are a supportive writing coach. Review this student ${kindLabel.toLowerCase()}${meta.title ? ` titled "${meta.title}"` : ''}${meta.subject ? ` for ${meta.subject}` : ''}.
Judge four criteria, each scored 0-10: thesis (clear central claim), structure (intro/body/conclusion, transitions), evidence (examples, sources, data), clarity (concise, precise, readable).
Be specific and quote short phrases from the text. Do not rewrite the whole text.
Return JSON exactly like:
{"overall":0-100,"summary":"2 sentences","criteria":[{"id":"thesis","score":0-10,"comment":"..."},{"id":"structure","score":0-10,"comment":"..."},{"id":"evidence","score":0-10,"comment":"..."},{"id":"clarity","score":0-10,"comment":"..."}],"strengths":["..."],"improvements":["..."]}

TEXT:
"""
${body}
"""`;
}

function criterionIdOf(name: unknown): CriterionId | null {
  const s = String(name ?? '').toLowerCase();
  if (/thesis|claim|main (idea|message)|argument|research question|goal/.test(s)) return 'thesis';
  if (/structure|organi[sz]|flow|plan structure/.test(s)) return 'structure';
  if (/evidence|support|source|justif|detail/.test(s)) return 'evidence';
  if (/clarity|style|readab|language|tone|delivery/.test(s)) return 'clarity';
  return null;
}

/** 0-10 scale; values above 10 are read as percentages. */
function score10(v: unknown): number | null {
  const n = num(v, 0, 100);
  if (n === null) return null;
  return clamp10(n > 10 ? n / 10 : n);
}

/**
 * Validate a model reply into EssayFeedback, using the local analysis as the
 * source of truth for stats and as a filler for criteria the model skipped.
 * Returns null if fewer than 3 of the 4 criteria could be read.
 */
export function parseEssayAI(raw: unknown, baseline: EssayFeedback, kind: AssignmentKind = baseline.kind): EssayFeedback | null {
  const rec = unwrap(raw, 'feedback', 'result', 'analysis');
  if (!rec) return null;
  const found = new Map<CriterionId, { score: number; comment: string }>();

  const critRaw = rec.criteria ?? rec.rubric;
  if (Array.isArray(critRaw)) {
    for (const item of critRaw) {
      const r = asRecord(item);
      if (!r) continue;
      const id = criterionIdOf(r.id ?? r.criterion ?? r.name ?? r.label);
      const score = score10(r.score ?? r.rating);
      if (id && score !== null && !found.has(id)) found.set(id, { score, comment: str(r.comment ?? r.feedback ?? r.notes, 500) });
    }
  }
  for (const id of CRITERION_IDS) {
    if (found.has(id)) continue;
    const v = rec[id];
    const r = asRecord(v);
    const score = score10(r ? r.score : v);
    if (score !== null) found.set(id, { score, comment: r ? str(r.comment ?? r.feedback, 500) : '' });
  }
  if (found.size < 3) return null;

  const criteria: Criterion[] = CRITERION_IDS.map(id => {
    const f = found.get(id);
    const base = baseline.criteria.find(c => c.id === id)!;
    return { id, label: DEFAULT_LABELS[id], score: f?.score ?? base.score, comment: f?.comment || base.comment };
  });
  const strengths = strList(rec.strengths, 6);
  const improvements = strList(rec.improvements ?? rec.suggestions, 8);
  const overall = Math.round(num(rec.overall ?? rec.score, 0, 100) ?? overallOf(criteria, kind));
  return {
    kind,
    overall,
    summary: str(rec.summary ?? rec.feedback, 600) || summaryFor(overall, baseline.stats, 'ai'),
    criteria,
    strengths: strengths.length ? strengths : baseline.strengths,
    improvements: improvements.length ? improvements : baseline.improvements,
    stats: baseline.stats,
  };
}

// ------------------------------------------------------------------ history

function sanitizeFeedback(raw: unknown): EssayFeedback | null {
  const r = asRecord(raw);
  if (!r || !Array.isArray(r.criteria)) return null;
  const criteria: Criterion[] = [];
  for (const item of r.criteria) {
    const c = asRecord(item);
    const id = c ? criterionIdOf(c.id) : null;
    const score = c ? score10(c.score) : null;
    if (c && id && score !== null) criteria.push({ id, label: DEFAULT_LABELS[id], score, comment: str(c.comment, 600) });
  }
  if (criteria.length < 3) return null;
  const s = asRecord(r.stats) ?? {};
  const kind = ASSIGNMENT_KINDS.some(k => k.id === r.kind) ? (r.kind as AssignmentKind) : 'essay';
  const out: EssayFeedback = {
    kind,
    overall: Math.round(num(r.overall, 0, 100) ?? 0),
    summary: str(r.summary, 700),
    criteria,
    strengths: strList(r.strengths, 8, 600),
    improvements: strList(r.improvements, 10, 600),
    stats: {
      words: Math.max(0, Math.round(num(s.words, 0, 1e7) ?? 0)),
      sentences: Math.max(0, Math.round(num(s.sentences, 0, 1e6) ?? 0)),
      paragraphs: Math.max(0, Math.round(num(s.paragraphs, 0, 1e5) ?? 0)),
      avgSentenceWords: num(s.avgSentenceWords, 0, 1e4) ?? 0,
      longSentences: Math.max(0, Math.round(num(s.longSentences, 0, 1e6) ?? 0)),
      readingMinutes: Math.max(1, Math.round(num(s.readingMinutes, 0, 1e5) ?? 1)),
    },
  };
  if (Array.isArray(r.rubric)) {
    const rows: RubricRow[] = [];
    for (const item of r.rubric) {
      const row = asRecord(item);
      if (!row) continue;
      const score = score10(row.score);
      const weight = num(row.weight, 0, 100);
      const earned = num(row.earned, 0, 1e6);
      if (score !== null && weight !== null && earned !== null) rows.push({ criterion: str(row.criterion, 80), weight, score, earned, comment: str(row.comment, 600) });
    }
    if (rows.length) out.rubric = rows;
  }
  const pp = num(r.pointsPossible, 0, 1e6);
  const pe = num(r.pointsEarned, 0, 1e6);
  if (pp && pe !== null) {
    out.pointsPossible = pp;
    out.pointsEarned = pe;
  }
  return out;
}

export function normalizeEssayRecords(raw: unknown): EssayRecord[] {
  const out: EssayRecord[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = asRecord(item);
    if (!r || typeof r.id !== 'string') continue;
    const feedback = sanitizeFeedback(r.feedback);
    if (!feedback) continue;
    out.push({
      id: r.id,
      createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0,
      mode: r.mode === 'ai' ? 'ai' : 'offline',
      variant: r.variant === 'rubric' ? 'rubric' : 'essay',
      title: str(r.title, 120) || 'Untitled',
      excerpt: str(r.excerpt, 200),
      feedback,
    });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_ESSAY_RECORDS);
}

export function makeEssayRecord(input: { text: string; title?: string; mode: 'ai' | 'offline'; variant: 'essay' | 'rubric'; feedback: EssayFeedback; now?: number }): EssayRecord {
  const now = input.now ?? Date.now();
  return {
    id: `essay-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
    mode: input.mode,
    variant: input.variant,
    title: input.title?.trim() || clip(input.text.replace(/\s+/g, ' '), 50) || 'Untitled',
    excerpt: clip(input.text.replace(/\s+/g, ' '), 160),
    feedback: input.feedback,
  };
}

export function pushEssayRecord(list: readonly EssayRecord[], record: EssayRecord): EssayRecord[] {
  return [record, ...list.filter(r => r.id !== record.id)].slice(0, MAX_ESSAY_RECORDS);
}
