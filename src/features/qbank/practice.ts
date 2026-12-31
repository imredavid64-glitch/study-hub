/**
 * Practice session UI: setup -> questions (multiple choice, fill-blank, written self-grade) -> results.
 * All grading comes from grading.ts; session building and progress maths from banks.ts.
 */
import { esc, formatDuration } from '../../core/util.js';
import { progress } from '../../core/progress.js';
import { library, newItem } from '../../core/library.js';
import { icons, sfx, confetti, progressBar, emptyState, confirmDialog, toastSuccess, toastError } from '../../ui/kit.js';
import {
  buildSession,
  questionKey,
  type Question,
  type SessionOutcome,
  type SessionQuestion,
} from './banks.js';
import {
  gradeAnswer,
  selfGradeScore,
  selfGradeVerdict,
  summarize,
  verdictScore,
  type AnswerRecord,
  type SelfGrade,
  type Verdict,
} from './grading.js';

export interface PracticeSource {
  title: string;
  icon?: string;
  questions: Question[];
  /** When false (e.g. online trivia) results are not written to per-bank progress. */
  record: boolean;
  /** Bank the results are saved against (used when `record` is true). */
  bankId?: string;
}

export interface PracticeHooks {
  onFinished?: (outcomes: SessionOutcome[], total: number, percent: number) => void | Promise<void>;
  onExit: () => void;
}

interface Rec extends AnswerRecord {
  given: string;
}

const SECONDS_PER_QUESTION = 45;

const TYPE_LABEL: Record<Question['type'], string> = {
  choice: 'Multiple choice',
  fill: 'Fill in the blank',
  written: 'Written - self-grade',
};

export function runPractice(host: HTMLElement, src: PracticeSource, hooks: PracticeHooks): void {
  let session: SessionQuestion[] = [];
  let idx = 0;
  let recs = new Map<number, Rec>();
  let marked = new Set<number>();
  let revealed = new Set<number>();
  let timed = false;
  let deadline = 0;
  let startedAt = 0;
  let timer: number | undefined;
  let finished = false;

  const stopTimer = (): void => {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
  };

  setup();

  // --------------------------------------------------------------- setup
  function setup(): void {
    stopTimer();
    const n = src.questions.length;
    if (!n) {
      host.innerHTML = emptyState('help-circle', 'No questions to practise', 'This bank has no questions yet.', '<button class="btn-secondary" data-back>Back</button>');
      icons();
      host.querySelector('[data-back]')?.addEventListener('click', hooks.onExit);
      return;
    }
    const counts = [5, 10, 20, 30].filter(c => c < n);
    host.innerHTML = `
      <div class="max-w-xl mx-auto space-y-4">
        <button class="btn-ghost btn-sm" data-back><i data-lucide="arrow-left" class="w-4 h-4"></i> Back</button>
        <div class="card p-5 space-y-4">
          <div class="flex items-center gap-3">
            <div class="text-3xl" aria-hidden="true">${esc(src.icon ?? '📝')}</div>
            <div class="min-w-0">
              <h2 class="font-semibold text-lg text-[var(--color-text)] break-words">${esc(src.title)}</h2>
              <p class="text-sm text-[var(--color-muted)]">${n} question${n === 1 ? '' : 's'} available</p>
            </div>
          </div>
          <label class="block text-sm text-[var(--color-text)]">How many questions
            <select data-count class="mt-1 w-full p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]">
              ${counts.map(c => `<option value="${c}">${c}</option>`).join('')}
              <option value="0" selected>All (${n})</option>
            </select>
          </label>
          <label class="flex items-center gap-2 text-sm text-[var(--color-text)]"><input type="checkbox" data-shuffle checked> Shuffle questions and options</label>
          <label class="flex items-center gap-2 text-sm text-[var(--color-text)]"><input type="checkbox" data-timed> Timed (${SECONDS_PER_QUESTION}s per question)</label>
          <button class="btn-primary w-full" data-start><i data-lucide="play" class="w-4 h-4"></i> Start practice</button>
        </div>
      </div>`;
    icons();
    host.querySelector('[data-back]')!.addEventListener('click', hooks.onExit);
    host.querySelector('[data-start]')!.addEventListener('click', () => {
      const count = Number((host.querySelector('[data-count]') as HTMLSelectElement).value) || 0;
      const shuffleOn = (host.querySelector('[data-shuffle]') as HTMLInputElement).checked;
      timed = (host.querySelector('[data-timed]') as HTMLInputElement).checked;
      begin(count, shuffleOn);
    });
  }

  function begin(count: number, shuffleOn: boolean): void {
    session = buildSession(src.questions, { count, shuffleQuestions: shuffleOn, shuffleOptions: shuffleOn });
    idx = 0;
    recs = new Map();
    marked = new Set();
    revealed = new Set();
    finished = false;
    startedAt = Date.now();
    deadline = startedAt + Math.max(60, session.length * SECONDS_PER_QUESTION) * 1000;
    stopTimer();
    if (timed) {
      timer = window.setInterval(tick, 1000);
    }
    renderQuestion();
  }

  function tick(): void {
    if (!host.isConnected || finished) {
      stopTimer();
      return;
    }
    const left = deadline - Date.now();
    const el = host.querySelector('[data-timer]');
    if (el) el.textContent = formatDuration(Math.max(0, left));
    if (left <= 0) finish();
  }

  // ------------------------------------------------------------ question
  function record(i: number, verdict: Verdict, score: number, given: string): void {
    recs.set(i, { index: i, verdict, score, given });
    if (verdict === 'correct' || verdict === 'close' || score >= 1) sfx.play('correct');
    else if (score === 0) sfx.play('wrong');
  }

  function renderQuestion(): void {
    const n = session.length;
    const sq = session[idx];
    const q = sq.question;
    const rec = recs.get(idx);
    const done = !!rec;
    const isMarked = marked.has(idx);

    host.innerHTML = `
      <div class="max-w-2xl mx-auto space-y-4">
        <div class="flex items-center justify-between gap-2 text-sm text-[var(--color-muted)]">
          <span>Question ${idx + 1} of ${n}</span>
          <span class="flex items-center gap-3">
            ${timed ? `<span class="font-mono" data-timer>${formatDuration(Math.max(0, deadline - Date.now()))}</span>` : ''}
            <button class="btn-ghost btn-sm ${isMarked ? 'text-[var(--color-accent)]' : ''}" data-mark aria-pressed="${isMarked}"><i data-lucide="flag" class="w-4 h-4"></i> ${isMarked ? 'Marked' : 'Mark'}</button>
          </span>
        </div>
        ${progressBar((recs.size / n) * 100, 'Answered')}
        <div class="card p-5 space-y-4">
          <span class="badge badge-sm">${TYPE_LABEL[q.type]}</span>
          <h2 class="text-lg font-medium text-[var(--color-text)] break-words whitespace-pre-wrap">${esc(q.q)}</h2>
          <div data-body class="space-y-2"></div>
          <div data-feedback></div>
        </div>
        <div class="flex items-center justify-between gap-2">
          <button class="btn-secondary" data-prev ${idx === 0 ? 'disabled' : ''}><i data-lucide="arrow-left" class="w-4 h-4"></i> Prev</button>
          <button class="btn-ghost btn-sm" data-finish>Finish now</button>
          <button class="btn-primary" data-next>${idx === n - 1 ? 'Finish' : done ? 'Next' : 'Skip'} <i data-lucide="arrow-right" class="w-4 h-4"></i></button>
        </div>
      </div>`;

    const body = host.querySelector<HTMLElement>('[data-body]')!;
    if (q.type === 'choice') renderChoice(body, sq, rec);
    else if (q.type === 'fill') renderFill(body, sq, rec);
    else renderWritten(body, sq, rec);
    renderFeedback(rec, q);
    icons();

    host.querySelector('[data-mark]')!.addEventListener('click', () => {
      if (marked.has(idx)) marked.delete(idx);
      else marked.add(idx);
      renderQuestion();
    });
    host.querySelector('[data-prev]')!.addEventListener('click', () => {
      if (idx > 0) { idx--; renderQuestion(); }
    });
    host.querySelector('[data-next]')!.addEventListener('click', () => {
      if (idx >= n - 1) void confirmFinish();
      else { idx++; renderQuestion(); }
    });
    host.querySelector('[data-finish]')!.addEventListener('click', () => void confirmFinish());
  }

  async function confirmFinish(): Promise<void> {
    const unanswered = session.length - recs.size;
    if (unanswered > 0 && !(await confirmDialog(`${unanswered} question${unanswered === 1 ? ' is' : 's are'} unanswered and will count as wrong. Finish now?`, 'Finish'))) return;
    finish();
  }

  function renderChoice(body: HTMLElement, sq: SessionQuestion, rec: Rec | undefined): void {
    const q = sq.question;
    (sq.options ?? []).forEach((opt, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.opt = String(i);
      let cls = 'border-[var(--color-border)] hover:border-[var(--color-accent)] bg-[var(--color-panel)]';
      if (rec) {
        if (opt === q.a) cls = 'border-emerald-500 bg-emerald-500/10';
        else if (opt === rec.given) cls = 'border-red-500 bg-red-500/10';
        else cls = 'border-[var(--color-border)] bg-[var(--color-panel)] opacity-70';
      }
      b.className = `w-full text-left p-3 rounded-xl border text-sm text-[var(--color-text)] break-words ${cls}`;
      b.innerHTML = `<span class="font-medium mr-2 text-[var(--color-muted)]">${String.fromCharCode(65 + i)}.</span>${esc(opt)}`;
      if (rec) b.disabled = true;
      else b.addEventListener('click', () => {
        const verdict = gradeAnswer(q, opt);
        record(idx, verdict, verdictScore(verdict), opt);
        renderQuestion();
      });
      body.appendChild(b);
    });
  }

  function renderFill(body: HTMLElement, sq: SessionQuestion, rec: Rec | undefined): void {
    const q = sq.question;
    body.innerHTML = `
      <input type="text" data-input autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Your answer"
        class="w-full p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]"
        placeholder="Type your answer" value="${esc(rec?.given ?? '')}" ${rec ? 'disabled' : ''}>
      ${rec ? '' : '<button class="btn-primary" data-check>Check</button>'}`;
    if (rec) return;
    const input = body.querySelector<HTMLInputElement>('[data-input]')!;
    const check = (): void => {
      if (!input.value.trim()) return;
      const verdict = gradeAnswer(q, input.value);
      record(idx, verdict, verdictScore(verdict), input.value);
      renderQuestion();
    };
    body.querySelector('[data-check]')!.addEventListener('click', check);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') check();
    });
    input.focus();
  }

  function renderWritten(body: HTMLElement, sq: SessionQuestion, rec: Rec | undefined): void {
    const q = sq.question;
    const shown = revealed.has(idx) || !!rec;
    const draft = rec?.given ?? '';
    body.innerHTML = `
      <textarea data-input rows="4" aria-label="Your answer"
        class="w-full p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]"
        placeholder="Write your answer, then reveal the model answer and grade yourself" ${rec ? 'disabled' : ''}>${esc(draft)}</textarea>
      ${shown ? `<div class="p-3 rounded-xl bg-[var(--color-accent-soft)] text-sm text-[var(--color-text)]"><span class="font-medium">Model answer:</span> ${esc(q.a)}</div>` : ''}
      ${!shown ? '<button class="btn-primary" data-reveal>Show answer</button>' : ''}
      ${shown && !rec ? `<div class="flex flex-wrap gap-2" role="group" aria-label="Grade yourself">
          <button class="btn-primary" data-grade="got-it">Got it</button>
          <button class="btn-secondary" data-grade="partly">Partly</button>
          <button class="btn-danger" data-grade="missed">Missed</button></div>` : ''}`;
    const input = body.querySelector<HTMLTextAreaElement>('[data-input]')!;
    body.querySelector('[data-reveal]')?.addEventListener('click', () => {
      const text = input.value;
      revealed.add(idx);
      renderQuestion();
      const again = host.querySelector<HTMLTextAreaElement>('[data-input]');
      if (again) again.value = text;
    });
    body.querySelectorAll<HTMLElement>('[data-grade]').forEach(b =>
      b.addEventListener('click', () => {
        const g = b.dataset.grade as SelfGrade;
        record(idx, selfGradeVerdict(g), selfGradeScore(g), input.value);
        renderQuestion();
      }),
    );
  }

  function renderFeedback(rec: Rec | undefined, q: Question): void {
    const fb = host.querySelector<HTMLElement>('[data-feedback]')!;
    if (!rec) return;
    let head: string;
    if (q.type === 'written') {
      head = rec.score >= 1 ? 'Marked as correct' : rec.score > 0 ? 'Partly right (half credit)' : 'Marked as missed';
    } else if (rec.verdict === 'close') head = `Almost - correct spelling: ${q.a}`;
    else if (rec.verdict === 'correct') head = 'Correct!';
    else head = q.type === 'choice' ? 'Not quite.' : `Not quite - answer: ${q.a}`;
    const good = rec.score >= 1;
    fb.innerHTML = `<div class="p-3 rounded-xl text-sm ${good ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : rec.score > 0 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-red-500/10 text-red-700 dark:text-red-300'}" role="status">
      <p class="font-medium">${esc(head)}</p>${q.explain ? `<p class="mt-1 text-[var(--color-text)]">${esc(q.explain)}</p>` : ''}</div>`;
  }

  // ------------------------------------------------------------- results
  function finish(): void {
    if (finished) return;
    finished = true;
    stopTimer();
    const records = Array.from(recs.values());
    const summary = summarize(session.length, records);
    for (const r of records) progress.answered(r.score >= 1, 1);
    progress.award(Math.round(summary.score * 3), 'qbank');
    const mins = Math.round((Date.now() - startedAt) / 60000);
    if (mins >= 1) progress.minutes(mins);
    if (summary.percent >= 80) { sfx.play('win'); confetti(); }
    // Unanswered questions are recorded as wrong for per-question stats so weak spots surface.
    const full: SessionOutcome[] = session.map((s, i) => ({ key: questionKey(s.question), correct: (recs.get(i)?.score ?? 0) >= 1 }));
    if (src.record) void Promise.resolve(hooks.onFinished?.(dedupeOutcomes(full), session.length, summary.percent));
    renderResults(summary.percent, summary.correct, summary.score);
  }

  function dedupeOutcomes(list: SessionOutcome[]): SessionOutcome[] {
    const seen = new Set<string>();
    return list.filter(o => (seen.has(o.key) ? false : (seen.add(o.key), true)));
  }

  function renderResults(percent: number, correct: number, score: number): void {
    const n = session.length;
    const missedIdx = session.map((_, i) => i).filter(i => (recs.get(i)?.score ?? 0) < 1);
    const elapsed = formatDuration(Date.now() - startedAt);
    host.innerHTML = `
      <div class="max-w-2xl mx-auto space-y-4">
        <div class="card p-6 text-center space-y-2">
          <div class="text-4xl font-semibold text-[var(--color-text)]">${percent}%</div>
          <p class="text-sm text-[var(--color-muted)]">${correct} of ${n} correct${score % 1 ? ' (with half credit)' : ''} - ${esc(elapsed)}</p>
          ${progressBar(percent, 'Score')}
          ${src.record ? '' : '<p class="text-xs text-[var(--color-muted)]">Online questions are not saved to bank progress.</p>'}
        </div>
        <div class="flex flex-wrap gap-2 justify-center">
          <button class="btn-primary" data-again>Practise again</button>
          ${missedIdx.length ? `<button class="btn-secondary" data-missed>Retry missed (${missedIdx.length})</button>
          <button class="btn-secondary" data-save>Save missed as study set</button>` : ''}
          <button class="btn-ghost" data-back>Done</button>
        </div>
        <div class="card p-4 space-y-3">
          <h3 class="font-medium text-[var(--color-text)]">Review</h3>
          <ol class="space-y-3 text-sm">
            ${session.map((s, i) => reviewRow(s.question, recs.get(i), i, marked.has(i))).join('')}
          </ol>
        </div>
      </div>`;
    icons();
    host.querySelector('[data-again]')!.addEventListener('click', setup);
    host.querySelector('[data-back]')!.addEventListener('click', hooks.onExit);
    host.querySelector('[data-missed]')?.addEventListener('click', () => {
      const pool = missedIdx.map(i => session[i].question);
      runPractice(host, { ...src, title: `${src.title} - missed`, questions: pool }, hooks);
    });
    host.querySelector('[data-save]')?.addEventListener('click', () => void saveMissed(missedIdx.map(i => session[i].question)));
  }

  function reviewRow(q: Question, rec: Rec | undefined, i: number, flagged: boolean): string {
    const mark = !rec ? '–' : rec.score >= 1 ? '✓' : rec.score > 0 ? '½' : '✗';
    const color = !rec ? 'text-[var(--color-muted)]' : rec.score >= 1 ? 'text-emerald-600' : rec.score > 0 ? 'text-amber-600' : 'text-red-600';
    return `<li class="flex gap-3">
      <span class="font-semibold w-5 shrink-0 text-center ${color}" aria-label="${!rec ? 'skipped' : rec.score >= 1 ? 'correct' : rec.score > 0 ? 'partly correct' : 'wrong'}">${mark}</span>
      <div class="min-w-0">
        <p class="text-[var(--color-text)] break-words">${i + 1}. ${esc(q.q)}${flagged ? ' <span class="badge badge-sm">marked</span>' : ''}</p>
        ${rec && rec.given && rec.score < 1 && q.type !== 'written' ? `<p class="text-[var(--color-muted)] break-words">Your answer: ${esc(rec.given)}</p>` : ''}
        <p class="text-[var(--color-muted)] break-words">Answer: ${esc(q.a)}</p>
      </div></li>`;
  }

  async function saveMissed(list: Question[]): Promise<void> {
    try {
      const items = list.map(q =>
        newItem({
          prompt: q.q,
          answer: q.a,
          ...(q.o ? { distractors: q.o.filter(o => o !== q.a) } : {}),
          ...(q.explain ? { explanation: q.explain } : {}),
        }),
      );
      await library.create({ title: `${src.title} - missed`, description: 'Saved from Question Banks', items, source: 'import' });
      toastSuccess(`Saved ${items.length} question${items.length === 1 ? '' : 's'} to a new study set`);
    } catch {
      toastError('Could not save the study set');
    }
  }
}
