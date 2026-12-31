/**
 * AI PDF Coach logic: summary, practice questions and question answering over
 * extracted PDF text. The heuristics are extractive (they quote the document),
 * and prompts only ever carry the passages relevant to the request so they
 * stay small. Pure; PDF parsing itself is reused from the notebooks feature.
 */
import { asRecord, str, unwrap } from './generate.js';
import { clip, extractKeyTerms, pickSummary, relevantPassages, splitSentences, topKeywords, wordCount, type KeyTerm } from './text.js';
import type { PracticeQuestion } from './guide.js';

export const MAX_PDF_PROMPT_CHARS = 12_000;

export interface PdfSummary {
  summary: string[];
  keyTerms: KeyTerm[];
  topics: string[];
}

export function summarizePdfHeuristic(text: string, depth: 'short' | 'long' = 'short'): PdfSummary {
  return {
    summary: pickSummary(text, depth === 'short' ? 5 : 10).map(s => clip(s, 300)),
    keyTerms: extractKeyTerms(text, depth === 'short' ? 6 : 12),
    topics: topKeywords(text, 6, 2),
  };
}

export function pdfQuestionsHeuristic(text: string, count = 5): PracticeQuestion[] {
  const out: PracticeQuestion[] = [];
  const seen = new Set<string>();
  const add = (question: string, answer: string): void => {
    if (out.length < count && !seen.has(question.toLowerCase())) {
      seen.add(question.toLowerCase());
      out.push({ question, answer });
    }
  };
  for (const t of extractKeyTerms(text, count)) add(`What is ${t.term}?`, t.definition);
  for (const s of pickSummary(text, count)) {
    const key = topKeywords(s, 1)[0];
    add(key ? `What does the document say about ${key}?` : 'What is the main point of this passage?', s);
  }
  return out;
}

/** Extractive answer: the most relevant passages, quoted; says so plainly when nothing matches. */
export function answerFromPdfHeuristic(text: string, question: string): { answer: string; found: boolean } {
  const passages = relevantPassages(text, question, 900, 3);
  if (!passages.length) return { answer: 'I could not find anything about that in this document. Try different keywords from the text.', found: false };
  return { answer: `Most relevant passages from the document:\n\n${passages.map(p => `- ${p}`).join('\n')}`, found: true };
}

/** Context for the AI: the relevant passages when a query is given, else samples spread over the document. */
export function pdfContext(text: string, query?: string, maxChars = MAX_PDF_PROMPT_CHARS): string {
  if (query) {
    const passages = relevantPassages(text, query, maxChars, 12);
    if (passages.length) return passages.join('\n');
  }
  if (text.length <= maxChars) return text;
  // Spread samples over the whole document so a long PDF is not judged on page 1 alone.
  const chunk = Math.floor(maxChars / 3);
  const mid = Math.floor(text.length / 2);
  return [text.slice(0, chunk), text.slice(mid - chunk / 2, mid + chunk / 2), text.slice(-chunk)].join('\n[...]\n');
}

export function buildPdfSummaryPrompt(text: string, title: string): string {
  return `Summarise this document ("${title}") for a student. Use only the text below.
Return JSON exactly like: {"summary":["5-7 short bullet sentences"],"keyTerms":[{"term":"...","definition":"..."}],"topics":["..."]}

TEXT:
"""
${pdfContext(text)}
"""`;
}

export function buildPdfQuestionsPrompt(text: string, title: string, count: number): string {
  return `Write ${count} practice questions with answers about this document ("${title}"). Use only the text below.
Return JSON exactly like: {"questions":[{"question":"...","answer":"..."}]}

TEXT:
"""
${pdfContext(text)}
"""`;
}

export const PDF_ASK_SYSTEM =
  'You answer questions about a document the student provides. Use ONLY the supplied excerpts. If the answer is not in them, say you could not find it. Keep answers short and quote key phrases.';

export function buildPdfAskPrompt(text: string, question: string): string {
  return `EXCERPTS:\n"""\n${pdfContext(text, question, 8000)}\n"""\n\nQUESTION: ${question}`;
}

function parseTermsLocal(v: unknown): KeyTerm[] {
  const out: KeyTerm[] = [];
  for (const item of Array.isArray(v) ? v : []) {
    const r = asRecord(item);
    const term = str(r?.term, 80);
    const definition = str(r?.definition, 400);
    if (term && definition) out.push({ term, definition });
  }
  return out.slice(0, 14);
}

export function parsePdfSummaryAI(raw: unknown): PdfSummary | null {
  const rec = unwrap(raw, 'result');
  if (!rec) return null;
  const sumRaw = rec.summary ?? rec.bullets;
  const summary = (Array.isArray(sumRaw) ? sumRaw : typeof sumRaw === 'string' ? sumRaw.split(/\n+/) : [])
    .map(s => str(s, 400).replace(/^[-*•\d.)\s]+/, ''))
    .filter(Boolean)
    .slice(0, 10);
  if (!summary.length) return null;
  const topics = (Array.isArray(rec.topics) ? rec.topics : []).map(t => str(t, 60)).filter(Boolean).slice(0, 8);
  return { summary, keyTerms: parseTermsLocal(rec.keyTerms ?? rec.terms), topics };
}

export function parsePdfQuestionsAI(raw: unknown, max = 10): PracticeQuestion[] | null {
  const rec = Array.isArray(raw) ? { questions: raw } : unwrap(raw, 'result');
  const list = rec?.questions ?? rec?.practiceQuestions;
  const out: PracticeQuestion[] = [];
  for (const item of Array.isArray(list) ? list : []) {
    const r = asRecord(item);
    const question = str(r?.question ?? r?.q, 300);
    const answer = str(r?.answer ?? r?.a, 500);
    if (question && answer) out.push({ question, answer });
    if (out.length >= max) break;
  }
  return out.length ? out : null;
}

/** Sanity check used by the UI before offering the coach. */
export function isUsablePdfText(text: string): boolean {
  return wordCount(text) >= 30 && splitSentences(text).length >= 3;
}
