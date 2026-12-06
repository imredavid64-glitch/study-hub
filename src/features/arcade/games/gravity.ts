import { StudySet, StudyItem } from '../../../core/library.js';
import { mastery } from '../../../core/mastery.js';
import { progress } from '../../../core/progress.js';
import { gradeTyped } from '../../../core/util.js';
import { sfx, confetti } from '../../../ui/kit.js';
import { createIcons } from '../../../ui/icons.js';

interface FallingItem {
  id: string;
  item: StudyItem;
  y: number; // 0 to 1
  speed: number; // per frame
  answered: boolean;
  input: string;
}

interface GravityState {
  level: number;
  lives: number;
  score: number;
  streak: number;
  items: FallingItem[];
  spawnTimer: number;
  gameLoop: number | null;
  combo: number;
  itemsSpawned: number;
  itemsCorrect: number;
}

const BASE_SPEED = 0.0008;
const SPEED_PER_LEVEL = 0.00015;
const MAX_ITEMS_ON_SCREEN = 5;
const SPAWN_INTERVAL_BASE = 2500;
const SPAWN_INTERVAL_MIN = 800;

export async function renderGravityGame(container: HTMLElement, set: StudySet, onBack: () => void): Promise<void> {
  let state: GravityState = {
    level: 1,
    lives: 3,
    score: 0,
    streak: 0,
    items: [],
    spawnTimer: 0,
    gameLoop: null,
    combo: 0,
    itemsSpawned: 0,
    itemsCorrect: 0,
  };

  const inputBuffer: string[] = [];

  function getSpeed(): number {
    return BASE_SPEED + (state.level - 1) * SPEED_PER_LEVEL;
  }

  function getSpawnInterval(): number {
    return Math.max(SPAWN_INTERVAL_MIN, SPAWN_INTERVAL_BASE - (state.level - 1) * 150);
  }

  function spawnItem() {
    if (state.items.length >= MAX_ITEMS_ON_SCREEN) return;
    const available = set.items.filter(item => !state.items.some(f => f.item.id === item.id));
    if (available.length === 0) return;
    const item = available[Math.floor(Math.random() * available.length)];
    state.items.push({
      id: `fall_${Date.now()}_${Math.random()}`,
      item,
      y: 0,
      speed: getSpeed(),
      answered: false,
      input: '',
    });
    state.itemsSpawned++;
    state.spawnTimer = window.setTimeout(spawnItem, getSpawnInterval());
  }

  function checkAnswer(falling: FallingItem): boolean {
    const grade = gradeTyped(falling.item.answer, falling.input);
    return grade !== 'wrong';
  }

  function handleItemReachedBottom(falling: FallingItem) {
    if (falling.answered) return;
    falling.answered = true;
    state.lives--;
    state.streak = 0;
    state.combo = 0;
    sfx.play('wrong');
    progress.answered(false);

    const item = falling.item;
    void mastery.record(set.id, item.id, { correct: false });

    if (state.lives <= 0) {
      gameOver();
    } else {
      state.items = state.items.filter(f => f.id !== falling.id);
    }
  }

  function handleCorrectAnswer(falling: FallingItem) {
    falling.answered = true;
    const timeBonus = Math.max(0, Math.round((1 - falling.y) * 100));
    const streakBonus = state.streak * 25;
    const comboBonus = state.combo * 15;
    const points = 100 + timeBonus + streakBonus + comboBonus;
    state.score += points;
    state.streak++;
    state.combo++;
    state.itemsCorrect++;
    sfx.play('correct');
    progress.answered(true);

    const item = falling.item;
    void mastery.record(set.id, item.id, { correct: true });

    state.items = state.items.filter(f => f.id !== falling.id);

    if (state.itemsCorrect > 0 && state.itemsCorrect % 10 === 0) {
      levelUp();
    }
  }

  function levelUp() {
    state.level++;
    sfx.play('levelup');
    // Visual feedback
    const levelEl = container.querySelector('#gravity-level');
    if (levelEl) {
      levelEl.classList.add('animate-pulse');
      setTimeout(() => levelEl.classList.remove('animate-pulse'), 500);
    }
  }

  function gameOver() {
    if (state.gameLoop) cancelAnimationFrame(state.gameLoop);
    if (state.spawnTimer) clearTimeout(state.spawnTimer);
    state.items = [];

    const xpEarned = Math.min(300, state.score / 10 + state.itemsCorrect * 20);
    progress.award(xpEarned, 'arcade');
    confetti(80);
    sfx.play('win');

    container.innerHTML = `
      <div class="space-y-6 max-w-xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center mx-auto text-red-500">
            <i data-lucide="gamepad-2" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">Gravity Overload!</h2>
          <p class="text-sm text-[var(--color-muted)]">Final Score: <span class="font-bold text-[var(--color-text)]">${state.score}</span> | Level Reached: <span class="font-bold">${state.level}</span></p>
          <p class="text-sm text-[var(--color-muted)]">Correct: ${state.itemsCorrect} / ${state.itemsSpawned} | Best Streak: ${state.streak}</p>
          <div class="badge badge-success py-1.5 px-3 text-sm font-semibold inline-block">+${Math.round(xpEarned)} XP Awarded</div>

          <div class="pt-4 border-t border-[var(--color-border)] text-left space-y-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Stats</h4>
            <div class="grid grid-cols-2 gap-2 text-sm">
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Level:</b> ${state.level}</div>
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Items Cleared:</b> ${state.itemsCorrect}</div>
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Max Combo:</b> ${state.combo}</div>
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Accuracy:</b> ${state.itemsSpawned > 0 ? Math.round((state.itemsCorrect / state.itemsSpawned) * 100) : 0}%</div>
            </div>
          </div>

          <div class="flex gap-3 pt-4">
            <button id="play-again" class="btn-primary flex-1"><i data-lucide="rotate-cw" class="w-4 h-4 mr-1"></i> Play Again</button>
            <button id="back-lobby" class="btn-secondary flex-1"><i data-lucide="home" class="w-4 h-4 mr-1"></i> Arcade Home</button>
          </div>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#play-again')?.addEventListener('click', () => {
      state = {
        level: 1,
        lives: 3,
        score: 0,
        streak: 0,
        items: [],
        spawnTimer: 0,
        gameLoop: null,
        combo: 0,
        itemsSpawned: 0,
        itemsCorrect: 0,
      };
      startGame();
    });
    container.querySelector('#back-lobby')?.addEventListener('click', onBack);
  }

  function render() {
    const canvas = container.querySelector('#gravity-canvas') as HTMLCanvasElement;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Draw ground line
    const groundY = canvas.height * 0.95;
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-border').trim() || '#e5e7eb';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(canvas.width, groundY);
    ctx.stroke();

    // Draw falling items
    for (const falling of state.items) {
      const y = falling.y * canvas.height * 0.9;
      const x = canvas.width / 2;

      // Item box
      const boxWidth = Math.min(300, canvas.width - 40);
      const boxHeight = 80;
      const boxX = x - boxWidth / 2;
      const boxY = y - boxHeight / 2;

      // Background
      ctx.fillStyle = falling.answered ? 'rgba(34, 197, 94, 0.3)' : 'rgba(15, 118, 110, 0.95)';
      ctx.fillRect(boxX, boxY, boxWidth, boxHeight);

      // Border
      ctx.strokeStyle = falling.answered ? '#22c55e' : getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim() || '#0f766e';
      ctx.lineWidth = 2;
      ctx.strokeRect(boxX, boxY, boxWidth, boxHeight);

      // Prompt text
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 16px "Space Grotesk", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(falling.item.prompt, x, y - 8);

      // Input text
      if (falling.input) {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.font = '14px monospace';
        ctx.fillText(falling.input, x, y + 12);
      }

      // Progress bar under item
      if (!falling.answered) {
        const progressWidth = boxWidth * falling.y;
        ctx.fillStyle = 'rgba(239, 68, 68, 0.6)';
        ctx.fillRect(boxX, boxY + boxHeight + 4, progressWidth, 4);
      }
    }
  }

  function gameLoop() {
    // Update positions
    for (const falling of state.items) {
      if (!falling.answered) {
        falling.y += falling.speed;
        if (falling.y >= 1) {
          handleItemReachedBottom(falling);
        }
      }
    }

    // Check input buffer against items
    if (inputBuffer.length > 0) {
      for (const falling of state.items) {
        if (!falling.answered && checkAnswer(falling)) {
          falling.answered = true;
          inputBuffer.length = 0; // Clear buffer on correct
          handleCorrectAnswer(falling);
          break;
        }
      }
    }

    render();
    state.gameLoop = requestAnimationFrame(gameLoop);
  }

  function startGame() {
    state.spawnTimer = window.setTimeout(spawnItem, 1000);
    gameLoop();
    renderHUD();
  }

  function renderHUD() {
    container.innerHTML = `
      <div class="space-y-4 max-w-2xl mx-auto animate-fade-in">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <button id="arcade-back" class="btn-ghost btn-sm"><i data-lucide="arrow-left" class="w-4 h-4 mr-1"></i> Exit Game</button>
          <div class="flex items-center gap-4 flex-wrap text-sm">
            <span class="badge" style="background: rgba(245,158,11,0.2); color: #f59e0b;" id="gravity-level">Level ${state.level}</span>
            <span class="badge badge-danger">❤️ ${state.lives}</span>
            <span class="badge badge-accent">Score: ${state.score}</span>
            <span class="badge badge-success">Streak: ${state.streak}🔥</span>
          </div>
        </div>

        <div class="relative" style="aspect-ratio: 4/3; max-height: 60vh;">
          <canvas id="gravity-canvas" class="w-full h-full rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]" aria-label="Gravity game area"></canvas>
        </div>

        <div class="card p-4 text-center">
          <p class="text-sm text-[var(--color-muted)] mb-2">Type the answer before it hits the ground!</p>
          <input type="text" id="gravity-input" class="w-full max-w-md mx-auto px-4 py-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-lg text-center focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" autocomplete="off" spellcheck="false" placeholder="Answer appears here as you type..." />
          <p class="text-xs text-[var(--color-muted)] mt-2">Press Enter to submit. Backspace to edit.</p>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#arcade-back')?.addEventListener('click', () => {
      if (state.gameLoop) cancelAnimationFrame(state.gameLoop);
      if (state.spawnTimer) clearTimeout(state.spawnTimer);
      onBack();
    });

    const input = container.querySelector('#gravity-input') as HTMLInputElement;
    input?.focus();

    input?.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      const val = target.value;
      // Update the first unanswered item's input
      for (const falling of state.items) {
        if (!falling.answered) {
          falling.input = val;
          break;
        }
      }
    });

    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const val = input.value.trim();
        if (!val) return;
        // Check against all unanswered items
        for (const falling of state.items) {
          if (!falling.answered) {
            const grade = gradeTyped(falling.item.answer, val);
            if (grade !== 'wrong') {
              falling.answered = true;
              input.value = '';
              handleCorrectAnswer(falling);
              break;
            }
          }
        }
        // If no match, just clear input
        if (state.items.every(f => f.answered || f.input !== val)) {
          input.value = '';
          for (const f of state.items) if (!f.answered) f.input = '';
        }
      } else if (e.key === 'Backspace') {
        // Handled by input event
      }
    });
  }

  startGame();
}
