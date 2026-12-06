import { StudySet, StudyItem, buildChoices, canMultipleChoice } from '../../../core/library.js';
import { mastery } from '../../../core/mastery.js';
import { progress } from '../../../core/progress.js';
import { gradeTyped } from '../../../core/util.js';
import { sfx, confetti, openDialog } from '../../../ui/kit.js';
import { openChest, type ChestOutcome, createSimulatedOpponents, type SimulatedOpponent } from '../../arcade/engine.js';
import { createIcons } from '../../../ui/icons.js';

export interface GoldQuestSettings {
  targetGold: number;
  timeLimit: number; // 0 = no limit
  questionsPerRound: number;
}

const DEFAULT_SETTINGS: GoldQuestSettings = {
  targetGold: 3000,
  timeLimit: 120, // 2 minutes
  questionsPerRound: 8,
};

interface GoldQuestRival {
  name: string;
  gold: number;
  isMe: boolean;
  avatar: string;
}

export async function renderGoldQuest(container: HTMLElement, set: StudySet, onBack: () => void, settings?: Partial<GoldQuestSettings>): Promise<void> {
  const opts: GoldQuestSettings = { ...DEFAULT_SETTINGS, ...settings };
  let gold = 0;
  let currentIndex = 0;
  let round = 1;
  let correctCount = 0;
  let timerInterval: number | null = null;
  let timeLeft = opts.timeLimit;
  let streak = 0;
  let misses: StudyItem[] = [];
  let questions: StudyItem[] = [];
  let answered = false;

  const opponents: SimulatedOpponent[] = createSimulatedOpponents().map(o => ({ ...o, gold: 0 }));
  let seedCounter = 0;
  let xpEarned = 0;

  function newRound() {
    round++;
    currentIndex = 0;
    questions = set.items.slice().sort(() => Math.random() - 0.5).slice(0, opts.questionsPerRound);
  }

  function startTimer() {
    if (opts.timeLimit > 0) {
      timeLeft = opts.timeLimit;
      timerInterval = window.setInterval(() => {
        timeLeft--;
        const timerEl = container.querySelector('#gold-timer');
        if (timerEl) timerEl.textContent = `${timeLeft}s`;
        if (timeLeft <= 10 && timeLeft > 0) sfx.play('tick');
        if (timeLeft <= 0) {
          clearInterval(timerInterval!);
          endGame();
        }
      }, 1000);
    }
  }

  function endGame() {
    if (timerInterval) clearInterval(timerInterval);
    xpEarned = Math.min(300, gold / 10 + correctCount * 20);
    progress.award(xpEarned, 'arcade');
    confetti(100);
    sfx.play('win');
    renderPodium();
  }

  function renderPodium() {
    const rivals: GoldQuestRival[] = [
      { name: 'You', gold, isMe: true, avatar: '👤' },
      ...opponents.map(o => ({ name: o.name, gold: o.gold ?? 0, isMe: false, avatar: o.avatar }))
    ].sort((a, b) => b.gold - a.gold);
    const myRank = rivals.findIndex(r => r.isMe) + 1;

    container.innerHTML = `
      <div class="space-y-6 max-w-xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full bg-amber-500/20 flex items-center justify-center mx-auto text-amber-500">
            <i data-lucide="gem" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">Gold Quest Complete!</h2>
          <p class="text-sm text-[var(--color-muted)]">Final gold: <span class="font-bold text-amber-500">${gold} 🪙</span> — Rank <span class="font-bold text-[var(--color-accent)]">#${myRank}</span></p>
          <div class="badge badge-success py-1.5 px-3 text-sm font-semibold inline-block">+${Math.round(xpEarned)} XP Awarded</div>

          <div class="space-y-2 mt-4 text-left">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Leaderboard</h3>
            ${rivals.map((r, i) => `
              <div class="flex items-center justify-between p-3 rounded-xl ${r.isMe ? 'bg-[var(--color-accent-soft)] border border-[var(--color-accent)] font-bold' : 'bg-[var(--color-panel)]'}">
                <div class="flex items-center gap-3">
                  <span class="w-6 text-center">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}</span>
                  <span>${r.avatar} ${r.name}</span>
                </div>
                <span class="font-mono text-amber-500">${r.gold} 🪙</span>
              </div>
            `).join('')}
          </div>

          ${misses.length > 0 ? `
            <div class="pt-4 border-t border-[var(--color-border)] text-left space-y-2">
              <h4 class="text-xs font-semibold text-[var(--color-danger)]">Review Missed Items (${misses.length})</h4>
              <div class="max-h-36 overflow-y-auto space-y-1 text-xs">
                ${misses.map(m => `<div class="p-2 rounded bg-[var(--color-panel)] border border-[var(--color-border)]"><b>${m.prompt}</b>: ${m.answer}</div>`).join('')}
              </div>
              <button id="save-misses-btn" class="btn-secondary w-full text-xs mt-2"><i data-lucide="plus" class="w-4 h-4 mr-1"></i> Add Misses to New Study Set</button>
            </div>
          ` : ''}

          <div class="flex gap-3 pt-4">
            <button id="play-again" class="btn-primary flex-1"><i data-lucide="rotate-cw" class="w-4 h-4 mr-1"></i> Play Again</button>
            <button id="back-lobby" class="btn-secondary flex-1"><i data-lucide="home" class="w-4 h-4 mr-1"></i> Arcade Home</button>
          </div>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#play-again')?.addEventListener('click', () => {
      gold = 0;
      currentIndex = 0;
      round = 1;
      correctCount = 0;
      streak = 0;
      misses = [];
      opponents.forEach(o => { o.gold = 0; o.score = 0; o.streak = 0; });
      seedCounter = 0;
      newRound();
      startTimer();
      renderQuestion();
    });
    container.querySelector('#back-lobby')?.addEventListener('click', onBack);
    container.querySelector('#save-misses-btn')?.addEventListener('click', async () => {
      const { library } = await import('../../../core/library.js');
      await library.create({
        title: `${set.title} (Gold Quest Misses)`,
        type: set.type,
        items: misses,
        source: 'manual',
      });
      openDialog('Success', {}).body.innerHTML = '<p class="text-sm">Created new set from missed items!</p>';
    });
  }

  function nextQuestion() {
    if (answered) return;
    currentIndex++;
    if (currentIndex >= questions.length) {
      if (gold >= opts.targetGold) {
        endGame();
      } else {
        newRound();
        renderQuestion();
      }
    } else {
      renderQuestion();
    }
  }

  function handleAnswer(item: StudyItem, correct: boolean, chosenIdx: number, correctIdx: number) {
    answered = true;
    if (timerInterval) clearInterval(timerInterval);

    if (correct) {
      correctCount++;
      streak++;
      sfx.play('correct');
      void mastery.record(set.id, item.id, { correct: true });
      progress.answered(true);

      seedCounter++;
      const outcome = openChest(seedCounter + round * 1000);
      gold += outcome.value;

      // Opponent reaction
      opponents.forEach(opp => {
        const r = Math.random();
        if (r < 0.3) {
          const oppOutcome = openChest(seedCounter + 2000);
          opp.gold = (opp.gold ?? 0) + oppOutcome.value;
        }
      });

      renderChestOutcome(outcome);
    } else {
      streak = 0;
      misses.push(item);
      sfx.play('wrong');
      void mastery.record(set.id, item.id, { correct: false });
      progress.answered(false);

      renderQuestionState(false, chosenIdx, correctIdx);
      setTimeout(nextQuestion, 1500);
    }
  }

  function renderQuestion() {
    answered = false;
    const item = questions[currentIndex];
    const useMC = canMultipleChoice(set, 3);
    const choices = useMC ? buildChoices(set, item, 4) : null;

    container.innerHTML = `
      <div class="space-y-6 max-w-3xl mx-auto animate-fade-in">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <button id="arcade-back" class="btn-ghost btn-sm"><i data-lucide="arrow-left" class="w-4 h-4 mr-1"></i> Exit Game</button>
          <div class="flex items-center gap-4 flex-wrap">
            <span class="badge badge-accent">Round ${round}</span>
            <span class="badge badge-success">Streak: ${streak}🔥</span>
            <span class="badge" style="background: rgba(245,158,11,0.2); color: #f59e0b;">Gold: ${gold} 🪙</span>
            ${opts.timeLimit > 0 ? `<span id="gold-timer" class="badge font-mono" style="background: ${timeLeft <= 10 ? 'rgba(239,68,68,0.2)' : 'rgba(34,197,94,0.2)'}; color: ${timeLeft <= 10 ? '#ef4444' : '#22c55e'}">${timeLeft}s</span>` : ''}
          </div>
        </div>

        <div class="w-full bg-[var(--color-border)] h-1.5 rounded-full overflow-hidden">
          <div class="bg-amber-500 h-full transition-all duration-500" style="width: ${Math.min(100, (gold / opts.targetGold) * 100)}%"></div>
        </div>
        <p class="text-xs text-[var(--color-muted)] text-right">Target: ${opts.targetGold} 🪙</p>

        <div class="card p-6 space-y-6 text-center">
          <div class="flex justify-between items-center text-xs text-[var(--color-muted)]">
            <span>Question ${currentIndex + 1} of ${questions.length}</span>
            <span>Gold Quest</span>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">${item.prompt}</h2>

          ${choices ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3" id="choices-grid">
              ${choices.options.map((opt, idx) => `
                <button data-option="${idx}" class="card p-4 text-center font-medium hover:border-[var(--color-accent)] transition-all cursor-pointer bg-[var(--color-panel)] text-[var(--color-text)]">
                  ${opt}
                </button>
              `).join('')}
            </div>
          ` : `
            <div class="space-y-4">
              <label class="block text-sm text-[var(--color-muted)]">Type your answer:</label>
              <input type="text" id="gold-typed-input" class="w-full px-4 py-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-lg text-center focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" autocomplete="off" spellcheck="false" />
              <button id="submit-typed" class="btn-primary w-full">Submit</button>
            </div>
          `}
        </div>

        <div class="card p-4">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)] mb-3">Rivals</h3>
          <div class="space-y-2">
            <div class="flex items-center justify-between p-2 rounded-lg bg-[var(--color-accent)]/10 text-xs font-semibold">
              <span>👤 You</span>
              <span class="font-mono text-amber-500">${gold} 🪙</span>
            </div>
            ${opponents.map(opp => `
              <div class="flex items-center justify-between p-2 rounded-lg bg-[var(--color-panel)] text-xs">
                <span>${opp.avatar} ${opp.name}</span>
                <span class="font-mono text-amber-500">${opp.gold} 🪙</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#arcade-back')?.addEventListener('click', onBack);

    if (choices) {
      container.querySelectorAll<HTMLElement>('[data-option]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (answered) return;
          answered = true;
          if (timerInterval) clearInterval(timerInterval);

          const idx = parseInt(btn.getAttribute('data-option')!);
          const correct = idx === choices.correctIndex;
          handleAnswer(item, correct, idx, choices.correctIndex);
        });
      });
    } else {
      const input = container.querySelector('#gold-typed-input') as HTMLInputElement;
      const submitBtn = container.querySelector('#submit-typed') as HTMLButtonElement;
      input?.focus();

      const submit = () => {
        if (answered) return;
        const given = input.value.trim();
        if (!given) return;
        answered = true;
        if (timerInterval) clearInterval(timerInterval);

        const grade = gradeTyped(item.answer, given);
        const correct = grade !== 'wrong';
        handleAnswer(item, correct, -1, -1);
      };

      submitBtn?.addEventListener('click', submit);
      input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    }
  }

  function renderChestOutcome(outcome: ChestOutcome) {
    const colorMap: Record<string, string> = {
      gold: 'text-amber-500',
      bonus: 'text-emerald-500',
      swap: 'text-blue-500',
      bad_luck: 'text-red-500',
    };

    container.innerHTML = `
      <div class="space-y-6 max-w-3xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-20 h-20 rounded-full ${outcome.type === 'bad_luck' ? 'bg-red-500/20' : 'bg-amber-500/20'} flex items-center justify-center mx-auto ${colorMap[outcome.type]}">
            <i data-lucide="${outcome.type === 'gold' ? 'treasure' : outcome.type === 'bonus' ? 'sparkles' : outcome.type === 'swap' ? 'shuffle' : 'skull'}" class="w-10 h-10"></i>
          </div>
          <h2 class="text-2xl font-bold ${colorMap[outcome.type]}">${outcome.message}</h2>
          <p class="text-sm text-[var(--color-muted)]">Total Gold: <span class="font-bold text-amber-500">${gold} 🪙</span></p>

          <div class="space-y-2 mt-4 text-left text-sm">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Leaderboard</h3>
            ${[{ name: 'You', gold, isMe: true, avatar: '👤' }, ...opponents.map(o => ({ name: o.name, gold: o.gold ?? 0, isMe: false, avatar: o.avatar }))].sort((a, b) => b.gold - a.gold).map((r, i) => `
              <div class="flex items-center justify-between p-2 rounded-lg ${r.isMe ? 'bg-[var(--color-accent-soft)]' : 'bg-[var(--color-panel)]'}">
                <span class="w-6 text-center">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}</span>
                <span>${r.avatar} ${r.name}</span>
                <span class="font-mono text-amber-500">${r.gold} 🪙</span>
              </div>
            `).join('')}
          </div>

          <button id="continue-btn" class="btn-primary w-full mt-4">Continue</button>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#continue-btn')?.addEventListener('click', nextQuestion);
  }

  function renderQuestionState(correct: boolean, chosenIdx: number, correctIdx: number) {
    const grid = container.querySelector('#choices-grid');
    if (!grid) return;
    grid.querySelectorAll<HTMLElement>('button').forEach((b, idx) => {
      if (idx === correctIdx) {
        b.className = 'card p-4 text-center font-medium bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300';
      } else if (idx === chosenIdx && !correct) {
        b.className = 'card p-4 text-center font-medium bg-red-500/20 border-red-500 text-red-700 dark:text-red-300';
      } else {
        b.className = 'card p-4 text-center font-medium opacity-50 bg-[var(--color-panel)]';
      }
    });
  }

  newRound();
  startTimer();
  renderQuestion();
}
