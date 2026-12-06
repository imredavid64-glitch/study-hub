/**
 * Guided Inquiry Sheet: prior knowledge, activities with checks, vocabulary, assessment.
 * Pure DOM, accessible, keyboard friendly. Progress persisted to db.
 */

import { esc } from '../../core/util.js';
import { icons, toastSuccess, toastError, confirmDialog } from '../../ui/kit.js';
import { db } from '../../core/db.js';
import { progress } from '../../core/progress.js';
import { library, newItem } from '../../core/library.js';
import type { LabSim, LabQuestion, LabActivity } from '../../data/lab-types.js';

const STORAGE_PREFIX = 'lab:inquiry:';
const NOTEBOOK_PREFIX = 'lab:notebook:';

export interface InquiryState {
  simId: string;
  currentActivity: number;
  currentCheck: number;
  checkAnswers: Record<string, string | number>;
  assessmentAnswers: Record<string, string | number>;
  assessmentSubmitted: boolean;
  assessmentScore: number;
  predictions: Record<string, string>;
  notes: string;
  completedActivities: string[];
  vocabSaved: boolean;
  timeStarted: number;
  lastActive: number;
}

function getStorageKey(simId: string): string {
  return STORAGE_PREFIX + simId;
}

function getNotebookKey(simId: string): string {
  return NOTEBOOK_PREFIX + simId;
}

async function loadState(simId: string): Promise<InquiryState> {
  const stored = await db.get<InquiryState>('misc', getStorageKey(simId));
  if (stored) return stored;
  return {
    simId,
    currentActivity: 0,
    currentCheck: 0,
    checkAnswers: {},
    assessmentAnswers: {},
    assessmentSubmitted: false,
    assessmentScore: 0,
    predictions: {},
    notes: '',
    completedActivities: [],
    vocabSaved: false,
    timeStarted: Date.now(),
    lastActive: Date.now(),
  };
}

async function saveState(state: InquiryState): Promise<void> {
  state.lastActive = Date.now();
  await db.put('misc', getStorageKey(state.simId), state);
}

async function loadNotebook(simId: string): Promise<string> {
  const stored = await db.get<string>('misc', getNotebookKey(simId));
  return stored ?? '';
}

async function saveNotebook(simId: string, text: string): Promise<void> {
  await db.put('misc', getNotebookKey(simId), text);
}

function gradeQuestion(q: LabQuestion, answer: string | number): 'correct' | 'wrong' {
  if (q.kind === 'mc') {
    return Number(answer) === q.answer ? 'correct' : 'wrong';
  }
  const expected = q.fromTrials ? NaN : (q.expected ?? NaN);
  if (isNaN(expected)) return 'wrong'; // needs trials data
  const given = Number(answer);
  if (isNaN(given)) return 'wrong';
  const relTol = q.tolerance;
  const absTol = q.absTolerance ?? relTol * Math.abs(expected);
  return Math.abs(given - expected) <= Math.max(relTol * Math.abs(expected), absTol) ? 'correct' : 'wrong';
}

export function createInquirySheet(
  sim: LabSim,
  _getTrialData: () => Record<string, number | string | boolean>[],
  onCompleteActivity: (activityId: string) => void
): HTMLElement {
  const root = document.createElement('section');
  root.className = 'space-y-6';
  root.innerHTML = `
    <div class="card p-5 space-y-5" data-sheet>
      <!-- Prior Knowledge -->
      <section data-predict class="space-y-3">
        <h3 class="font-semibold text-[var(--color-text)] flex items-center gap-2"><i data-lucide="lightbulb" class="w-5 h-5 text-[var(--color-accent)]"></i>Prior Knowledge — Predict First</h3>
        <p class="text-sm text-[var(--color-muted)]">Answer before running the sim. You can edit later.</p>
        <div data-predict-list class="space-y-3"></div>
      </section>

      <!-- Activities -->
      <section data-activities class="space-y-5">
        <h3 class="font-semibold text-[var(--color-text)] flex items-center gap-2"><i data-lucide="list-ordered" class="w-5 h-5 text-[var(--color-accent)]"></i>Guided Activities</h3>
        <div data-activity-list class="space-y-4"></div>
      </section>

      <!-- Vocabulary -->
      <section data-vocab class="space-y-3">
        <h3 class="font-semibold text-[var(--color-text)] flex items-center gap-2"><i data-lucide="book-open" class="w-5 h-5 text-[var(--color-accent)]"></i>Vocabulary</h3>
        <div data-vocab-list class="space-y-2"></div>
        <div class="flex gap-2 mt-3">
          <button type="button" data-save-vocab class="btn-primary btn-sm"><i data-lucide="save" class="w-4 h-4 mr-1"></i>Save as Study Set</button>
          <button type="button" data-export-vocab class="btn-secondary btn-sm"><i data-lucide="download" class="w-4 h-4 mr-1"></i>Export CSV</button>
        </div>
      </section>

      <!-- Assessment -->
      <section data-assessment class="space-y-3">
        <h3 class="font-semibold text-[var(--color-text)] flex items-center gap-2"><i data-lucide="clipboard-check" class="w-5 h-5 text-[var(--color-accent)]"></i>Final Assessment</h3>
        <p class="text-sm text-[var(--color-muted)]">Answer all 5 questions. Score shown on submit.</p>
        <div data-assessment-list class="space-y-3"></div>
        <div class="flex gap-2 mt-3">
          <button type="button" data-submit-assessment class="btn-primary"><i data-lucide="send" class="w-4 h-4 mr-1"></i>Submit Assessment</button>
          <button type="button" data-reset-assessment class="btn-ghost btn-sm text-[var(--color-muted)]"><i data-lucide="rotate-ccw" class="w-4 h-4 mr-1"></i>Reset</button>
        </div>
        <div data-assessment-result class="hidden p-3 rounded-lg"></div>
      </section>

      <!-- Lab Notebook -->
      <section data-notebook class="space-y-3">
        <h3 class="font-semibold text-[var(--color-text)] flex items-center gap-2"><i data-lucide="notebook" class="w-5 h-5 text-[var(--color-accent)]"></i>Lab Notebook</h3>
        <p class="text-sm text-[var(--color-muted)]">Free-form observations. Auto-saved.</p>
        <textarea data-notes class="w-full min-h-[120px] p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm resize-y font-mono" placeholder="Record your observations, thoughts, and conclusions here..."></textarea>
        <div class="flex gap-2">
          <button type="button" data-export-report class="btn-secondary"><i data-lucide="file-text" class="w-4 h-4 mr-1"></i>Export Lab Report (Markdown)</button>
          <button type="button" data-print-report class="btn-secondary"><i data-lucide="printer" class="w-4 h-4 mr-1"></i>Print Report</button>
        </div>
      </section>
    </div>
  `;

  const predictList = root.querySelector('[data-predict-list]')!;
  const activityList = root.querySelector('[data-activity-list]')!;
  const vocabList = root.querySelector('[data-vocab-list]')!;
  const assessmentList = root.querySelector('[data-assessment-list]')!;
  const assessmentResult = root.querySelector('[data-assessment-result]')!;
  const notesEl = root.querySelector<HTMLTextAreaElement>('[data-notes]')!;
  const saveVocabBtn = root.querySelector<HTMLButtonElement>('[data-save-vocab]')!;
  const exportVocabBtn = root.querySelector<HTMLButtonElement>('[data-export-vocab]')!;
  const submitAssessmentBtn = root.querySelector<HTMLButtonElement>('[data-submit-assessment]')!;
  const resetAssessmentBtn = root.querySelector<HTMLButtonElement>('[data-reset-assessment]')!;
  const exportReportBtn = root.querySelector<HTMLButtonElement>('[data-export-report]')!;
  const printReportBtn = root.querySelector<HTMLButtonElement>('[data-print-report]')!;

  // Load state
  let state: InquiryState;
  let mounted = true;

  async function init() {
    state = await loadState(sim.id);
    const notes = await loadNotebook(sim.id);
    notesEl.value = notes;
    renderAll();
  }

  function renderAll() {
    renderPredictions();
    renderActivities();
    renderVocab();
    renderAssessment();
    renderNotebook();
    icons();
  }

  function renderPredictions() {
    predictList.innerHTML = sim.predict.map(p => `
      <div class="p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]">
        <p class="text-sm text-[var(--color-text)] mb-2">${esc(p.prompt)}</p>
        <textarea data-predict="${esc(p.id)}" class="w-full min-h-[60px] p-2 rounded border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] text-sm resize-y" placeholder="Your prediction...">${esc(state.predictions[p.id] ?? '')}</textarea>
        <details class="mt-2"><summary class="text-xs text-[var(--color-muted)] cursor-pointer">Show expert answer</summary><p class="text-xs text-[var(--color-muted)] mt-1">${esc(p.expert)}</p></details>
      </div>
    `).join('');
    predictList.querySelectorAll<HTMLTextAreaElement>('[data-predict]').forEach(el => {
      el.addEventListener('input', () => {
        state.predictions[el.dataset.predict!] = el.value;
        saveState(state);
      });
    });
  }

  function renderActivities() {
    activityList.innerHTML = sim.activities.map((act) => {
      const completed = state.completedActivities.includes(act.id);
      return `
        <div class="card p-4 space-y-3 ${completed ? 'ring-2 ring-[var(--color-success)]' : ''}" data-activity="${esc(act.id)}">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h4 class="font-semibold text-[var(--color-text)]">${esc(act.title)}</h4>
              <p class="text-sm text-[var(--color-muted)]">${esc(act.goal)}</p>
            </div>
            ${act.setup ? `<button type="button" data-setup class="btn-secondary btn-sm"><i data-lucide="play" class="w-3 h-3 mr-1"></i>Set Up</button>` : ''}
          </div>
          <ol class="space-y-1 pl-5 list-decimal text-sm text-[var(--color-text)]">
            ${act.steps.map(s => `<li>${esc(s)}</li>`).join('')}
          </ol>
          <div data-checks class="space-y-3 mt-3 pt-3 border-t border-[var(--color-border)]"></div>
          ${completed ? '<p class="text-sm text-[var(--color-success)] flex items-center gap-1"><i data-lucide="check-circle" class="w-4 h-4"></i>Activity completed</p>' : ''}
        </div>
      `;
    }).join('');

    // Setup buttons
    activityList.querySelectorAll<HTMLButtonElement>('[data-setup]').forEach(btn => {
      btn.addEventListener('click', () => {
        const actEl = btn.closest('[data-activity]') as HTMLElement;
        const actId = actEl.dataset.activity!;
        const act = sim.activities.find(a => a.id === actId);
        if (act?.setup) {
          // Dispatch custom event for sim to handle
          window.dispatchEvent(new CustomEvent('lab:setup', { detail: act.setup }));
          toastSuccess('Activity parameters applied to simulation.');
        }
      });
    });

    // Render checks for each activity
    for (const act of sim.activities) {
      const checksEl = activityList.querySelector(`[data-activity="${esc(act.id)}"] [data-checks]`) as HTMLElement;
      renderChecks(act, checksEl);
    }
  }

  function renderChecks(act: LabActivity, container: HTMLElement) {
    container.innerHTML = act.checks.map((q) => {
      const answerKey = `${act.id}:${q.id}`;
      const saved = state.checkAnswers[answerKey];
      const isCorrect = saved !== undefined ? gradeQuestion(q, saved) === 'correct' : null;

      if (q.kind === 'mc') {
        return `
          <div class="p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] ${isCorrect === true ? 'border-[var(--color-success)]' : isCorrect === false ? 'border-[var(--color-danger)]' : ''}" data-check="${esc(answerKey)}">
            <p class="font-medium text-sm text-[var(--color-text)] mb-2">${esc(q.prompt)}</p>
            <div class="space-y-1" role="radiogroup" aria-label="${esc(q.prompt)}">
              ${q.options.map((opt, oIdx) => `
                <label class="flex items-center gap-2 cursor-pointer p-2 rounded border border-[var(--color-border)] hover:bg-[var(--color-accent-soft)] ${oIdx === Number(saved) ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)]' : ''} ${isCorrect !== null && oIdx === q.answer ? 'border-[var(--color-success)]' : ''} ${isCorrect !== null && oIdx === Number(saved) && oIdx !== q.answer ? 'border-[var(--color-danger)]' : ''}">
                  <input type="radio" name="${esc(answerKey)}" value="${oIdx}" class="w-4 h-4 accent-[var(--color-accent)]" ${oIdx === Number(saved) ? 'checked' : ''} ${isCorrect !== null ? 'disabled' : ''} aria-label="${esc(opt)}">
                  <span class="text-sm text-[var(--color-text)]">${esc(opt)}</span>
                  ${isCorrect !== null && oIdx === q.answer ? '<i data-lucide="check" class="w-4 h-4 text-[var(--color-success)] ml-auto"></i>' : ''}
                  ${isCorrect !== null && oIdx === Number(saved) && oIdx !== q.answer ? '<i data-lucide="x" class="w-4 h-4 text-[var(--color-danger)] ml-auto"></i>' : ''}
                </label>
              `).join('')}
            </div>
            ${isCorrect !== null ? `<p class="text-xs mt-2 ${isCorrect === true ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}">${isCorrect === true ? '✓ Correct' : '✗ Incorrect'} — ${esc(q.explain)}</p>` : ''}
          </div>
        `;
      } else {
        return `
          <div class="p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] ${isCorrect === true ? 'border-[var(--color-success)]' : isCorrect === false ? 'border-[var(--color-danger)]' : ''}" data-check="${esc(answerKey)}">
            <p class="font-medium text-sm text-[var(--color-text)] mb-2">${esc(q.prompt)}</p>
            <div class="flex items-center gap-2">
              <input type="number" step="any" data-num-answer class="w-32 px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] text-sm" value="${saved ?? ''}" placeholder="Enter value" ${isCorrect !== null ? 'disabled' : ''} aria-label="${esc(q.prompt)}">
              <span class="text-sm text-[var(--color-muted)]">${esc(q.unit ?? '')}</span>
              ${isCorrect !== null ? `<i data-lucide="${isCorrect === true ? 'check-circle' : 'x-circle'}" class="w-5 h-5 ${isCorrect === true ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}"></i>` : ''}
            </div>
            ${isCorrect !== null ? `<p class="text-xs mt-2 ${isCorrect === true ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}">${isCorrect === true ? '✓ Correct' : '✗ Incorrect'} — ${esc(q.explain)}</p>` : ''}
          </div>
        `;
      }
    }).join('');

    // Attach check listeners
    container.querySelectorAll<HTMLElement>('[data-check]').forEach(checkEl => {
      const answerKey = checkEl.dataset.check!;
      const [actId, qId] = answerKey.split(':');
      const act = sim.activities.find(a => a.id === actId)!;
      const q = act.checks.find(c => c.id === qId)!;

      if (q.kind === 'mc') {
        checkEl.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach(input => {
          input.addEventListener('change', () => {
            state.checkAnswers[answerKey] = Number(input.value);
            saveState(state);
            renderChecks(act, container);
            checkActivityComplete(act);
          });
        });
      } else {
        checkEl.querySelector<HTMLInputElement>('[data-num-answer]')?.addEventListener('change', (e) => {
          const target = e.target as HTMLInputElement;
          state.checkAnswers[answerKey] = target.valueAsNumber;
          saveState(state);
          renderChecks(act, container);
          checkActivityComplete(act);
        });
      }
    });
  }

  function checkActivityComplete(act: LabActivity) {
    const allCorrect = act.checks.every(q => {
      const key = `${act.id}:${q.id}`;
      const ans = state.checkAnswers[key];
      return ans !== undefined && gradeQuestion(q, ans) === 'correct';
    });
    if (allCorrect && !state.completedActivities.includes(act.id)) {
      state.completedActivities.push(act.id);
      progress.award(10, 'lab');
      onCompleteActivity(act.id);
      saveState(state);
      renderActivities();
      toastSuccess(`Activity "${act.title}" completed! +10 XP`);
    }
  }

  function renderVocab() {
    vocabList.innerHTML = sim.vocab.map(v => `
      <div class="p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]">
        <div class="font-medium text-[var(--color-text)]">${esc(v.term)}</div>
        <div class="text-sm text-[var(--color-muted)] mt-1">${esc(v.definition)}</div>
        ${v.example ? `<div class="text-xs text-[var(--color-accent)] mt-1 italic">Example: ${esc(v.example)}</div>` : ''}
      </div>
    `).join('');
  }

  saveVocabBtn.addEventListener('click', async () => {
    const items = sim.vocab.map(v => newItem({
      prompt: v.term,
      answer: v.definition,
      example: v.example,
      tags: ['science', sim.subject.toLowerCase(), sim.id],
      explanation: v.definition,
    }));
    const set = await library.create({
      title: `${sim.title} Vocabulary`,
      description: `Vocabulary from the ${sim.title} simulation`,
      subject: sim.subject,
      type: 'science',
      items,
      source: 'manual',
    });
    state.vocabSaved = true;
    await saveState(state);
    progress.award(20, 'lab');
    toastSuccess(`Created study set "${set.title}" with ${items.length} terms. +20 XP`);
  });

  exportVocabBtn.addEventListener('click', () => {
    let csv = 'Term,Definition,Example\n';
    for (const v of sim.vocab) {
      csv += `"${v.term}","${v.definition}","${v.example ?? ''}"\n`;
    }
    navigator.clipboard.writeText(csv);
    toastSuccess('Vocabulary CSV copied to clipboard.');
  });

  function renderAssessment() {
    assessmentList.innerHTML = sim.assessment.map((q, idx) => {
      const saved = state.assessmentAnswers[q.id];
      const showResult = state.assessmentSubmitted;
      const isCorrect = showResult && saved !== undefined ? gradeQuestion(q, saved) === 'correct' : null;

      if (q.kind === 'mc') {
        return `
          <div class="p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] ${isCorrect === true ? 'border-[var(--color-success)]' : isCorrect === false ? 'border-[var(--color-danger)]' : ''}" data-assess="${esc(q.id)}">
            <p class="font-medium text-sm text-[var(--color-text)] mb-2"><span class="badge badge-sm">${idx + 1}</span> ${esc(q.prompt)}</p>
            <div class="space-y-1" role="radiogroup" aria-label="${esc(q.prompt)}">
              ${q.options.map((opt, oIdx) => `
                <label class="flex items-center gap-2 cursor-pointer p-2 rounded border border-[var(--color-border)] hover:bg-[var(--color-accent-soft)] ${oIdx === Number(saved) ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)]' : ''} ${showResult && oIdx === q.answer ? 'border-[var(--color-success)]' : ''} ${showResult && oIdx === Number(saved) && oIdx !== q.answer ? 'border-[var(--color-danger)]' : ''}">
                  <input type="radio" name="assess_${esc(q.id)}" value="${oIdx}" class="w-4 h-4 accent-[var(--color-accent)]" ${oIdx === Number(saved) ? 'checked' : ''} ${showResult ? 'disabled' : ''} aria-label="${esc(opt)}">
                  <span class="text-sm text-[var(--color-text)]">${esc(opt)}</span>
                  ${showResult && oIdx === q.answer ? '<i data-lucide="check" class="w-4 h-4 text-[var(--color-success)] ml-auto"></i>' : ''}
                  ${showResult && oIdx === Number(saved) && oIdx !== q.answer ? '<i data-lucide="x" class="w-4 h-4 text-[var(--color-danger)] ml-auto"></i>' : ''}
                </label>
              `).join('')}
            </div>
            ${showResult ? `<p class="text-xs mt-2 ${isCorrect === true ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}">${isCorrect === true ? '✓ Correct' : '✗ Incorrect'} — ${esc(q.explain)}</p>` : ''}
          </div>
        `;
      } else {
        return `
          <div class="p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] ${isCorrect === true ? 'border-[var(--color-success)]' : isCorrect === false ? 'border-[var(--color-danger)]' : ''}" data-assess="${esc(q.id)}">
            <p class="font-medium text-sm text-[var(--color-text)] mb-2"><span class="badge badge-sm">${idx + 1}</span> ${esc(q.prompt)}</p>
            <div class="flex items-center gap-2">
              <input type="number" step="any" data-num-answer class="w-32 px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] text-sm" value="${saved ?? ''}" placeholder="Enter value" ${showResult ? 'disabled' : ''} aria-label="${esc(q.prompt)}">
              <span class="text-sm text-[var(--color-muted)]">${esc(q.unit ?? '')}</span>
              ${showResult ? `<i data-lucide="${isCorrect === true ? 'check-circle' : 'x-circle'}" class="w-5 h-5 ${isCorrect === true ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}"></i>` : ''}
            </div>
            ${showResult ? `<p class="text-xs mt-2 ${isCorrect === true ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}">${isCorrect === true ? '✓ Correct' : '✗ Incorrect'} — ${esc(q.explain)}</p>` : ''}
          </div>
        `;
      }
    }).join('');

    assessmentList.querySelectorAll<HTMLElement>('[data-assess]').forEach(el => {
      const qId = el.dataset.assess!;
      const q = sim.assessment.find(q => q.id === qId)!;
      if (q.kind === 'mc') {
        el.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach(input => {
          input.addEventListener('change', () => {
            state.assessmentAnswers[qId] = Number(input.value);
            saveState(state);
          });
        });
      } else {
        el.querySelector<HTMLInputElement>('[data-num-answer]')?.addEventListener('change', (e) => {
          const target = e.target as HTMLInputElement;
          state.assessmentAnswers[qId] = target.valueAsNumber;
          saveState(state);
        });
      }
    });

    if (state.assessmentSubmitted) {
      showAssessmentResult();
    }
  }

  submitAssessmentBtn.addEventListener('click', () => {
    // Check all answered
    const unanswered = sim.assessment.filter(q => state.assessmentAnswers[q.id] === undefined);
    if (unanswered.length > 0) {
      toastError(`Please answer all ${unanswered.length} question(s) first.`);
      return;
    }
    state.assessmentSubmitted = true;
    saveState(state);
    renderAssessment();
    showAssessmentResult();
  });

  resetAssessmentBtn.addEventListener('click', async () => {
    if (await confirmDialog('Reset assessment? You\'ll lose your answers and score.')) {
      state.assessmentAnswers = {};
      state.assessmentSubmitted = false;
      state.assessmentScore = 0;
      await saveState(state);
      renderAssessment();
      assessmentResult.classList.add('hidden');
    }
  });

  function showAssessmentResult() {
    let correct = 0;
    for (const q of sim.assessment) {
      const ans = state.assessmentAnswers[q.id];
      if (ans !== undefined && gradeQuestion(q, ans) === 'correct') correct++;
    }
    state.assessmentScore = correct;
    const total = sim.assessment.length;
    const pct = Math.round((correct / total) * 100);
    const passed = correct >= 3; // 60% pass

    assessmentResult.className = `p-3 rounded-lg ${passed ? 'bg-[var(--color-success)]/10 border border-[var(--color-success)]' : 'bg-[var(--color-danger)]/10 border border-[var(--color-danger)]'}`;
    assessmentResult.classList.remove('hidden');
    assessmentResult.innerHTML = `
      <div class="font-semibold text-[var(--color-text)]">${passed ? '✓ Assessment Passed' : '✗ Assessment Not Passed'}</div>
      <div class="text-sm text-[var(--color-muted)] mt-1">Score: ${correct} / ${total} (${pct}%)</div>
      ${passed ? '<p class="text-xs text-[var(--color-success)] mt-2">Great work! You\'ve demonstrated understanding of the key concepts.</p>' : '<p class="text-xs text-[var(--color-danger)] mt-2">Review the activities and vocabulary, then try again.</p>'}
    `;

    if (passed) {
      progress.award(50, 'lab');
      toastSuccess(`Assessment passed! ${correct}/${total} correct. +50 XP`);
    } else {
      progress.award(10, 'lab');
      toastError(`Assessment not passed. ${correct}/${total} correct. +10 XP for effort.`);
    }
  }

  function renderNotebook() {
    // Already loaded in init
  }

  notesEl.addEventListener('input', debounce(() => {
    state.notes = notesEl.value;
    saveNotebook(sim.id, state.notes);
  }, 500));

  exportReportBtn.addEventListener('click', () => {
    const md = generateMarkdownReport(sim, state);
    navigator.clipboard.writeText(md);
    toastSuccess('Lab report (Markdown) copied to clipboard.');
  });

  printReportBtn.addEventListener('click', () => {
    const md = generateMarkdownReport(sim, state);
    printMarkdownReport(sim.title, md);
  });

  init();

  // Cleanup on unmount
  const observer = new MutationObserver(() => {
    if (!root.isConnected && mounted) {
      mounted = false;
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return root;
}

function generateMarkdownReport(sim: LabSim, state: InquiryState): string {
  let md = `# Lab Report: ${sim.title}\n\n`;
  md += `**Date:** ${new Date().toLocaleDateString()}\n`;
  md += `**Simulation:** ${sim.title} (${sim.subject}, ${sim.difficulty})\n`;
  md += `**Time Spent:** ${Math.round((Date.now() - state.timeStarted) / 60000)} minutes\n\n`;

  md += `## Prior Knowledge Predictions\n\n`;
  for (const p of sim.predict) {
    md += `### ${p.prompt}\n`;
    md += `**My prediction:** ${state.predictions[p.id] ?? '_Not answered_'}\n\n`;
    md += `**Expert answer:** ${p.expert}\n\n`;
  }

  md += `## Activities Completed\n\n`;
  for (const act of sim.activities) {
    const completed = state.completedActivities.includes(act.id);
    md += `### ${act.title} ${completed ? '✓' : '○'}\n`;
    md += `**Goal:** ${act.goal}\n\n`;
    md += `**Steps:**\n`;
    for (const step of act.steps) {
      md += `- ${step}\n`;
    }
    md += `\n`;
    if (act.checks.length) {
      md += `**Check Your Understanding:**\n`;
      for (const q of act.checks) {
        const key = `${act.id}:${q.id}`;
        const ans = state.checkAnswers[key];
        const correct = ans !== undefined ? gradeQuestion(q, ans) === 'correct' : null;
        if (q.kind === 'mc') {
          md += `- ${q.prompt} — **My answer:** ${ans !== undefined ? q.options[Number(ans)] : '_Not answered_'} ${correct === true ? '✓' : correct === false ? '✗' : ''}\n`;
        } else {
          md += `- ${q.prompt} — **My answer:** ${ans ?? '_Not answered_'} ${q.unit ? ` ${q.unit}` : ''} ${correct === true ? '✓' : correct === false ? '✗' : ''}\n`;
        }
      }
    }
    md += `\n`;
  }

  md += `## Vocabulary\n\n`;
  for (const v of sim.vocab) {
    md += `**${v.term}** — ${v.definition}${v.example ? ` *(${v.example})*` : ''}\n\n`;
  }

  md += `## Assessment\n\n`;
  if (state.assessmentSubmitted) {
    let correct = 0;
    for (const q of sim.assessment) {
      const ans = state.assessmentAnswers[q.id];
      const isCorrect = ans !== undefined ? gradeQuestion(q, ans) === 'correct' : false;
      if (isCorrect) correct++;
      if (q.kind === 'mc') {
        md += `- ${q.prompt} — **My answer:** ${ans !== undefined ? q.options[Number(ans)] : '_Not answered_'} ${isCorrect ? '✓' : '✗'}\n`;
      } else {
        md += `- ${q.prompt} — **My answer:** ${ans ?? '_Not answered_'} ${q.unit ? ` ${q.unit}` : ''} ${isCorrect ? '✓' : '✗'}\n`;
      }
    }
    md += `\n**Final Score:** ${correct} / ${sim.assessment.length} (${Math.round(correct / sim.assessment.length * 100)}%)\n`;
  } else {
    md += `*Not submitted yet*\n`;
  }

  md += `\n## Lab Notebook\n\n`;
  md += state.notes || '_No notes recorded._';

  return md;
}

function printMarkdownReport(title: string, md: string) {
  // Convert simple markdown to HTML for printing
  let html = md
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>')
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br>');

  html = `<p>${html}</p>`;

  const printRoot = document.getElementById('print-root') || (() => {
    const div = document.createElement('div');
    div.id = 'print-root';
    document.body.appendChild(div);
    return div;
  })();

  printRoot.innerHTML = `
    <div class="print-head">
      <h1>${esc(title)} — Lab Report</h1>
      <p class="print-meta">Generated ${new Date().toLocaleString()}</p>
    </div>
    <div class="print-content">${html}</div>
  `;

  window.print();
}

function debounce(fn: () => void, ms: number): () => void {
  let t: number;
  return () => {
    clearTimeout(t);
    t = window.setTimeout(fn, ms);
  };
}
