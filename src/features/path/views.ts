/**
 * Exercise renderers — one per exercise kind.
 * Each returns an HTML string for the exercise card.
 */
import { esc, formatDuration } from '../../core/util.js';
import { blobImg } from '../../core/media.js';
import type { Exercise, Response, VisualSpec } from './types.js';

// ---------- Shared UI pieces ----------
function exerciseWrapper(kind: string, content: string, extraClass = ''): string {
  return `<div class="exercise-card ${extraClass}" data-kind="${kind}" role="region" aria-label="${esc(kind)} exercise">${content}</div>`;
}

function feedbackHtml(verdict: { ok: boolean; close?: boolean; message?: string; correctText?: string }, showExplanation: boolean, explanation?: string): string {
  if (!showExplanation) return '';
  const cls = verdict.ok ? 'feedback-correct' : verdict.close ? 'feedback-close' : 'feedback-wrong';
  const icon = verdict.ok ? 'check-circle' : verdict.close ? 'alert-triangle' : 'x-circle';
  const msg = verdict.message ?? (verdict.ok ? 'Correct!' : verdict.correctText ? `Answer: ${verdict.correctText}` : 'Incorrect');
  let html = `<div class="exercise-feedback ${cls}" aria-live="polite"><i data-lucide="${icon}" class="w-5 h-5"></i><span>${esc(msg)}</span></div>`;
  if (explanation) html += `<div class="exercise-explanation mt-2 text-sm text-[var(--color-muted)]">${esc(explanation)}</div>`;
  return html;
}

// ---------- Multiple Choice ----------
export function renderMcq(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradeMcq>): string {
  const e = ex as Exercise & { kind: 'mcq' };
  const answered = !!response && response.kind === 'mcq';
  const selected = answered ? (response as Response & { kind: 'mcq' }).index : -1;
  const isCorrect = answered && selected === e.answer;
  const isClose = verdict?.close ?? false;

  const choicesHtml = e.choices.map((choice, i) => {
    let cls = 'choice-btn';
    if (answered) {
      if (i === e.answer) cls += ' choice-correct';
      else if (i === selected) cls += ' choice-wrong';
    }
    const mark = answered && i === e.answer ? '<i data-lucide="check" class="w-4 h-4"></i>' :
                 answered && i === selected ? '<i data-lucide="x" class="w-4 h-4"></i>' : '';
    return `<button type="button" class="${cls}" data-idx="${i}" ${answered ? 'disabled' : ''}><span class="choice-label">${String.fromCharCode(65 + i)}.</span><span class="choice-text flex-1 text-left">${esc(choice)}</span>${mark}</button>`;
  }).join('');

  const promptHtml = e.imageId ? `<div class="exercise-image mb-3">${blobImg(e.imageId, 'max-w-full h-auto rounded-lg', esc(e.prompt))}</div>` : '';
  const speakBtn = e.speak ? `<button type="button" class="btn-ghost btn-sm speak-btn" data-speak='${JSON.stringify(e.speak)}' aria-label="Listen"><i data-lucide="volume-2" class="w-4 h-4"></i></button>` : '';

  return exerciseWrapper('mcq', `
    <div class="exercise-prompt flex items-start justify-between gap-2 mb-4">
      <p class="text-lg font-medium text-[var(--color-text)] flex-1">${esc(e.prompt)}</p>
      ${speakBtn}
    </div>
    ${promptHtml}
    <div class="choice-grid" role="radiogroup" aria-label="Answer choices">${choicesHtml}</div>
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect, close: isClose }, true, e.explanation) : ''}
  `);
}

// ---------- Numeric ----------
export function renderNumeric(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradeNumeric>): string {
  const e = ex as Exercise & { kind: 'numeric' };
  const answered = !!response && response.kind === 'numeric';
  const value = answered ? (response as Response & { kind: 'numeric' }).text : '';
  const isCorrect = verdict?.ok ?? false;
  const isClose = verdict?.close ?? false;

  return exerciseWrapper('numeric', `
    <p class="text-lg font-medium text-[var(--color-text)] mb-4">${esc(e.prompt)}</p>
    <div class="flex items-center gap-3">
      <input type="text" class="numeric-input flex-1 px-4 py-3 text-lg text-[var(--color-text)] bg-[var(--color-panel)] border-2 rounded-xl focus:outline-none focus:border-[var(--color-accent)] ${answered ? (isCorrect ? 'border-emerald-500' : isClose ? 'border-amber-500' : 'border-rose-500') : ''}" placeholder="Enter number${e.unit ? ` (${e.unit})` : ''}" value="${esc(value)}" ${answered ? 'disabled' : ''} aria-label="Numeric answer" inputmode="decimal" />
      ${e.unit ? `<span class="text-[var(--color-muted)] font-medium">${esc(e.unit)}</span>` : ''}
    </div>
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect, close: isCorrect }, true, e.explanation) : ''}
  `);
}

// ---------- Typed ----------
export function renderTyped(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradeTypedAns>): string {
  const e = ex as Exercise & { kind: 'typed' };
  const answered = !!response && response.kind === 'typed';
  const value = answered ? (response as Response & { kind: 'typed' }).text : '';
  const isCorrect = verdict?.ok ?? false;
  const isClose = verdict?.close ?? false;

  const speakBtn = e.speak ? `<button type="button" class="btn-ghost btn-sm speak-btn" data-speak='${JSON.stringify(e.speak)}' aria-label="Listen"><i data-lucide="volume-2" class="w-4 h-4"></i></button>` : '';

  return exerciseWrapper('typed', `
    <div class="exercise-prompt flex items-start justify-between gap-2 mb-4">
      <p class="text-lg font-medium text-[var(--color-text)] flex-1">${esc(e.prompt)}</p>
      ${speakBtn}
    </div>
    <input type="text" class="typed-input w-full px-4 py-3 text-lg text-[var(--color-text)] bg-[var(--color-panel)] border-2 rounded-xl focus:outline-none focus:border-[var(--color-accent)] ${answered ? (isCorrect ? 'border-emerald-500' : isClose ? 'border-amber-500' : 'border-rose-500') : ''}" placeholder="${esc(e.placeholder ?? 'Type your answer')}" value="${esc(value)}" ${answered ? 'disabled' : ''} aria-label="Text answer" autocapitalize="off" autocomplete="off" spellcheck="false" />
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect, close: isClose }, true, e.explanation) : ''}
  `);
}

// ---------- Arrange ----------
export function renderArrange(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradeArrange>): string {
  const e = ex as Exercise & { kind: 'arrange' };
  const answered = !!response && response.kind === 'arrange';
  const tokens = answered ? (response as Response & { kind: 'arrange' }).tokens : [...e.answer];
  const isCorrect = verdict?.ok ?? false;

  // Build the word bank (answer + distractors, shuffled)
  const bank = answered ? tokens : [...e.answer, ...(e.distractors || [])];
  // Shuffle for initial display
  const shuffled = [...bank].sort(() => Math.random() - 0.5);

  const bankHtml = shuffled.map((token, i) => `
    <button type="button" class="arrange-token btn-secondary" data-token="${esc(token)}" data-idx="${i}" ${answered ? 'disabled' : ''}>
      ${esc(token)}
    </button>
  `).join('');

  const targetHtml = tokens.map((token, i) => `
    <div class="arrange-slot ${answered && (verdict?.ok ? 'slot-correct' : 'slot-wrong')}" data-idx="${i}" ${answered ? '' : 'data-empty="true"'}>
      ${answered ? `<span>${esc(token)}</span>` : '<span class="slot-placeholder">?</span>'}
    </div>
  `).join('');

  return exerciseWrapper('arrange', `
    <p class="text-lg font-medium text-[var(--color-text)] mb-4">${esc(e.prompt)}</p>
    <div class="arrange-target mb-4" role="list" aria-label="Target sequence">${targetHtml}</div>
    <div class="arrange-bank flex flex-wrap gap-2" role="list" aria-label="Word bank">${bankHtml}</div>
    <p class="text-xs text-[var(--color-muted)] mt-2">Tap tokens to build the sequence. Tap a slot to remove.</p>
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect }, true, e.explanation) : ''}
  `);
}

// ---------- Match ----------
export function renderMatch(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradeMatch>): string {
  const e = ex as Exercise & { kind: 'match' };
  const answered = !!response && response.kind === 'match';
  const isCorrect = verdict?.ok ?? false;

  // Shuffle left and right independently
  const leftItems = e.pairs.map((p, i) => ({ ...p, originalIdx: i })).sort(() => Math.random() - 0.5);
  const rightItems = e.pairs.map((p, i) => ({ ...p, originalIdx: i })).sort(() => Math.random() - 0.5);

  const leftHtml = leftItems.map(item => `
    <button type="button" class="match-item match-left" data-side="left" data-idx="${item.originalIdx}" ${answered ? 'disabled' : ''}>
      ${esc(item.left)}
    </button>
  `).join('');

  const rightHtml = rightItems.map(item => `
    <button type="button" class="match-item match-right" data-side="right" data-idx="${item.originalIdx}" ${answered ? 'disabled' : ''}>
      ${esc(item.right)}
    </button>
  `).join('');

  return exerciseWrapper('match', `
    <p class="text-lg font-medium text-[var(--color-text)] mb-4">${esc(e.prompt)}</p>
    <div class="match-grid">
      <div class="match-column">${leftHtml}</div>
      <div class="match-column">${rightHtml}</div>
    </div>
    <p class="text-xs text-[var(--color-muted)] mt-2">Tap one item on the left, then its match on the right.</p>
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect }, true, e.explanation) : ''}
  `);
}

// ---------- Blank ----------
export function renderBlank(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradeBlank>): string {
  const e = ex as Exercise & { kind: 'blank' };
  const answered = !!response && response.kind === 'blank';
  const value = answered ? (response as Response & { kind: 'blank' }).text : '';
  const isCorrect = verdict?.ok ?? false;
  const isClose = verdict?.close ?? false;

  // Replace ___ with input or answer
  let displayText = e.text;
  if (answered) {
    displayText = e.text.replace('___', `<span class="${isCorrect ? 'blank-correct' : isClose ? 'blank-close' : 'blank-wrong'}">${esc(value || e.answer)}</span>`);
  } else if (e.options) {
    // Word bank mode
    const optionsHtml = e.options.map(opt => `<button type="button" class="blank-option btn-secondary" data-option="${esc(opt)}">${esc(opt)}</button>`).join(' ');
    displayText = e.text.replace('___', `<span class="blank-slot" data-blank></span>`) + `<div class="blank-bank mt-3">${optionsHtml}</div>`;
  } else {
    displayText = e.text.replace('___', `<input type="text" class="blank-input px-3 py-1.5 text-lg bg-[var(--color-panel)] border-2 border-[var(--color-border)] rounded-lg focus:outline-none focus:border-[var(--color-accent)] w-32" aria-label="Fill in the blank" />`);
  }

  return exerciseWrapper('blank', `
    <div class="prose max-w-none text-[var(--color-text)]">${displayText}</div>
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect, close: isClose }, true, e.explanation) : ''}
  `);
}

// ---------- Predict ----------
export function renderPredict(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradePredict>): string {
  const e = ex as Exercise & { kind: 'predict' };
  const answered = !!response && response.kind === 'predict';
  const value = answered ? (response as Response & { kind: 'predict' }).value : e.slider.start;
  const isCorrect = verdict?.ok ?? false;

  // Render visual spec
  const visualHtml = renderVisualSpec(e.visual, value);

  return exerciseWrapper('predict', `
    <p class="text-lg font-medium text-[var(--color-text)] mb-4">${esc(e.prompt)}</p>
    <div class="predict-visual mb-4">${visualHtml}</div>
    <div class="slider-container">
      <input type="range" class="predict-slider w-full h-2 bg-[var(--color-border)] rounded-lg appearance-none accent-[var(--color-accent)]" min="${e.slider.min}" max="${e.slider.max}" step="${e.slider.step}" value="${value}" ${answered ? 'disabled' : ''} aria-label="${esc(e.slider.unit ? `Value (${e.slider.unit})` : 'Value')}" />
      <div class="flex justify-between text-xs text-[var(--color-muted)] mt-1">
        <span>${e.slider.min}${e.slider.unit ? ' ' + esc(e.slider.unit) : ''}</span>
        <span class="font-mono font-semibold text-[var(--color-text)]" id="predict-value">${value}${e.slider.unit ? ' ' + esc(e.slider.unit) : ''}</span>
        <span>${e.slider.max}${e.slider.unit ? ' ' + esc(e.slider.unit) : ''}</span>
      </div>
    </div>
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect }, true, e.explanation) : ''}
  `);
}

function renderVisualSpec(spec: VisualSpec, value: number): string {
  switch (spec.kind) {
    case 'line': {
      const slope = spec.vary === 'slope' ? value : (spec.slope ?? 1);
      const intercept = spec.vary === 'intercept' ? value : (spec.intercept ?? 0);
      // SVG: -6..6 grid, 200x200
      const pts = [];
      for (let x = -6; x <= 6; x += 0.5) {
        const y = slope * x + intercept;
        if (y >= -6 && y <= 6) pts.push(`${(x + 6) / 12 * 200},${(6 - y) / 12 * 200}`);
      }
      const target = spec.target ? `<circle cx="${(spec.target.x + 6) / 12 * 200}" cy="${(6 - spec.target.y) / 12 * 200}" r="6" fill="var(--color-accent)" />` : '';
      return `<svg viewBox="0 0 200 200" class="w-full max-w-xs mx-auto" aria-hidden="true">
        <rect x="0" y="0" width="200" height="200" fill="var(--color-panel)" />
        <g stroke="var(--color-border)" stroke-width="0.5">
          ${[...Array(13)].map((_,i)=>`<line x1="${i/12*200}" y1="0" x2="${i/12*200}" y2="200"/><line x1="0" y1="${i/12*200}" x2="200" y2="${i/12*200}" />`).join('')}
        </g>
        <line x1="0" y1="100" x2="200" y2="100" stroke="var(--color-text)" stroke-width="1.5" />
        <line x1="100" y1="0" x2="100" y2="200" stroke="var(--color-text)" stroke-width="1.5" />
        <polyline fill="none" stroke="var(--color-accent)" stroke-width="2.5" points="${pts.join(' ')}" />
        ${target}
      </svg>`;
    }
    case 'dots': {
      const total = spec.total;
      const cols = spec.cols ?? 5;
      const filled = Math.min(value, total);
      let html = `<div class="dots-grid" style="grid-template-columns:repeat(${cols},1fr);gap:4px">`;
      for (let i = 0; i < total; i++) {
        html += `<div class="dot ${i < filled ? 'filled' : ''}" style="width:24px;height:24px;border-radius:50%;background:${i < filled ? 'var(--color-accent)' : 'var(--color-border)'}"></div>`;
      }
      html += '</div>';
      return html;
    }
    case 'bar': {
      const pct = Math.max(0, Math.min(100, (value / spec.max) * 100));
      return `<div class="h-6 bg-[var(--color-border)] rounded-full overflow-hidden"><div class="h-full bg-[var(--color-accent)] transition-all duration-300" style="width:${pct}%"></div></div>`;
    }
    case 'rect': {
      const pct = Math.max(0, Math.min(100, (value / spec.maxWidth) * 100));
      return `<div class="h-[${spec.height}px] bg-[var(--color-border)] rounded overflow-hidden"><div class="h-full bg-[var(--color-accent)] transition-all duration-300" style="width:${pct}%"></div></div>`;
    }
    case 'dice': {
      // 6x6 grid, highlight cells where sum === value
      let html = '<div class="dice-grid" style="display:grid;grid-template-columns:repeat(6,1fr);gap:2px;max-width:240px;margin:0 auto">';
      for (let r = 1; r <= 6; r++) {
        for (let c = 1; c <= 6; c++) {
          const sum = r + c;
          const highlight = sum === value;
          html += `<div class="dice-cell ${highlight ? 'highlight' : ''}" style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;border:1px solid var(--color-border);background:${highlight ? 'var(--color-accent-soft)' : 'var(--color-panel)'};color:${highlight ? 'var(--color-accent)' : 'var(--color-text)'};font-weight:${highlight ? 'bold' : 'normal'}">${sum}</div>`;
        }
      }
      html += '</div>';
      return html;
    }
    case 'pie': {
      const total = spec.total;
      const filled = Math.min(value, total);
      const angle = (filled / total) * 360;
      return `<svg viewBox="0 0 100 100" class="w-24 h-24 mx-auto" aria-hidden="true">
        <circle cx="50" cy="50" r="40" fill="var(--color-border)" />
        ${filled > 0 ? `<path d="M50,50 L50,10 A40,40 0 ${angle > 180 ? 1 : 0} 1 ${50 + 40 * Math.sin(angle * Math.PI / 180)},${50 - 40 * Math.cos(angle * Math.PI / 180)} Z" fill="var(--color-accent)" />` : ''}
        <circle cx="50" cy="50" r="40" fill="none" stroke="var(--color-panel)" stroke-width="2" />
        ${[...Array(total)].map((_,i)=>`<line x1="50" y1="50" x2="${50 + 42 * Math.sin(i * 2 * Math.PI / total)}" y2="${50 - 42 * Math.cos(i * 2 * Math.PI / total)}" stroke="var(--color-panel)" stroke-width="2" />`).join('')}
      </svg>`;
    }
    default:
      return '<div class="text-[var(--color-muted)]">Visual not available</div>';
  }
}

// ---------- Steps ----------
export function renderSteps(ex: Exercise, response?: Response, verdict?: ReturnType<typeof import('./grading.js').gradeSteps>): string {
  const e = ex as Exercise & { kind: 'steps' };
  const answered = !!response && response.kind === 'steps';
  const r = answered ? (response as Response & { kind: 'steps' }) : { wrongLines: 0, revealed: false, hintsUsed: 0, done: false };
  const isCorrect = verdict?.ok ?? false;

  const linesHtml = e.steps.map((step, i) => {
    const isRevealed = r.revealed || (answered && !isCorrect);
    const showHint = isRevealed || r.hintsUsed > i;
    return `
      <div class="step-line mb-3 p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]">
        <div class="flex items-center gap-2 mb-1">
          <span class="text-xs font-mono text-[var(--color-muted)] w-6">${i + 1}.</span>
          <input type="text" class="step-input flex-1 px-3 py-2 text-[var(--color-text)] bg-transparent border-none focus:outline-none ${answered ? 'disabled' : ''}" value="${isRevealed ? esc(step.line) : ''}" placeholder="Enter step ${i + 1}" aria-label="Step ${i + 1}" ${answered && !isCorrect ? '' : ''} />
        </div>
        ${showHint && step.hint ? `<div class="step-hint text-xs text-[var(--color-accent)] pl-8"><i data-lucide="lightbulb" class="w-3 h-3 inline"></i> ${esc(step.hint)}</div>` : ''}
        ${isRevealed ? `<div class="step-why text-xs text-[var(--color-muted)] pl-8"><i data-lucide="info" class="w-3 h-3 inline"></i> ${esc(step.why)}</div>` : ''}
      </div>
    `;
  }).join('');

  return exerciseWrapper('steps', `
    <p class="text-lg font-medium text-[var(--color-text)] mb-4">${esc(e.prompt)}</p>
    <div class="steps-problem mb-4 p-3 bg-[var(--color-accent-soft)] rounded-lg font-mono text-[var(--color-accent)]">${esc(e.problem)}</div>
    <div class="steps-area">${linesHtml}</div>
    <div class="steps-actions flex gap-2 mt-4">
      ${!answered ? `<button type="button" class="btn-primary step-submit"><i data-lucide="check" class="w-4 h-4 mr-1"></i>Submit</button>` : ''}
      ${!answered ? `<button type="button" class="btn-secondary step-hint-btn"><i data-lucide="lightbulb" class="w-4 h-4 mr-1"></i>Hint</button>` : ''}
      ${answered && !isCorrect ? `<button type="button" class="btn-primary step-reveal"><i data-lucide="eye" class="w-4 h-4 mr-1"></i>Show Solution</button>` : ''}
    </div>
    ${answered ? feedbackHtml(verdict ?? { ok: isCorrect }, true, e.explanation) : ''}
  `);
}

// ---------- Main renderer dispatcher ----------
export function renderExercise(ex: Exercise, response?: Response, verdict?: any): string {
  switch (ex.kind) {
    case 'mcq': return renderMcq(ex, response, verdict);
    case 'numeric': return renderNumeric(ex, response, verdict);
    case 'typed': return renderTyped(ex, response, verdict);
    case 'arrange': return renderArrange(ex, response, verdict);
    case 'match': return renderMatch(ex, response, verdict);
    case 'blank': return renderBlank(ex, response, verdict);
    case 'predict': return renderPredict(ex, response, verdict);
    case 'steps': return renderSteps(ex, response, verdict);
    default: return exerciseWrapper('unknown', '<p class="text-[var(--color-muted)]">Unknown exercise type</p>');
  }
}

// ---------- Lesson summary ----------
export function renderLessonSummary(data: {
  xpEarned: number;
  streak: number;
  correct: number;
  total: number;
  mistakes: Exercise[];
  timeMs: number;
}): string {
  const pct = data.total ? Math.round((data.correct / data.total) * 100) : 0;
  return `
    <div class="lesson-summary card p-6 space-y-4 animate-fade-in">
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-bold text-[var(--color-text)]">Lesson Complete</h2>
        <span class="badge badge-success">${pct}%</span>
      </div>
      <div class="grid grid-cols-3 gap-4 text-center">
        <div class="p-3 rounded-xl bg-[var(--color-panel)]"><div class="text-2xl font-bold text-[var(--color-accent)]">+${data.xpEarned}</div><div class="text-xs text-[var(--color-muted)]">XP Earned</div></div>
        <div class="p-3 rounded-xl bg-[var(--color-panel)]"><div class="text-2xl font-bold text-[var(--color-text)]">${data.streak}</div><div class="text-xs text-[var(--color-muted)]">Day Streak</div></div>
        <div class="p-3 rounded-xl bg-[var(--color-panel)]"><div class="text-2xl font-bold text-[var(--color-text)]">${formatDuration(data.timeMs)}</div><div class="text-xs text-[var(--color-muted)]">Time</div></div>
      </div>
      ${data.mistakes.length > 0 ? `
        <div class="mistakes-replay-section border-t border-[var(--color-border)] pt-4">
          <h3 class="font-semibold text-[var(--color-text)] mb-2 flex items-center gap-2"><i data-lucide="rotate-ccw" class="w-5 h-5 text-amber-500"></i>Mistakes Replay (${data.mistakes.length})</h3>
          <p class="text-sm text-[var(--color-muted)]">These exercises will appear again at the end for extra practice.</p>
        </div>
      ` : `
        <div class="text-center py-4 text-emerald-500"><i data-lucide="star" class="w-8 h-8 mx-auto mb-2"></i><p class="font-medium">Perfect! No mistakes.</p></div>
      `}
      <div class="flex gap-2 justify-end pt-2">
        <button type="button" class="btn-secondary summary-continue">Continue</button>
      </div>
    </div>
  `;
}
