import { StudySet, StudyItem, buildChoices } from '../../../core/library.js';
import { mastery } from '../../../core/mastery.js';
import { progress } from '../../../core/progress.js';
import { sfx, confetti, openDialog } from '../../../ui/kit.js';
import { calculateSpeedQuizScore, createSimulatedOpponents, simulateOpponentAnswer, type SimulatedOpponent } from '../../arcade/engine.js';
import { createIcons } from '../../../ui/icons.js';

export async function renderSpeedQuiz(container: HTMLElement, set: StudySet, onBack: () => void): Promise<void> {
  let currentIndex = 0;
  let score = 0;
  let streak = 0;
  let correctCount = 0;
  let timerInterval: number | null = null;
  const timePerQ = 15;
  let timeLeft = timePerQ;
  let answered = false;
  let misses: StudyItem[] = [];

  const opponents: SimulatedOpponent[] = createSimulatedOpponents();

  function startTimer() {
    timeLeft = timePerQ;
    answered = false;

    // Trigger opponent thought simulation
    opponents.forEach(opp => {
      setTimeout(() => {
        if (currentIndex < set.items.length && !answered && timerInterval) {
          const res = simulateOpponentAnswer(opp, true);
          if (res.correct) {
            opp.score += res.points;
            opp.streak++;
          } else {
            opp.streak = 0;
          }
        }
      }, 1500 + Math.random() * 2000);
    });

    timerInterval = window.setInterval(() => {
      timeLeft--;
      const timerEl = container.querySelector('#speed-timer');
      const barEl = container.querySelector('#speed-bar') as HTMLElement;
      if (timerEl) timerEl.textContent = `${timeLeft}s`;
      if (barEl) barEl.style.width = `${(timeLeft / timePerQ) * 100}%`;
      if (timeLeft <= 3 && timeLeft > 0) sfx.play('tick');

      if (timeLeft <= 0) {
        clearInterval(timerInterval!);
        handleTimeout();
      }
    }, 1000);
  }

  function handleTimeout() {
    if (answered) return;
    answered = true;
    const item = set.items[currentIndex];
    misses.push(item);
    streak = 0;
    sfx.play('wrong');
    void mastery.record(set.id, item.id, { correct: false });
    progress.answered(false);

    renderQuestionState(false, -1, -1);
    setTimeout(nextQuestion, 2000);
  }

  function nextQuestion() {
    if (timerInterval) clearInterval(timerInterval);
    currentIndex++;
    if (currentIndex >= set.items.length || currentIndex >= 10) {
      renderPodium();
    } else {
      renderGame();
      startTimer();
    }
  }

  function renderGame() {
    const item = set.items[currentIndex];
    const choices = buildChoices(set, item, 4);

    container.innerHTML = `
      <div class="space-y-6 max-w-3xl mx-auto animate-fade-in">
        <div class="flex items-center justify-between">
          <button id="arcade-back" class="btn-ghost btn-sm"><i data-lucide="arrow-left" class="w-4 h-4 mr-1"></i> Exit Game</button>
          <div class="text-sm font-medium text-[var(--color-muted)]">Question ${currentIndex + 1} of ${Math.min(set.items.length, 10)}</div>
          <div class="flex items-center gap-4">
            <span class="badge badge-accent">Score: ${score}</span>
            <span class="badge badge-success">Streak: ${streak}🔥</span>
          </div>
        </div>

        <div class="w-full bg-[var(--color-border)] h-2 rounded-full overflow-hidden">
          <div id="speed-bar" class="bg-[var(--color-accent)] h-full transition-all duration-1000" style="width: 100%"></div>
        </div>

        <div class="card p-6 space-y-6 text-center">
          <div class="flex justify-between items-center text-xs text-[var(--color-muted)]">
            <span class="font-mono" id="speed-timer">${timeLeft}s</span>
            <span>Speed Quiz</span>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">${item.prompt}</h2>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3" id="choices-grid">
            ${choices.options.map((opt, idx) => `
              <button data-option="${idx}" class="card p-4 text-center font-medium hover:border-[var(--color-accent)] transition-all cursor-pointer bg-[var(--color-panel)] text-[var(--color-text)]">
                ${opt}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="card p-4">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)] mb-3">Live Class Leaderboard</h3>
          <div class="space-y-2">
            <div class="flex items-center justify-between p-2 rounded-lg bg-[var(--color-accent)]/10 text-xs font-semibold">
              <span>👤 You</span>
              <span>${score} pts (Streak ${streak})</span>
            </div>
            ${opponents.map(opp => `
              <div class="flex items-center justify-between p-2 rounded-lg bg-[var(--color-panel)] text-xs">
                <span>${opp.avatar} ${opp.name}</span>
                <span>${opp.score} pts</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#arcade-back')?.addEventListener('click', onBack);

    container.querySelectorAll<HTMLElement>('[data-option]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (answered) return;
        answered = true;
        if (timerInterval) clearInterval(timerInterval);

        const idx = parseInt(btn.getAttribute('data-option')!);
        const correct = idx === choices.correctIndex;

        if (correct) {
          const res = calculateSpeedQuizScore({ correct: true, timeRemaining: timeLeft, maxTime: timePerQ, streak });
          score += res.points;
          streak++;
          correctCount++;
          sfx.play('correct');
          void mastery.record(set.id, item.id, { correct: true });
          progress.answered(true);
        } else {
          streak = 0;
          misses.push(item);
          sfx.play('wrong');
          void mastery.record(set.id, item.id, { correct: false });
          progress.answered(false);
        }

        renderQuestionState(correct, idx, choices.correctIndex);
        setTimeout(nextQuestion, 1500);
      });
    });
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

  function renderPodium() {
    if (timerInterval) clearInterval(timerInterval);
    confetti(100);
    sfx.play('win');

    const xpEarned = Math.min(250, score / 5 + correctCount * 15);
    progress.award(xpEarned, 'arcade');

    const allRivals = [{ name: 'You', score, avatar: '👤', isMe: true }, ...opponents.map(o => ({ name: o.name, score: o.score, avatar: o.avatar, isMe: false }))].sort((a, b) => b.score - a.score);
    const myRank = allRivals.findIndex(r => r.isMe) + 1;

    container.innerHTML = `
      <div class="space-y-6 max-w-xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full bg-[var(--color-accent-soft)] flex items-center justify-center mx-auto text-[var(--color-accent)]">
            <i data-lucide="trophy" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">Speed Quiz Complete!</h2>
          <p class="text-sm text-[var(--color-muted)]">You finished rank <span class="font-bold text-[var(--color-accent)]">#${myRank}</span> with <span class="font-bold text-[var(--color-text)]">${score} points</span>!</p>
          <div class="badge badge-success py-1.5 px-3 text-sm font-semibold inline-block">+${Math.round(xpEarned)} XP Awarded</div>

          <div class="space-y-2 mt-4 text-left">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Podium Results</h3>
            ${allRivals.map((r, i) => `
              <div class="flex items-center justify-between p-3 rounded-xl ${r.isMe ? 'bg-[var(--color-accent-soft)] border border-[var(--color-accent)] font-bold' : 'bg-[var(--color-panel)]'}">
                <div class="flex items-center gap-3">
                  <span class="w-6 text-center">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}</span>
                  <span>${r.avatar} ${r.name}</span>
                </div>
                <span>${r.score} pts</span>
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
      currentIndex = 0;
      score = 0;
      streak = 0;
      correctCount = 0;
      misses = [];
      renderGame();
      startTimer();
    });
    container.querySelector('#back-lobby')?.addEventListener('click', onBack);

    container.querySelector('#save-misses-btn')?.addEventListener('click', async () => {
      const { library } = await import('../../../core/library.js');
      await library.create({
        title: `${set.title} (Speed Quiz Misses)`,
        type: set.type,
        items: misses,
        source: 'manual',
      });
      openDialog('Success', {}).body.innerHTML = '<p class="text-sm">Created new set from missed items!</p>';
    });
  }

  renderGame();
  startTimer();
}
