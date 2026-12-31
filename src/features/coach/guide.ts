/**
 * Study Guide Generator and Study Planner Generator. Heuristics build a guide
 * from pasted notes (or a bare topic) and a day-by-day plan without any AI;
 * parse/prompt functions let an AI reply produce the same shapes. Markdown
 * export lives here too so it can be unit-tested. No DOM.
 */
import { asRecord, num, str, strList, unwrap } from './generate.js';
import {
  clip,
  extractKeyTerms,
  normalizeWhitespace,
  pickSummary,
  splitParagraphs,
  splitSentences,
  topKeywords,
  wordCount,
  type KeyTerm,
} from './text.js';

export type Depth = 'quick' | 'standard' | 'deep';

export interface OutlineSection {
  heading: string;
  points: string[];
}

export interface PracticeQuestion {
  question: string;
  answer: string;
}

export interface StudyGuide {
  topic: string;
  subject?: string;
  overview: string;
  outline: OutlineSection[];
  keyTerms: KeyTerm[];
  practiceQuestions: PracticeQuestion[];
  tips: string[];
}

export interface GuideInput {
  topic: string;
  subject?: string;
  /** Pasted notes. Empty = topic-only template guide. */
  notes?: string;
  depth?: Depth;
}

export const MAX_NOTES_CHARS = 12_000;

interface DepthCounts {
  sections: number;
  points: number;
  terms: number;
  questions: number;
}

const DEPTH: Record<Depth, DepthCounts> = {
  quick: { sections: 3, points: 3, terms: 3, questions: 3 },
  standard: { sections: 5, points: 4, terms: 6, questions: 5 },
  deep: { sections: 8, points: 5, terms: 10, questions: 8 },
};

export const DEPTHS: { id: Depth; label: string }[] = [
  { id: 'quick', label: 'Quick' },
  { id: 'standard', label: 'Standard' },
  { id: 'deep', label: 'Deep' },
];

const GENERIC_TIPS = [
  'Close the notes and write what you remember before checking the guide (active recall).',
  'Turn each key term into a flashcard and review it on days 1, 3 and 7.',
  'Answer the practice questions out loud as if teaching a friend.',
  'Mark anything you could not explain and start your next session with it.',
];

// ------------------------------------------------------------------ outline

/** A line that looks like a heading: "# Title", "TITLE", "1. Title", or a short line ending with ":". */
function headingOf(line: string, ctx?: { prevBlank: boolean; next: string }): string | null {
  const t = line.trim();
  if (!t || t.length > 70) return null;
  const md = t.match(/^#{1,6}\s+(.+)$/);
  if (md) return md[1].replace(/[*_`]/g, '').trim();
  const numbered = t.match(/^(?:\d{1,2}[.)]|[IVX]+\.)\s+([A-Z][^.!?]{2,60})$/);
  if (numbered) return numbered[1].trim();
  if (/^[^.!?]{3,60}:$/.test(t)) return t.slice(0, -1).trim();
  if (t.length >= 4 && /[A-Z]/.test(t) && t === t.toUpperCase() && !/[.!?]$/.test(t) && wordCount(t) <= 8) return t.replace(/\b(\w)(\w*)/g, (_m, a: string, b: string) => a + b.toLowerCase());
  // A short, unpunctuated, capitalised line standing alone above a real paragraph.
  if (ctx && ctx.prevBlank && wordCount(t) <= 6 && /^[A-Z]/.test(t) && !/[.!?,;:]$/.test(t) && wordCount(ctx.next) >= 8) return t;
  return null;
}

function outlineFromNotes(notes: string, c: DepthCounts): OutlineSection[] {
  const sections: { heading: string; body: string[] }[] = [];
  let current: { heading: string; body: string[] } | null = null;
  const lines = notes.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const nextLine = lines.slice(li + 1).find(l => l.trim()) ?? '';
    const h = headingOf(line, { prevBlank: li === 0 || !lines[li - 1].trim(), next: nextLine });
    if (h) {
      current = { heading: h, body: [] };
      sections.push(current);
    } else if (line.trim()) {
      if (!current) {
        current = { heading: '', body: [] };
        sections.push(current);
      }
      current.body.push(line);
    }
  }
  const real = sections.filter(s => s.body.length);
  if (real.length >= 2 && real.some(s => s.heading)) {
    return real.slice(0, c.sections).map((s, i) => ({
      heading: s.heading || `Part ${i + 1}`,
      points: pickSummary(s.body.join('\n'), c.points).map(p => clip(p, 200)),
    })).filter(s => s.points.length);
  }
  // No headings: one section per paragraph, named by its top keywords.
  const paragraphs = splitParagraphs(notes).filter(p => wordCount(p) >= 8);
  const groups = paragraphs.length > c.sections ? mergeParagraphs(paragraphs, c.sections) : paragraphs;
  return groups.slice(0, c.sections).map((p, i) => {
    const keys = topKeywords(p, 2);
    const heading = keys.length ? keys.map(k => k.charAt(0).toUpperCase() + k.slice(1)).join(' and ') : `Part ${i + 1}`;
    return { heading, points: pickSummary(p, c.points).map(s => clip(s, 200)) };
  }).filter(s => s.points.length);
}

function mergeParagraphs(paragraphs: string[], target: number): string[] {
  const size = Math.ceil(paragraphs.length / target);
  const out: string[] = [];
  for (let i = 0; i < paragraphs.length; i += size) out.push(paragraphs.slice(i, i + size).join('\n\n'));
  return out;
}

// ---------------------------------------------------------------- questions

function questionsFromNotes(notes: string, terms: KeyTerm[], c: DepthCounts): PracticeQuestion[] {
  const out: PracticeQuestion[] = [];
  const used = new Set<string>();
  const push = (q: PracticeQuestion): void => {
    const k = q.question.toLowerCase();
    if (out.length >= c.questions || used.has(k)) return;
    used.add(k);
    out.push(q);
  };
  // 1) Definition questions from key terms; 2) cloze from the sentence; 3) explain-style from the headline sentences.
  terms.forEach((t, i) => {
    if (i % 3 === 1) {
      const blanked = blank(t.definition, t.term);
      if (blanked) {
        push({ question: `Fill in the blank: ${blanked}`, answer: t.term });
        return;
      }
    }
    push({ question: i % 3 === 2 ? `Explain "${t.term}" in your own words and give one example.` : `What is ${t.term}?`, answer: t.definition });
  });
  for (const s of pickSummary(notes, c.questions)) {
    const keys = topKeywords(s, 1);
    push({ question: keys[0] ? `Why does ${keys[0]} matter here? Answer from memory, then check.` : 'Summarise this idea from memory.', answer: s });
  }
  return out;
}

/** Replace the term inside its sentence with a blank; null when the term is not literally in it. */
function blank(sentence: string, term: string): string | null {
  const re = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  if (!re.test(sentence)) return null;
  const out = sentence.replace(re, '_____');
  return wordCount(out) >= 6 ? clip(out, 220) : null;
}

// ----------------------------------------------------------------- generate

/** Topic-only template (nothing to extract from): a study framework the learner fills in. */
function templateGuide(topic: string, subject: string | undefined, c: DepthCounts): StudyGuide {
  const t = topic || 'this topic';
  const outline: OutlineSection[] = [
    { heading: 'Big picture', points: [`What problem or question does ${t} address?`, `Where does ${t} fit in ${subject || 'your course'}?`, 'Write a two-sentence summary in your own words.'] },
    { heading: 'Core ideas', points: [`List the 3-5 central ideas of ${t}.`, 'For each, note a definition, a cause or reason, and an example.', 'Draw how they connect (a quick concept map works).'] },
    { heading: 'Worked examples', points: ['Find two solved examples or case studies in your notes or textbook.', 'Cover the solution and reproduce it step by step.', 'Change one detail and solve again.'] },
    { heading: 'Common mistakes', points: ['Check your marked work for repeated errors.', 'Write the correct method next to each mistake.'] },
    { heading: 'Test yourself', points: ['Write 5 questions you would ask if you were the examiner.', 'Answer them closed-book, then mark yourself.'] },
    { heading: 'Connections', points: [`How does ${t} link to other units?`, 'What would a harder exam question on it look like?'] },
  ];
  return {
    topic: t,
    subject,
    overview: `No notes were provided, so this is a study framework for ${t} rather than a summary. Paste your notes to get a guide built from your own material.`,
    outline: outline.slice(0, Math.max(3, c.sections)),
    keyTerms: [],
    practiceQuestions: [
      { question: `Explain ${t} to a friend who has never heard of it.`, answer: 'Self-check: could you do it in under a minute without notes?' },
      { question: `What are the three most important facts or formulas about ${t}?`, answer: 'Write them from memory, then compare with your notes.' },
      { question: `Give an example of ${t} and explain why it fits.`, answer: 'Your example should name the key features and show how it meets them.' },
      { question: `What is a common misconception about ${t}?`, answer: 'Look at your marked work or ask your teacher; note the correction.' },
      { question: `How would you apply ${t} to an unfamiliar problem?`, answer: 'Outline the steps, then test them on a past-paper question.' },
      { question: `How does ${t} connect to the rest of ${subject || 'the course'}?`, answer: 'Name at least two links and explain each in a sentence.' },
    ].slice(0, Math.max(3, c.questions)),
    tips: GENERIC_TIPS,
  };
}

/** Deterministic guide: extractive from notes when given, otherwise a topic template. */
export function generateStudyGuideHeuristic(input: GuideInput): StudyGuide {
  const c = DEPTH[input.depth ?? 'standard'];
  const topic = input.topic.trim();
  const subject = input.subject?.trim() || undefined;
  const notes = normalizeWhitespace(input.notes ?? '').slice(0, MAX_NOTES_CHARS);
  if (wordCount(notes) < 20) return templateGuide(topic, subject, c);

  const keyTerms = extractKeyTerms(notes, c.terms);
  const outline = outlineFromNotes(notes, c);
  const overviewSentences = pickSummary(notes, input.depth === 'quick' ? 2 : 3);
  const derivedTopic = topic || (topKeywords(notes, 2).join(' & ') || 'Study notes');
  return {
    topic: derivedTopic,
    subject,
    overview: overviewSentences.join(' ') || clip(splitSentences(notes)[0] ?? '', 300),
    outline: outline.length ? outline : [{ heading: 'Main ideas', points: pickSummary(notes, c.points) }],
    keyTerms,
    practiceQuestions: questionsFromNotes(notes, keyTerms, c),
    tips: GENERIC_TIPS.slice(0, input.depth === 'quick' ? 2 : 4),
  };
}

// --------------------------------------------------------------- AI: guide

export function buildGuidePrompt(input: GuideInput): string {
  const c = DEPTH[input.depth ?? 'standard'];
  const notes = normalizeWhitespace(input.notes ?? '').slice(0, MAX_NOTES_CHARS);
  return `Create a concise study guide${input.topic ? ` on "${input.topic}"` : ''}${input.subject ? ` for ${input.subject}` : ''}.
${notes ? 'Base it ONLY on the notes below; do not invent facts that are not in them.' : 'No notes were provided; use well-established general knowledge and keep it accurate.'}
Return JSON exactly like:
{"topic":"...","overview":"2-3 sentences","outline":[{"heading":"...","points":["..."]}],"keyTerms":[{"term":"...","definition":"..."}],"practiceQuestions":[{"question":"...","answer":"..."}],"tips":["..."]}
Use up to ${c.sections} outline sections (max ${c.points} points each), ${c.terms} key terms and ${c.questions} practice questions.
${notes ? `\nNOTES:\n"""\n${notes}\n"""` : ''}`;
}

function parseTerms(v: unknown, max: number): KeyTerm[] {
  const out: KeyTerm[] = [];
  const rec = asRecord(v);
  const list: unknown[] = Array.isArray(v) ? v : rec ? Object.entries(rec).map(([term, definition]) => ({ term, definition })) : [];
  for (const item of list) {
    const r = asRecord(item);
    const term = str(r?.term ?? r?.name ?? r?.word, 80);
    const definition = str(r?.definition ?? r?.meaning ?? r?.description, 400);
    if (term && definition) out.push({ term, definition });
    if (out.length >= max) break;
  }
  return out;
}

function parseQuestions(v: unknown, max: number): PracticeQuestion[] {
  const out: PracticeQuestion[] = [];
  for (const item of Array.isArray(v) ? v : []) {
    if (typeof item === 'string') {
      const question = str(item, 300);
      if (question) out.push({ question, answer: 'Answer from memory, then check your notes.' });
    } else {
      const r = asRecord(item);
      const question = str(r?.question ?? r?.q, 300);
      const answer = str(r?.answer ?? r?.a, 500);
      if (question) out.push({ question, answer: answer || 'Answer from memory, then check your notes.' });
    }
    if (out.length >= max) break;
  }
  return out;
}

/** Validate a model reply as a StudyGuide, or null if it has no usable outline/terms/questions. */
export function parseStudyGuideAI(raw: unknown, input: GuideInput): StudyGuide | null {
  const rec = unwrap(raw, 'guide', 'studyGuide', 'study_guide', 'result');
  if (!rec) return null;
  const c = DEPTH[input.depth ?? 'standard'];
  const outline: OutlineSection[] = [];
  for (const item of Array.isArray(rec.outline ?? rec.sections) ? ((rec.outline ?? rec.sections) as unknown[]) : []) {
    const r = asRecord(item);
    if (!r) continue;
    const heading = str(r.heading ?? r.title ?? r.name, 120);
    const points = strList(r.points ?? r.items ?? r.bullets, c.points + 2, 300);
    if (heading && points.length) outline.push({ heading, points });
    if (outline.length >= c.sections + 2) break;
  }
  const keyTerms = parseTerms(rec.keyTerms ?? rec.key_terms ?? rec.terms ?? rec.glossary, c.terms + 2);
  const practiceQuestions = parseQuestions(rec.practiceQuestions ?? rec.practice_questions ?? rec.questions, c.questions + 2);
  // A guide needs at least an outline plus something to practise with.
  if (!outline.length || (!keyTerms.length && !practiceQuestions.length)) return null;
  const tips = strList(rec.tips ?? rec.studyTips, 6, 300);
  return {
    topic: str(rec.topic ?? rec.title, 120) || input.topic.trim() || 'Study guide',
    subject: input.subject?.trim() || undefined,
    overview: str(rec.overview ?? rec.summary, 800),
    outline,
    keyTerms,
    practiceQuestions,
    tips: tips.length ? tips : GENERIC_TIPS.slice(0, 3),
  };
}

// ---------------------------------------------------------------- markdown

const mdEscapeInline = (s: string): string => s.replace(/\r?\n+/g, ' ').trim();

export function studyGuideToMarkdown(g: StudyGuide): string {
  const lines: string[] = [`# ${mdEscapeInline(g.topic) || 'Study guide'}`, ''];
  if (g.subject) lines.push(`*Subject: ${mdEscapeInline(g.subject)}*`, '');
  if (g.overview) lines.push('## Overview', '', mdEscapeInline(g.overview), '');
  if (g.outline.length) {
    lines.push('## Outline', '');
    for (const s of g.outline) {
      lines.push(`### ${mdEscapeInline(s.heading)}`, '');
      for (const p of s.points) lines.push(`- ${mdEscapeInline(p)}`);
      lines.push('');
    }
  }
  if (g.keyTerms.length) {
    lines.push('## Key terms', '');
    for (const t of g.keyTerms) lines.push(`- **${mdEscapeInline(t.term)}**: ${mdEscapeInline(t.definition)}`);
    lines.push('');
  }
  if (g.practiceQuestions.length) {
    lines.push('## Practice questions', '');
    g.practiceQuestions.forEach((q, i) => lines.push(`${i + 1}. ${mdEscapeInline(q.question)}`));
    lines.push('', '### Answers', '');
    g.practiceQuestions.forEach((q, i) => lines.push(`${i + 1}. ${mdEscapeInline(q.answer)}`));
    lines.push('');
  }
  if (g.tips.length) {
    lines.push('## Study tips', '');
    for (const t of g.tips) lines.push(`- ${mdEscapeInline(t)}`);
    lines.push('');
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

// ----------------------------------------------------------------- planner

export type Intensity = 'light' | 'moderate' | 'intense';
export type PlanPhase = 'learn' | 'practice' | 'review' | 'mock';

export interface PlanActivity {
  label: string;
  minutes: number;
}

export interface PlanDay {
  day: number;
  /** YYYY-MM-DD when a start date was given. */
  date?: string;
  title: string;
  phase: PlanPhase;
  focus: string;
  activities: PlanActivity[];
  minutes: number;
}

export interface StudyPlan {
  subject: string;
  days: PlanDay[];
  tips: string[];
  totalHours: number;
}

export interface PlanInput {
  subject: string;
  /** Topics to cover; strings separated by commas/newlines are split by `parseTopics`. */
  topics: string[];
  /** 1-90 */
  days: number;
  hoursPerDay: number;
  intensity?: Intensity;
  /** YYYY-MM-DD, local. */
  startDate?: string;
}

export const MAX_PLAN_DAYS = 90;

export const INTENSITIES: { id: Intensity; label: string; factor: number }[] = [
  { id: 'light', label: 'Light', factor: 0.75 },
  { id: 'moderate', label: 'Moderate', factor: 1 },
  { id: 'intense', label: 'Intense', factor: 1.25 },
];

export function parseTopics(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,;]+/)) {
    const t = part.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim().slice(0, 80);
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out.slice(0, 40);
}

function addDays(start: string, offset: number): string | undefined {
  const m = start.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offset);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Split `minutes` across weighted activities, rounded to 5, with the remainder on the first. */
function allocate(minutes: number, parts: [string, number][]): PlanActivity[] {
  const total = parts.reduce((s, [, w]) => s + w, 0);
  const acts = parts.map(([label, w]) => ({ label, minutes: Math.max(5, Math.round((minutes * w) / total / 5) * 5) }));
  const diff = minutes - acts.reduce((s, a) => s + a.minutes, 0);
  acts[0].minutes = Math.max(5, acts[0].minutes + diff);
  return acts;
}

/**
 * Deterministic plan. The calendar splits into phases: learn (~45%), practice
 * (~25%), review (~20%) and a final mock/rest stretch. Topics rotate through
 * the learn phase and come back in review; the last day is a light recap.
 */
export function generateStudyPlanHeuristic(input: PlanInput): StudyPlan {
  const days = Math.min(MAX_PLAN_DAYS, Math.max(1, Math.round(input.days) || 1));
  const factor = INTENSITIES.find(i => i.id === (input.intensity ?? 'moderate'))?.factor ?? 1;
  const hours = Math.min(12, Math.max(0.25, input.hoursPerDay || 1));
  const baseMinutes = Math.max(15, Math.round((hours * 60 * factor) / 5) * 5);
  const subject = input.subject.trim() || 'Your subject';
  const topics = input.topics.length ? input.topics : [subject];

  const learnEnd = days === 1 ? 0 : Math.max(1, Math.round(days * 0.45));
  const practiceEnd = days <= 2 ? learnEnd : learnEnd + Math.max(1, Math.round(days * 0.25));
  let reviewEnd = days <= 3 ? practiceEnd : practiceEnd + Math.max(1, Math.round(days * 0.2));
  // Always leave room for a mock day (6+ days) and the final recap day (4+ days).
  if (days >= 6) reviewEnd = Math.min(reviewEnd, days - 2);
  else if (days >= 4) reviewEnd = Math.min(reviewEnd, days - 1);

  const plan: PlanDay[] = [];
  for (let i = 0; i < days; i++) {
    const n = i + 1;
    const date = input.startDate ? addDays(input.startDate, i) : undefined;
    let phase: PlanPhase;
    if (days === 1) phase = 'review';
    else if (i < learnEnd) phase = 'learn';
    else if (i < practiceEnd) phase = 'practice';
    else if (i < reviewEnd) phase = 'review';
    else phase = 'mock';
    const last = i === days - 1;
    let minutes = baseMinutes;
    let title: string;
    let focus: string;
    let activities: PlanActivity[];
    const topic = topics[i % topics.length];
    switch (phase) {
      case 'learn': {
        const next = topics[(i + 1) % topics.length];
        title = `Learn: ${topic}`;
        focus = `Understand ${topic} well enough to explain it without notes.`;
        activities = allocate(minutes, [[`Read/watch material on ${topic}`, 40], [`Write notes and 5 flashcards for ${topic}`, 30], [`Closed-book recall of ${topic}`, 20], [`Preview ${next}`, 10]]);
        break;
      }
      case 'practice': {
        const pt = topics[(i - learnEnd) % topics.length];
        title = `Practise: ${pt}`;
        focus = `Apply ${pt} to questions and fix what breaks.`;
        activities = allocate(minutes, [[`Practice questions on ${pt}`, 50], [`Mark and note every mistake`, 20], [`Redo the mistakes`, 20], ['Flashcard review (due cards)', 10]]);
        break;
      }
      case 'review': {
        const rt = topics[(i - practiceEnd + topics.length * 4) % topics.length];
        title = days === 1 ? `Revise: ${topics.slice(0, 3).join(', ')}` : `Review: ${rt}`;
        focus = days === 1 ? 'One focused pass over the essentials, then test yourself.' : `Spaced review of ${rt} plus your weakest earlier topic.`;
        activities = allocate(minutes, [[`Recall ${days === 1 ? 'key points' : rt} from memory`, 40], ['Flashcards: only the ones you got wrong', 30], ['Explain a topic aloud (teach-back)', 30]]);
        break;
      }
      default: {
        if (last) {
          minutes = Math.max(15, Math.round((baseMinutes * 0.5) / 5) * 5);
          title = 'Final recap and rest';
          focus = 'Light skim of summary sheets, then stop early and sleep well.';
          activities = allocate(minutes, [['Skim summary sheet and key terms', 60], ['Prepare what you need for the day', 40]]);
        } else {
          title = 'Mock test and gap fixing';
          focus = 'Timed, exam-style practice, then fix the gaps it exposes.';
          activities = allocate(minutes, [['Timed mock / past paper section', 50], ['Mark it honestly', 15], ['Fix the top 3 gaps', 35]]);
        }
      }
    }
    plan.push({ day: n, date, title, phase, focus, activities, minutes: activities.reduce((s, a) => s + a.minutes, 0) });
  }

  const totalMinutes = plan.reduce((s, d) => s + d.minutes, 0);
  const tips = [
    'Study your hardest topic when you have the most energy.',
    'Take a 5-minute break every 25-30 minutes; walk, do not scroll.',
    'If you fall behind, drop the "preview" and flashcard items first, never the practice questions.',
  ];
  if (days >= 7) tips.push('Keep one lighter day each week so the plan survives real life.');
  if (factor > 1) tips.push('Intense plans only work with enough sleep; protect 7-8 hours.');
  return { subject, days: plan, tips, totalHours: Math.round((totalMinutes / 60) * 10) / 10 };
}

// ------------------------------------------------------------ AI: planner

export function buildPlanPrompt(input: PlanInput): string {
  const days = Math.min(MAX_PLAN_DAYS, Math.max(1, Math.round(input.days) || 1));
  return `Create a ${days}-day study plan for ${input.subject || 'a subject'}.
Topics: ${input.topics.length ? input.topics.join(', ') : 'choose sensible ones'}. Available time: ${input.hoursPerDay} hour(s) per day, ${input.intensity ?? 'moderate'} intensity.
Mix learning, practice, review and a mock test near the end. Each day must have a short title, a focus sentence and 2-4 activities with minutes.
Return JSON exactly like:
{"days":[{"day":1,"title":"...","phase":"learn|practice|review|mock","focus":"...","activities":[{"label":"...","minutes":30}]}],"tips":["..."]}
Return exactly ${days} days.`;
}

const PHASES: PlanPhase[] = ['learn', 'practice', 'review', 'mock'];

/** Validate a model reply as a StudyPlan. Needs >= 60% of the requested days; missing days are filled from the heuristic. */
export function parseStudyPlanAI(raw: unknown, input: PlanInput): StudyPlan | null {
  const rec = unwrap(raw, 'plan', 'studyPlan', 'study_plan', 'result');
  const list = Array.isArray(raw) ? raw : rec?.days ?? rec?.schedule ?? rec?.plan;
  if (!Array.isArray(list)) return null;
  const base = generateStudyPlanHeuristic(input);
  const byDay = new Map<number, PlanDay>();
  for (const item of list) {
    const r = asRecord(item);
    if (!r) continue;
    const dayNo = Math.round(num(r.day ?? r.dayNumber, 1, MAX_PLAN_DAYS) ?? NaN);
    const title = str(r.title ?? r.name, 120);
    if (!Number.isFinite(dayNo) || dayNo > base.days.length || !title || byDay.has(dayNo)) continue;
    const activities: PlanActivity[] = [];
    const actRaw = r.activities ?? r.tasks ?? r.items;
    for (const a of Array.isArray(actRaw) ? actRaw : []) {
      const ar = asRecord(a);
      const label = str(ar ? ar.label ?? ar.activity ?? ar.task ?? ar.name : a, 200);
      const minutes = Math.round(num(ar?.minutes ?? ar?.duration, 5, 480) ?? 30);
      if (label) activities.push({ label, minutes });
    }
    if (!activities.length) continue;
    const phaseRaw = str(r.phase, 20).toLowerCase() as PlanPhase;
    byDay.set(dayNo, {
      day: dayNo,
      date: base.days[dayNo - 1].date,
      title,
      phase: PHASES.includes(phaseRaw) ? phaseRaw : base.days[dayNo - 1].phase,
      focus: str(r.focus ?? r.goal ?? r.objective, 300) || title,
      activities: activities.slice(0, 6),
      minutes: activities.slice(0, 6).reduce((s, a) => s + a.minutes, 0),
    });
  }
  if (byDay.size < Math.ceil(base.days.length * 0.6)) return null;
  const days = base.days.map(d => byDay.get(d.day) ?? d);
  const tips = strList(rec?.tips, 6, 300);
  return {
    subject: base.subject,
    days,
    tips: tips.length ? tips : base.tips,
    totalHours: Math.round((days.reduce((s, d) => s + d.minutes, 0) / 60) * 10) / 10,
  };
}

export function studyPlanToMarkdown(p: StudyPlan): string {
  const lines: string[] = [`# Study plan: ${mdEscapeInline(p.subject)}`, '', `${p.days.length} day${p.days.length === 1 ? '' : 's'}, about ${p.totalHours} hours in total.`, ''];
  for (const d of p.days) {
    lines.push(`## Day ${d.day}${d.date ? ` (${d.date})` : ''}: ${mdEscapeInline(d.title)}`, '', `*Focus:* ${mdEscapeInline(d.focus)}`, '');
    for (const a of d.activities) lines.push(`- [ ] ${mdEscapeInline(a.label)} (${a.minutes} min)`);
    lines.push('');
  }
  if (p.tips.length) {
    lines.push('## Tips', '');
    for (const t of p.tips) lines.push(`- ${mdEscapeInline(t)}`);
    lines.push('');
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
