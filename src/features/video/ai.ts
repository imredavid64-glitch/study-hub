/** AI-powered question suggestions from transcript. Optional; catches AIUnavailableError. */
import { ai, AIUnavailableError } from '../../core/ai.js';
import type { Cue } from './types.js';

export interface SuggestedQuestion {
  at: number;
  kind: 'mcq' | 'short' | 'tf' | 'note';
  prompt: string;
  options?: string[];
  correct?: number[];
  truth?: boolean;
  answers?: string[];
  explanation?: string;
  points: number;
}

export interface SuggestResult {
  questions: SuggestedQuestion[];
  raw: string;
}

/**
 * Ask the AI to suggest questions from a transcript. Returns an array of
 * suggested questions with timestamps. The caller should present these for
 * review/editing before adding them to the lesson.
 */
export async function suggestQuestionsFromTranscript(
  cues: Cue[],
  opts: { count?: number } = {}
): Promise<SuggestResult> {
  const count = opts.count ?? 5;

  // Build a compact transcript text
  const transcript = cues
    .slice(-200) // limit context size
    .map(c => `${c.t}s: ${c.text}`)
    .join('\n');

  const prompt = `You are an expert instructional designer creating interactive video questions.
Transcript (timestamps in seconds):
${transcript}

Suggest ${count} varied, pedagogically sound questions at different timestamps.
Types: multiple-choice (2-5 options, 1+ correct), short-answer (list accepted answers), true/false, note-card (explanation only, no grading).
Return ONLY valid JSON:
{
  "questions": [
    {
      "at": 45.2,
      "kind": "mcq",
      "prompt": "What is the main idea?",
      "options": ["A", "B", "C"],
      "correct": [0],
      "explanation": "The passage states...",
      "points": 5
    },
    { "at": 120, "kind": "tf", "prompt": "The author argues X.", "truth": false, "explanation": "Actually...", "points": 3 },
    { "at": 200, "kind": "short", "prompt": "Name the three steps.", "answers": ["step one; step two; step three"], "explanation": "They are...", "points": 4 },
    { "at": 300, "kind": "note", "prompt": "Key insight: ...", "explanation": "This matters because...", "points": 0 }
  ]
}
Rules:
- at: seconds from start, spread across the transcript
- kind: "mcq" | "short" | "tf" | "note"
- mcq: 2-5 options, correct = indices array (may have multiple)
- tf: truth = boolean
- short: answers = array of accepted strings (semicolon-separated alternatives ok)
- note: no grading, points = 0
- explanation: always include
- points: 0 for note, 2-10 for graded
- Output ONLY the JSON object. No markdown, no prose.`;

  try {
    const result = await ai.json<SuggestResult>(prompt, { temperature: 0.5, maxTokens: 2500 });
    // Validate shape
    const valid = (result?.questions ?? []).filter(q =>
      typeof q.at === 'number' &&
      ['mcq', 'short', 'tf', 'note'].includes(q.kind) &&
      typeof q.prompt === 'string' &&
      q.prompt.trim() &&
      typeof q.points === 'number'
    );
    return { questions: valid, raw: JSON.stringify(result) };
  } catch (e) {
    if (e instanceof AIUnavailableError) throw e;
    throw new AIUnavailableError('Failed to generate suggestions');
  }
}

/** Quick local fallback when AI is offline: make a few generic questions at even intervals. */
export function suggestQuestionsLocal(cues: Cue[], count = 5): SuggestedQuestion[] {
  if (!cues.length) return [];
  const duration = cues[cues.length - 1].t;
  const qs: SuggestedQuestion[] = [];
  for (let i = 1; i <= count; i++) {
    const at = (duration * i) / (count + 1);
    const cue = cues.find(c => c.t >= at) ?? cues[cues.length - 1];
    const types: SuggestedQuestion['kind'][] = ['mcq', 'short', 'tf', 'note'];
    const kind = types[(i - 1) % types.length];
    let q: SuggestedQuestion = { at: Math.round(at * 10) / 10, kind, prompt: '', points: kind === 'note' ? 0 : 5 };
    if (kind === 'mcq') {
      q.prompt = `What was discussed around ${cue.text.slice(0, 60)}...?`;
      q.options = ['Option A', 'Option B', 'Option C'];
      q.correct = [0];
      q.explanation = 'Based on the transcript.';
    } else if (kind === 'tf') {
      q.prompt = `True or false: The topic at ${Math.round(at)}s is important.`;
      q.truth = true;
      q.explanation = 'This is a key concept.';
    } else if (kind === 'short') {
      q.prompt = `Summarize the point made near ${Math.round(at)}s.`;
      q.answers = ['(review expected answer)'];
      q.explanation = 'Open-ended summary.';
    } else {
      q.prompt = `Note: ${cue.text.slice(0, 80)}`;
      q.explanation = 'Key moment for review.';
    }
    qs.push(q);
  }
  return qs;
}