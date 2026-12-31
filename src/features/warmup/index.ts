/**
 * Warm-up: quick brain games (arithmetic, memory addition, word jumble, voice
 * reading), a focus check, and the Study Room whiteboard with sticky notes.
 * Best scores, focus results and stickies persist in the 'misc' collection.
 */
import { db } from '../../core/db.js';
import { state } from '../../core/state.js';
import { esc } from '../../core/util.js';
import { html, icons, pageHeader, openDialog, confirmDialog, canListen, listen, sfx, confetti, toastInfo, type DialogHandle } from '../../ui/kit.js';
import { scorePronunciation } from '../speak/scoring.js';
import {
  ARITH_TIME_MS,
  ARITH_TOTAL,
  FOCUS_SHOW_MS,
  FOCUS_TARGET,
  checkJumble,
  emptyWarmupData,
  focusVerdict,
  generateArithmeticSet,
  generateFocusTrials,
  generateJumbleSet,
  generateMemorySet,
  gradeLabel,
  normalizeWarmupData,
  paceLabel,
  parseNumberAnswer,
  pickPassage,
  recordFocus,
  recordGame,
  scoreArithmetic,
  scoreFocus,
  scoreRounds,
  wordsPerMinute,
  WARMUP_DOC_ID,
  type ArithResult,
  type FocusResult,
  type FocusTrialResult,
  type GameId,
  type GameSummary,
  type ReadingPassage,
  type RoundResult,
  type WarmupData,
} from './games.js';
import {
  STICKIES_DOC_ID,
  STICKIES_MIGRATED_DOC_ID,
  STICKY_COLORS,
  STICKY_COLOR_NAMES,
  STICKY_H,
  STICKY_MAX_TEXT,
  STICKY_W,
  addSticky,
  bringToFront,
  clampPosition,
  moveSticky,
  nextColor,
  normalizeStickies,
  migrateLegacyStickies,
  removeSticky,
  setStickyColor,
  setStickyText,
  type Bounds,
  type Sticky,
  type StickyColor,
} from './stickies.js';

type Tab = 'warmup' | 'focus' | 'room';

const GAME_CARDS: Array<{ id: GameId; name: string; icon: string; blurb: string }> = [
  { id: 'arithmetic', name: 'Arithmetic', icon: 'calculator', blurb: `${ARITH_TOTAL} timed problems that get harder: 1-10, then 10-100, then 50-100.` },
  { id: 'memory', name: 'Memory Addition', icon: 'brain', blurb: 'Numbers flash one at a time. Add them up from memory.' },
  { id: 'jumble', name: 'Word Jumble', icon: 'shuffle', blurb: 'Unscramble study words with a hint.' },
  { id: 'reading', name: 'Voice Reading', icon: 'mic', blurb: 'Read a classic line aloud and get a fluency score.' },
];

const INPUT_CLS = 'px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]';

const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function warmupFeature(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'space-y-6 animate-fade-in';
  root.id = 'warmup-feature';

  let data: WarmupData = emptyWarmupData();
  let notes: Sticky[] = [];
  let loaded = false;
  let disposed = false;
  let mounted = false;
  let tab: Tab = 'warmup';
  let newColor: StickyColor = 'yellow';

  // Anything async captures `epoch` and bails if the stage changed underneath it.
  let epoch = 0;
  const timers = new Set<number>();
  const stageCleanups: Array<() => void> = [];
  let stopListening: (() => void) | null = null;
  let stickySaveTimer: number | undefined;
  let stickyDirty = false;
  let historyDialog: DialogHandle | null = null;

  root.innerHTML = `
    ${pageHeader('Warm-up', 'Wake your brain up, check your focus, then jot down ideas')}
    <div data-tabs role="tablist" aria-label="Warm-up sections" class="flex flex-wrap gap-2"></div>
    <div data-stage></div>`;
  const tabsEl = root.querySelector<HTMLElement>('[data-tabs]')!;
  const stage = root.querySelector<HTMLElement>('[data-stage]')!;

  // ------------------------------------------------------------------ plumbing

  function after(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }

  function every(fn: () => void, ms: number): void {
    timers.add(window.setInterval(fn, ms));
  }

  /** Cancel everything tied to the current stage (timers, recognition, listeners). */
  function leaveStage(): void {
    epoch++;
    timers.forEach(id => {
      window.clearTimeout(id);
      window.clearInterval(id);
    });
    timers.clear();
    stopListening?.();
    stopListening = null;
    stageCleanups.splice(0).forEach(fn => fn());
    flushStickies();
  }

  function saveData(): void {
    void db.put('misc', WARMUP_DOC_ID, data).catch(() => undefined);
  }

  function scheduleStickySave(): void {
    stickyDirty = true;
    window.clearTimeout(stickySaveTimer);
    stickySaveTimer = window.setTimeout(flushStickies, 400);
  }

  function flushStickies(): void {
    window.clearTimeout(stickySaveTimer);
    if (!stickyDirty) return;
    stickyDirty = false;
    void db.put('misc', STICKIES_DOC_ID, { notes }).catch(() => undefined);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    leaveStage();
    historyDialog?.close();
    observer.disconnect();
  }

  // Clean up once the router swaps the view out. `mounted` guards against firing before first attach.
  const observer = new MutationObserver(() => {
    if (root.isConnected) mounted = true;
    else if (mounted) dispose();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // ---------------------------------------------------------------------- tabs

  function renderTabs(): void {
    const defs: Array<[Tab, string, string]> = [
      ['warmup', 'Brain Warm-Up', 'brain'],
      ['focus', 'Focus Check', 'target'],
      ['room', 'Study Room', 'sticky-note'],
    ];
    tabsEl.innerHTML = defs
      .map(
        ([id, label, icon]) =>
          `<button type="button" role="tab" data-tab="${id}" aria-selected="${tab === id}" class="${tab === id ? 'btn-primary' : 'btn-secondary'} btn-sm"><i data-lucide="${icon}" class="w-4 h-4"></i>${esc(label)}</button>`,
      )
      .join('');
    tabsEl.querySelectorAll<HTMLElement>('[data-tab]').forEach(b =>
      b.addEventListener('click', () => {
        tab = b.dataset.tab as Tab;
        renderTabs();
        renderStage();
      }),
    );
    icons();
  }

  function renderStage(): void {
    leaveStage();
    if (!loaded) {
      stage.innerHTML = '<div class="card p-6 text-sm text-[var(--color-muted)]">Loading…</div>';
      return;
    }
    if (tab === 'warmup') showMenu();
    else if (tab === 'focus') showFocusIntro();
    else showRoom();
  }

  // -------------------------------------------------------------- shared pieces

  /** Card with a title and Back button; returns the element games render into. */
  function frame(title: string, onBack: () => void = showMenu): HTMLElement {
    leaveStage();
    stage.innerHTML = `
      <div class="card p-4 sm:p-6 space-y-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-semibold text-lg text-[var(--color-text)]">${esc(title)}</h2>
          <button type="button" data-back class="btn-ghost btn-sm"><i data-lucide="arrow-left" class="w-4 h-4"></i>Back</button>
        </div>
        <div data-game class="space-y-4"></div>
      </div>`;
    stage.querySelector('[data-back]')!.addEventListener('click', onBack);
    icons();
    return stage.querySelector<HTMLElement>('[data-game]')!;
  }

  function stat(label: string, value: string): string {
    return `<div class="rounded-xl border border-[var(--color-border)] p-3"><div class="text-2xl font-semibold tabular-nums text-[var(--color-text)]">${esc(value)}</div><div class="text-xs text-[var(--color-muted)] mt-0.5">${esc(label)}</div></div>`;
  }

  function feedbackLine(el: HTMLElement, ok: boolean, text: string): void {
    el.className = `text-center min-h-[1.5rem] font-medium ${ok ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}`;
    el.textContent = text;
  }

  function startButton(body: HTMLElement, intro: string, label: string, run: () => void): void {
    body.innerHTML = `<p class="text-sm text-[var(--color-muted)]">${esc(intro)}</p>
      <button type="button" data-start data-autofocus class="btn-primary"><i data-lucide="play" class="w-4 h-4"></i>${esc(label)}</button>`;
    body.querySelector('[data-start]')!.addEventListener('click', run);
    icons();
  }

  /** Records the run, then shows the stat grid with Play again / Back. */
  function showResult(id: GameId, body: HTMLElement, summary: GameSummary, extra: string, again: () => void): void {
    leaveStageKeepFrame();
    const rec = recordGame(data, id, summary);
    data = rec.data;
    saveData();
    if (rec.isBest && summary.score > 0) {
      sfx.play('win');
      if (summary.accuracy >= 60) confetti(50);
    }
    body.innerHTML = `
      <div class="text-center space-y-1">
        <div class="text-xl font-semibold text-[var(--color-text)]">${esc(gradeLabel(summary.accuracy))}</div>
        ${rec.isBest ? '<span class="badge badge-success">New best</span>' : ''}
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        ${stat('Score', String(summary.score))}
        ${stat('Correct', `${summary.correct}/${summary.total}`)}
        ${stat('Accuracy', `${summary.accuracy}%`)}
        ${stat('Avg time', summary.avgMs ? secs(summary.avgMs) : '–')}
      </div>
      ${extra}
      <div class="flex flex-wrap gap-2 justify-center">
        <button type="button" data-again class="btn-primary">Play again</button>
        <button type="button" data-menu class="btn-secondary">All games</button>
      </div>`;
    body.querySelector('[data-again]')!.addEventListener('click', again);
    body.querySelector('[data-menu]')!.addEventListener('click', showMenu);
  }

  /** Stop a game's timers/recognition without tearing down the frame it renders in. */
  function leaveStageKeepFrame(): void {
    epoch++;
    timers.forEach(id => {
      window.clearTimeout(id);
      window.clearInterval(id);
    });
    timers.clear();
    stopListening?.();
    stopListening = null;
  }

  /** Answer form shared by the number/text games. */
  function answerForm(opts: { numeric: boolean; placeholder?: string; button?: string; extra?: string }): string {
    return `<form data-form class="flex flex-wrap gap-2 justify-center" autocomplete="off">
      <input data-ans ${opts.numeric ? 'inputmode="numeric" pattern="[0-9]*"' : 'inputmode="text" autocapitalize="off" spellcheck="false"'} aria-label="Your answer" placeholder="${esc(opts.placeholder ?? '')}" class="${INPUT_CLS} w-40 text-center text-lg" />
      <button type="submit" class="btn-primary">${esc(opts.button ?? 'Check')}</button>
      ${opts.extra ?? ''}
    </form>`;
  }

  // ------------------------------------------------------------------ the menu

  function showMenu(): void {
    leaveStage();
    stage.innerHTML = `
      <div class="grid gap-3 sm:grid-cols-2">
        ${GAME_CARDS.map(g => {
          const best = data.best[g.id];
          return `<button type="button" data-game="${g.id}" class="card p-5 text-left hover:border-[var(--color-accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
            <div class="flex items-start gap-4">
              <div class="w-12 h-12 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0"><i data-lucide="${g.icon}" class="w-6 h-6 text-[var(--color-accent)]"></i></div>
              <div class="min-w-0">
                <h3 class="font-semibold text-[var(--color-text)]">${esc(g.name)}</h3>
                <p class="text-sm text-[var(--color-muted)] mt-1">${esc(g.blurb)}</p>
                <div class="text-xs text-[var(--color-muted)] mt-2">${best ? `Best: ${best.score} pts · ${best.accuracy}%` : 'Not played yet'}</div>
              </div>
            </div></button>`;
        }).join('')}
      </div>
      <p class="text-xs text-[var(--color-muted)] mt-3">${data.plays} warm-up${data.plays === 1 ? '' : 's'} completed so far.</p>`;
    icons();
    stage.querySelectorAll<HTMLElement>('[data-game]').forEach(b =>
      b.addEventListener('click', () => {
        const id = b.dataset.game as GameId;
        if (id === 'arithmetic') startArithmetic();
        else if (id === 'memory') startMemory();
        else if (id === 'jumble') startJumble();
        else startReading();
      }),
    );
  }

  // ---------------------------------------------------------------- arithmetic

  function startArithmetic(): void {
    const body = frame('Arithmetic: hard mode');
    startButton(body, `${ARITH_TOTAL} problems in ${ARITH_TIME_MS / 1000} seconds. They start with single digits and finish with numbers between 50 and 100. Faster correct answers score more.`, 'Start', () => runArithmetic(body));
  }

  function runArithmetic(body: HTMLElement): void {
    const problems = generateArithmeticSet(Math.random);
    const results: ArithResult[] = [];
    const deadline = Date.now() + ARITH_TIME_MS;
    let i = 0;
    let shownAt = 0;
    let locked = false;

    body.innerHTML = `
      <div class="flex items-center justify-between text-sm text-[var(--color-muted)]">
        <span data-count></span><span data-tier></span><span data-time class="tabular-nums"></span>
      </div>
      <div class="h-2 rounded-full bg-[var(--color-border)] overflow-hidden"><div data-bar class="h-full bg-[var(--color-accent)]" style="width:100%"></div></div>
      <div data-problem class="text-center text-4xl sm:text-5xl font-semibold tabular-nums py-4 text-[var(--color-text)]" aria-live="assertive"></div>
      ${answerForm({ numeric: true, placeholder: '?' })}
      <div data-feedback role="status" class="min-h-[1.5rem]"></div>`;
    const q = <T extends HTMLElement>(s: string) => body.querySelector<T>(s)!;
    const input = q<HTMLInputElement>('[data-ans]');
    const fb = q('[data-feedback]');
    const tierNames = ['Warm-up (1-10)', 'Medium (10-100)', 'Hard (50-100)'];

    const finish = () => showResult('arithmetic', body, scoreArithmetic(results), `<p class="text-sm text-center text-[var(--color-muted)]">${results.length < ARITH_TOTAL ? `Time ran out after ${results.length} of ${ARITH_TOTAL} problems.` : 'All problems answered.'}</p>`, () => runArithmetic(body));

    const tick = () => {
      const left = deadline - Date.now();
      q('[data-time]').textContent = `${Math.max(0, Math.ceil(left / 1000))}s`;
      q('[data-bar]').style.width = `${Math.max(0, (left / ARITH_TIME_MS) * 100)}%`;
      if (left <= 0) finish();
    };

    const show = () => {
      if (i >= problems.length) return finish();
      const p = problems[i];
      q('[data-count]').textContent = `Problem ${i + 1} of ${problems.length}`;
      q('[data-tier]').textContent = tierNames[p.tier];
      q('[data-problem]').textContent = `${p.a} ${p.op} ${p.b} = ?`;
      fb.textContent = '';
      input.value = '';
      input.disabled = false;
      input.focus();
      shownAt = performance.now();
      locked = false;
    };

    q('[data-form]').addEventListener('submit', e => {
      e.preventDefault();
      const v = parseNumberAnswer(input.value);
      if (locked || v === null) return;
      locked = true;
      input.disabled = true;
      const p = problems[i];
      const correct = v === p.answer;
      results.push({ tier: p.tier, correct, ms: performance.now() - shownAt });
      sfx.play(correct ? 'correct' : 'wrong');
      feedbackLine(fb, correct, correct ? 'Correct!' : `Not quite. ${p.a} ${p.op} ${p.b} = ${p.answer}`);
      after(() => {
        i++;
        show();
      }, correct ? 350 : 1000);
    });

    every(tick, 200);
    tick();
    show();
  }

  // ----------------------------------------------------------- memory addition

  function startMemory(): void {
    const body = frame('Memory Addition');
    startButton(body, 'Numbers appear one at a time. Keep a running total in your head, then type the sum when they stop. Each round adds more numbers and shows them faster.', 'Start', () => runMemory(body));
  }

  function runMemory(body: HTMLElement): void {
    const rounds = generateMemorySet(Math.random);
    const results: RoundResult[] = [];
    let r = 0;

    const round = () => {
      if (r >= rounds.length) return showResult('memory', body, scoreRounds(results, rounds.length), '', () => runMemory(body));
      const p = rounds[r];
      body.innerHTML = `
        <div class="text-sm text-[var(--color-muted)]">Round ${r + 1} of ${rounds.length}</div>
        <div data-display class="text-center text-6xl font-semibold tabular-nums py-6 min-h-[7rem] text-[var(--color-text)]" aria-hidden="true">Ready…</div>`;
      const display = body.querySelector<HTMLElement>('[data-display]')!;
      let n = 0;
      const next = () => {
        if (n >= p.numbers.length) return ask();
        display.textContent = String(p.numbers[n++]);
        after(() => {
          display.textContent = '';
          after(next, 200);
        }, p.showMs);
      };
      after(next, 700);

      const ask = () => {
        body.innerHTML = `
          <div class="text-sm text-[var(--color-muted)]">Round ${r + 1} of ${rounds.length}</div>
          <p class="text-center text-lg text-[var(--color-text)]">What was the total of all ${p.numbers.length} numbers?</p>
          ${answerForm({ numeric: true, placeholder: '?' })}
          <div data-feedback role="status" class="min-h-[1.5rem]"></div>`;
        const input = body.querySelector<HTMLInputElement>('[data-ans]')!;
        const fb = body.querySelector<HTMLElement>('[data-feedback]')!;
        const askedAt = performance.now();
        let locked = false;
        input.focus();
        body.querySelector('[data-form]')!.addEventListener('submit', e => {
          e.preventDefault();
          const v = parseNumberAnswer(input.value);
          if (locked || v === null) return;
          locked = true;
          input.disabled = true;
          const correct = v === p.answer;
          results.push({ correct, ms: performance.now() - askedAt });
          sfx.play(correct ? 'correct' : 'wrong');
          feedbackLine(fb, correct, correct ? 'Correct!' : `The numbers were ${p.numbers.join(' + ')} = ${p.answer}`);
          after(() => {
            r++;
            round();
          }, correct ? 600 : 1800);
        });
      };
    };
    round();
  }

  // -------------------------------------------------------------- word jumble

  function startJumble(): void {
    const body = frame('Word Jumble');
    startButton(body, 'Unscramble each study word. Use the hint if you are stuck, or skip to move on. Quicker solves score more.', 'Start', () => runJumble(body));
  }

  function runJumble(body: HTMLElement): void {
    const rounds = generateJumbleSet(Math.random, 8);
    const results: RoundResult[] = [];
    let r = 0;

    const round = () => {
      if (r >= rounds.length) return showResult('jumble', body, scoreRounds(results, rounds.length), '', () => runJumble(body));
      const p = rounds[r];
      body.innerHTML = `
        <div class="text-sm text-[var(--color-muted)]">Word ${r + 1} of ${rounds.length}</div>
        <div class="flex flex-wrap justify-center gap-2 py-2" role="img" aria-label="Scrambled letters: ${esc([...p.scrambled].join(' '))}">
          ${[...p.scrambled].map(c => `<span class="w-9 h-11 sm:w-11 sm:h-12 rounded-lg bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold text-xl flex items-center justify-center">${esc(c)}</span>`).join('')}
        </div>
        <p class="text-center text-sm text-[var(--color-muted)]">Hint: ${esc(p.hint)} (${p.word.length} letters)</p>
        ${answerForm({ numeric: false, placeholder: 'Your word', extra: '<button type="button" data-skip class="btn-ghost">Skip</button>' })}
        <div data-feedback role="status" class="min-h-[1.5rem]"></div>`;
      const input = body.querySelector<HTMLInputElement>('[data-ans]')!;
      const fb = body.querySelector<HTMLElement>('[data-feedback]')!;
      const shownAt = performance.now();
      let locked = false;
      input.focus();

      const done = (correct: boolean) => {
        locked = true;
        input.disabled = true;
        results.push({ correct, ms: performance.now() - shownAt });
        sfx.play(correct ? 'correct' : 'wrong');
        feedbackLine(fb, correct, correct ? 'Correct!' : `It was ${p.word}`);
        after(() => {
          r++;
          round();
        }, correct ? 500 : 1400);
      };
      body.querySelector('[data-form]')!.addEventListener('submit', e => {
        e.preventDefault();
        if (locked || !input.value.trim()) return;
        if (checkJumble(p.word, input.value)) return done(true);
        sfx.play('wrong');
        feedbackLine(fb, false, 'Not quite, try again.');
        input.select();
      });
      body.querySelector('[data-skip]')!.addEventListener('click', () => {
        if (!locked) done(false);
      });
    };
    round();
  }

  // ------------------------------------------------------------- voice reading

  function startReading(passage?: ReadingPassage): void {
    const p = passage ?? pickPassage(Math.random);
    const body = frame('Voice Reading');
    const listening = canListen();
    body.innerHTML = `
      <figure class="rounded-xl border border-[var(--color-border)] p-4">
        <blockquote data-text class="text-lg leading-relaxed text-[var(--color-text)]">${esc(p.text)}</blockquote>
        <figcaption class="text-xs text-[var(--color-muted)] mt-2">${esc(p.title)}</figcaption>
      </figure>
      <div data-controls class="flex flex-wrap gap-2 items-center"></div>
      <div data-status role="status" class="text-sm text-[var(--color-muted)]"></div>
      <div data-out></div>`;
    const controls = body.querySelector<HTMLElement>('[data-controls]')!;
    const status = body.querySelector<HTMLElement>('[data-status]')!;
    const out = body.querySelector<HTMLElement>('[data-out]')!;

    const newPassage = `<button type="button" data-new class="btn-ghost btn-sm"><i data-lucide="refresh-cw" class="w-4 h-4"></i>Different passage</button>`;
    const bindNew = () => controls.querySelector('[data-new]')?.addEventListener('click', () => startReading(pickPassage(Math.random, p.title)));

    /** Fallback when recognition is missing or blocked: read aloud, then rate yourself. */
    const selfRate = () => {
      out.innerHTML = `
        <div class="rounded-xl border border-[var(--color-border)] p-4 space-y-3">
          <p class="text-sm text-[var(--color-text)]">Read the passage aloud at a steady pace, then rate how smoothly it went.</p>
          <div class="flex flex-wrap gap-2" role="group" aria-label="Self rating">
            ${[1, 2, 3, 4, 5].map(n => `<button type="button" data-rate="${n}" class="btn-secondary btn-sm w-10">${n}</button>`).join('')}
          </div>
          <p class="text-xs text-[var(--color-muted)]">1 = stumbled a lot, 5 = smooth. This is self-rated, not measured.</p>
        </div>`;
      out.querySelectorAll<HTMLElement>('[data-rate]').forEach(b =>
        b.addEventListener('click', () => {
          const n = Number(b.dataset.rate);
          showResult('reading', body, { score: n * 20, accuracy: n * 20, avgMs: 0, correct: n, total: 5 }, '<p class="text-sm text-center text-[var(--color-muted)]">Self-rated fluency.</p>', () => startReading());
        }),
      );
    };

    const startListening = () => {
      const mine = epoch;
      const startedAt = Date.now();
      const { promise, stop } = listen('en-US');
      stopListening = stop;
      status.textContent = 'Listening… read the passage aloud now.';
      controls.querySelector<HTMLButtonElement>('[data-listen]')!.disabled = true;
      promise
        .then(res => {
          if (mine !== epoch) return;
          const dur = Date.now() - startedAt;
          const score = scorePronunciation({ expected: p.text, transcript: res.transcript, alternatives: res.alternatives, confidence: res.confidence });
          const wpm = wordsPerMinute(p.text, dur);
          const words = score.alignments
            .filter(a => a.status !== 'extra')
            .map(a => {
              const cls = a.status === 'ok' ? 'text-[var(--color-success)]' : a.status === 'near' ? 'text-amber-500' : 'text-[var(--color-danger)] line-through';
              return `<span class="${cls}">${esc(a.expected)}</span>`;
            })
            .join(' ');
          const extra = `
            <div class="rounded-xl border border-[var(--color-border)] p-4 text-sm space-y-2">
              <div class="leading-relaxed">${words}</div>
              <div class="text-[var(--color-muted)]">Heard: &ldquo;${esc(res.transcript)}&rdquo;</div>
              <div class="text-[var(--color-muted)]">Pace: ${wpm ? `${wpm} words/min (${esc(paceLabel(wpm))})` : 'n/a'}</div>
            </div>`;
          const total = score.correct + score.near + score.missed;
          showResult('reading', body, { score: Math.round(score.score), accuracy: Math.round(score.score), avgMs: dur, correct: score.correct + score.near, total }, extra, () => startReading());
        })
        .catch((err: unknown) => {
          if (mine !== epoch) return;
          const code = err instanceof Error ? err.message : 'unknown';
          stopListening = null;
          controls.querySelector<HTMLButtonElement>('[data-listen]')!.disabled = false;
          if (code === 'no-speech' || code === 'aborted') {
            status.textContent = 'I did not catch anything. Check your microphone and try again.';
          } else {
            status.textContent = code === 'not-allowed' || code === 'service-not-allowed' ? 'Microphone access was blocked.' : `Speech recognition failed (${code}).`;
            selfRate();
          }
        });
    };

    if (listening) {
      controls.innerHTML = `<button type="button" data-listen data-autofocus class="btn-primary"><i data-lucide="mic" class="w-4 h-4"></i>Start reading</button>${newPassage}`;
      controls.querySelector('[data-listen]')!.addEventListener('click', startListening);
      status.textContent = 'Tap Start, then read the passage aloud.';
    } else {
      controls.innerHTML = newPassage;
      status.textContent = 'Speech recognition is not available in this browser, so you can rate yourself instead.';
      selfRate();
    }
    bindNew();
    icons();
  }

  // --------------------------------------------------------------- focus check

  function showFocusIntro(): void {
    const last = data.focus[data.focus.length - 1];
    stage.innerHTML = `
      <div class="card p-4 sm:p-6 space-y-4">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h2 class="font-semibold text-lg text-[var(--color-text)]">Focus Check</h2>
            <p class="text-sm text-[var(--color-muted)] mt-1">A 30-second attention test. Shapes flash on screen: tap only when you see <b class="text-[var(--color-text)]">${FOCUS_TARGET}</b> and ignore everything else.</p>
          </div>
          <button type="button" data-history class="btn-ghost btn-sm"${data.focus.length ? '' : ' disabled'}><i data-lucide="history" class="w-4 h-4"></i>History</button>
        </div>
        ${last ? `<p class="text-sm text-[var(--color-muted)]">Last check: <b class="text-[var(--color-text)]">${last.score}/100</b>${last.selfRating ? `, you felt ${last.selfRating}/5` : ''}</p>` : ''}
        <button type="button" data-start data-autofocus class="btn-primary"><i data-lucide="play" class="w-4 h-4"></i>Start check</button>
      </div>`;
    icons();
    stage.querySelector('[data-start]')!.addEventListener('click', runFocus);
    stage.querySelector('[data-history]')!.addEventListener('click', showFocusHistory);
  }

  function showFocusHistory(): void {
    historyDialog?.close();
    const d = openDialog('Focus check history', { onClose: () => (historyDialog = null) });
    historyDialog = d;
    const rows = data.focus
      .slice()
      .reverse()
      .slice(0, 15)
      .map(
        f => `<li class="flex items-center justify-between gap-3 py-2 border-b border-[var(--color-border)] last:border-0 text-sm">
          <span class="text-[var(--color-muted)]">${esc(new Date(f.at).toLocaleString())}</span>
          <span class="text-[var(--color-text)]"><b>${f.score}</b>/100 · ${f.hits}/${f.targets} hits${f.falseAlarms ? ` · ${f.falseAlarms} false` : ''}${f.selfRating ? ` · felt ${f.selfRating}/5` : ''}</span>
        </li>`,
      )
      .join('');
    d.body.innerHTML = `<ul>${rows || '<li class="text-sm text-[var(--color-muted)]">No checks yet.</li>'}</ul>`;
  }

  function runFocus(): void {
    const body = frame('Focus Check', showFocusIntro);
    const trials = generateFocusTrials(Math.random);
    const results: FocusTrialResult[] = [];
    let early = 0;
    let t = 0;
    let phase: 'gap' | 'show' = 'gap';
    let shownAt = 0;
    let responded = false;
    let rt: number | null = null;

    body.innerHTML = `
      <div class="flex items-center justify-between text-sm text-[var(--color-muted)]"><span data-count></span><span>Tap on ${FOCUS_TARGET} only</span></div>
      <button type="button" data-tap aria-label="Tap when you see the star" class="block w-full h-48 sm:h-56 rounded-2xl border-2 border-[var(--color-border)] bg-[var(--color-panel)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] select-none" style="touch-action:manipulation">
        <span data-symbol class="text-7xl text-[var(--color-text)]" aria-hidden="true"></span>
      </button>
      <p class="text-xs text-center text-[var(--color-muted)]">Tap the box (or press Space) as soon as you see ${FOCUS_TARGET}.</p>`;
    const symbol = body.querySelector<HTMLElement>('[data-symbol]')!;
    const tap = body.querySelector<HTMLElement>('[data-tap]')!;
    const count = body.querySelector<HTMLElement>('[data-count]')!;
    tap.focus();

    const hit = () => {
      if (phase === 'show') {
        if (!responded) {
          responded = true;
          rt = Math.round(performance.now() - shownAt);
        }
      } else {
        early++;
      }
    };
    // pointerdown is quicker than click on touch; keyboard goes through keydown. Click is deliberately ignored.
    tap.addEventListener('pointerdown', e => {
      e.preventDefault();
      hit();
    });
    tap.addEventListener('keydown', e => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        hit();
      }
    });

    const next = () => {
      if (t >= trials.length) return done();
      count.textContent = `Trial ${t + 1} of ${trials.length}`;
      phase = 'gap';
      symbol.textContent = '';
      after(show, trials[t].gapMs);
    };
    const show = () => {
      phase = 'show';
      responded = false;
      rt = null;
      symbol.textContent = trials[t].symbol;
      shownAt = performance.now();
      after(hide, FOCUS_SHOW_MS);
    };
    const hide = () => {
      results.push({ isTarget: trials[t].isTarget, responded, rtMs: trials[t].isTarget && responded ? rt : null });
      t++;
      next();
    };

    const done = () => {
      leaveStageKeepFrame();
      const score = scoreFocus(results, early);
      const entry: FocusResult = { ...score, at: Date.now(), selfRating: null };
      data = recordFocus(data, entry);
      saveData();
      sfx.play(score.score >= 60 ? 'win' : 'pop');
      body.innerHTML = `
        <div class="text-center space-y-1">
          <div class="text-4xl font-semibold tabular-nums text-[var(--color-text)]">${score.score}<span class="text-lg text-[var(--color-muted)]">/100</span></div>
          <p class="text-sm text-[var(--color-muted)]">${esc(focusVerdict(score.score))}</p>
        </div>
        <div class="grid grid-cols-3 gap-3 text-center">
          ${stat('Targets hit', `${score.hits}/${score.targets}`)}
          ${stat('False taps', String(score.falseAlarms))}
          ${stat('Avg reaction', score.avgMs ? `${score.avgMs} ms` : '–')}
        </div>
        <div data-rating class="space-y-2 text-center">
          <p class="text-sm text-[var(--color-text)]">How focused do you feel right now?</p>
          <div class="flex flex-wrap gap-2 justify-center" role="group" aria-label="Self rating, 1 to 5">
            ${[1, 2, 3, 4, 5].map(n => `<button type="button" data-rate="${n}" class="btn-secondary btn-sm w-10">${n}</button>`).join('')}
          </div>
          <p class="text-xs text-[var(--color-muted)]">1 = foggy, 5 = laser sharp</p>
        </div>
        <div class="flex flex-wrap gap-2 justify-center">
          <button type="button" data-again class="btn-primary">Check again</button>
          <button type="button" data-room class="btn-secondary">Go to Study Room</button>
        </div>`;
      body.querySelectorAll<HTMLElement>('[data-rate]').forEach(b =>
        b.addEventListener('click', () => {
          const n = Number(b.dataset.rate);
          // The check was already saved on completion; just attach the rating to it.
          data = { ...data, focus: data.focus.map(f => (f.at === entry.at ? { ...f, selfRating: n } : f)) };
          saveData();
          body.querySelector('[data-rating]')!.innerHTML = `<p class="text-sm text-[var(--color-muted)]">Saved: you felt ${n}/5.</p>`;
        }),
      );
      body.querySelector('[data-again]')!.addEventListener('click', runFocus);
      body.querySelector('[data-room]')!.addEventListener('click', () => {
        tab = 'room';
        renderTabs();
        renderStage();
      });
    };

    after(next, 800);
  }

  // ---------------------------------------------------------------- study room

  function showRoom(): void {
    stage.innerHTML = `
      <div class="card p-4 sm:p-6 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="font-semibold text-lg text-[var(--color-text)]">Whiteboard Sticky Notes</h2>
            <p class="text-sm text-[var(--color-muted)] mt-1">Drag a note by its top bar, tap the text to edit. Everything stays on this device.</p>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <div role="radiogroup" aria-label="Colour for new notes" class="flex gap-1.5" data-swatches></div>
            <button type="button" data-add class="btn-primary btn-sm"><i data-lucide="plus" class="w-4 h-4"></i>Add note</button>
          </div>
        </div>
        <div data-board class="relative overflow-hidden rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-bg)] h-[26rem] sm:h-[32rem]">
          <p data-empty class="absolute inset-0 flex items-center justify-center text-sm text-[var(--color-muted)] pointer-events-none px-6 text-center">No notes yet. Tap Add note to put one on the board.</p>
        </div>
      </div>`;
    const board = stage.querySelector<HTMLElement>('[data-board]')!;
    const empty = stage.querySelector<HTMLElement>('[data-empty]')!;
    const swatches = stage.querySelector<HTMLElement>('[data-swatches]')!;

    const bounds = (): Bounds => ({ width: board.clientWidth || 640, height: board.clientHeight || 480 });
    const syncEmpty = () => empty.classList.toggle('hidden', notes.length > 0);

    const paintSwatches = () => {
      swatches.innerHTML = STICKY_COLOR_NAMES.map(
        c => `<button type="button" role="radio" aria-checked="${c === newColor}" aria-label="${c}" data-swatch="${c}" class="w-7 h-7 rounded-full border-2 ${c === newColor ? 'border-[var(--color-text)]' : 'border-transparent'}" style="background:${STICKY_COLORS[c]}"></button>`,
      ).join('');
      swatches.querySelectorAll<HTMLElement>('[data-swatch]').forEach(b =>
        b.addEventListener('click', () => {
          newColor = b.dataset.swatch as StickyColor;
          paintSwatches();
        }),
      );
    };

    /** Build one note element and wire its drag, edit, colour and delete behaviour. */
    const makeNote = (n: Sticky): HTMLElement => {
      const pos = clampPosition(n.x, n.y, bounds());
      const el = html(`
        <div data-note="${esc(n.id)}" class="absolute rounded-lg shadow-md flex flex-col" style="left:${pos.x}px;top:${pos.y}px;width:${STICKY_W}px;height:${STICKY_H}px;z-index:${n.z};background:${STICKY_COLORS[n.color]};color:#1f2937">
          <div data-handle tabindex="0" role="button" aria-label="Move note. Drag, or use the arrow keys." class="flex items-center justify-between px-1.5 py-1 rounded-t-lg bg-black/10 cursor-grab select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]" style="touch-action:none">
            <i data-lucide="grip-horizontal" class="w-4 h-4 opacity-60"></i>
            <span class="flex items-center">
              <button type="button" data-color aria-label="Change colour" class="p-1 rounded hover:bg-black/10"><i data-lucide="palette" class="w-3.5 h-3.5"></i></button>
              <button type="button" data-del aria-label="Delete note" class="p-1 rounded hover:bg-black/10"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
            </span>
          </div>
          <textarea data-text maxlength="${STICKY_MAX_TEXT}" aria-label="Note text" placeholder="Write something…" class="flex-1 w-full resize-none bg-transparent p-2 text-sm outline-none placeholder:text-black/40" style="color:#1f2937">${esc(n.text)}</textarea>
        </div>`);
      const handle = el.querySelector<HTMLElement>('[data-handle]')!;
      const area = el.querySelector<HTMLTextAreaElement>('[data-text]')!;
      const current = () => notes.find(x => x.id === n.id);

      const raise = () => {
        notes = bringToFront(notes, n.id);
        el.style.zIndex = String(current()?.z ?? n.z);
      };
      const place = (x: number, y: number) => {
        notes = moveSticky(notes, n.id, x, y, bounds());
        const c = current();
        if (c) {
          el.style.left = `${c.x}px`;
          el.style.top = `${c.y}px`;
        }
        scheduleStickySave();
      };

      // Pointer events cover mouse, touch and pen; capture keeps the drag alive outside the handle.
      let drag: { px: number; py: number; x: number; y: number } | null = null;
      handle.addEventListener('pointerdown', e => {
        if ((e.target as HTMLElement).closest('button')) return;
        drag = { px: e.clientX, py: e.clientY, x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0 };
        handle.setPointerCapture(e.pointerId);
        handle.classList.replace('cursor-grab', 'cursor-grabbing');
        raise();
      });
      handle.addEventListener('pointermove', e => {
        if (!drag) return;
        const p = clampPosition(drag.x + e.clientX - drag.px, drag.y + e.clientY - drag.py, bounds());
        el.style.left = `${p.x}px`;
        el.style.top = `${p.y}px`;
      });
      const endDrag = () => {
        if (!drag) return;
        drag = null;
        handle.classList.replace('cursor-grabbing', 'cursor-grab');
        place(parseFloat(el.style.left) || 0, parseFloat(el.style.top) || 0);
      };
      handle.addEventListener('pointerup', endDrag);
      handle.addEventListener('pointercancel', endDrag);

      // Keyboard alternative to dragging.
      handle.addEventListener('keydown', e => {
        const step = e.shiftKey ? 40 : 10;
        const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        const v = d[e.key];
        if (!v) return;
        e.preventDefault();
        const c = current();
        if (c) place(c.x + v[0], c.y + v[1]);
      });

      area.addEventListener('focus', raise);
      area.addEventListener('input', () => {
        notes = setStickyText(notes, n.id, area.value);
        scheduleStickySave();
      });
      el.querySelector('[data-color]')!.addEventListener('click', () => {
        const c = current();
        if (!c) return;
        const color = nextColor(c.color);
        notes = setStickyColor(notes, n.id, color);
        el.style.background = STICKY_COLORS[color];
        scheduleStickySave();
      });
      el.querySelector('[data-del]')!.addEventListener('click', async () => {
        const c = current();
        if (!c) return;
        if (c.text.trim() && !(await confirmDialog('Delete this note?', 'Delete'))) return;
        notes = removeSticky(notes, n.id);
        el.remove();
        syncEmpty();
        scheduleStickySave();
      });
      return el;
    };

    notes.forEach(n => board.appendChild(makeNote(n)));
    paintSwatches();
    syncEmpty();
    icons();

    stage.querySelector('[data-add]')!.addEventListener('click', () => {
      const before = notes.length;
      notes = addSticky(notes, { color: newColor, bounds: bounds() });
      if (notes.length === before) return void toastInfo('The board is full. Delete a note to add another.');
      const el = makeNote(notes[notes.length - 1]);
      board.appendChild(el);
      syncEmpty();
      icons();
      scheduleStickySave();
      el.querySelector<HTMLTextAreaElement>('[data-text]')!.focus();
    });

    // Keep notes on the board if the viewport shrinks (e.g. phone rotation).
    const relayout = () => {
      board.querySelectorAll<HTMLElement>('[data-note]').forEach(el => {
        const n = notes.find(x => x.id === el.dataset.note);
        if (!n) return;
        const p = clampPosition(n.x, n.y, bounds());
        el.style.left = `${p.x}px`;
        el.style.top = `${p.y}px`;
      });
    };
    window.addEventListener('resize', relayout);
    stageCleanups.push(() => window.removeEventListener('resize', relayout));
  }

  // ---------------------------------------------------------------------- boot

  /** One-time import of v1 `settings.stickyNotes`; the legacy data is left in place and a flag stops repeats. */
  async function importLegacyStickies(): Promise<void> {
    const legacy = (state.getState().settings as unknown as { stickyNotes?: unknown }).stickyNotes;
    if (!Array.isArray(legacy) || legacy.length === 0) return;
    if (await db.get<unknown>('misc', STICKIES_MIGRATED_DOC_ID)) return;
    const merged = migrateLegacyStickies(legacy, notes);
    await db.put('misc', STICKIES_MIGRATED_DOC_ID, { at: Date.now(), imported: merged.length - notes.length });
    if (merged.length !== notes.length) {
      notes = merged;
      stickyDirty = true;
      flushStickies();
    }
  }

  async function load(): Promise<void> {
    try {
      const [w, s] = await Promise.all([db.get<unknown>('misc', WARMUP_DOC_ID), db.get<unknown>('misc', STICKIES_DOC_ID)]);
      data = normalizeWarmupData(w);
      notes = normalizeStickies(s);
      await importLegacyStickies();
    } catch {
      /* unreadable storage: start fresh for this session */
    }
    loaded = true;
    if (!disposed) renderStage();
  }

  renderTabs();
  renderStage();
  void load();
  return root;
}
