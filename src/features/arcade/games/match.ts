import { StudySet } from '../../../core/library.js';
import { mastery } from '../../../core/mastery.js';
import { progress } from '../../../core/progress.js';
import { sfx, confetti } from '../../../ui/kit.js';
import { generateMatchGrid, type MatchTile } from '../../arcade/engine.js';
import { createIcons } from '../../../ui/icons.js';
import { media } from '../../../core/media.js';
import { esc } from '../../../core/util.js';

interface MatchState {
  tiles: MatchTile[];
  firstSelected: MatchTile | null;
  moves: number;
  matchesFound: number;
  startTime: number;
  timerInterval: number | null;
  timeElapsed: number;
  bestTime: number;
}

export async function renderMatchGame(container: HTMLElement, set: StudySet, onBack: () => void): Promise<void> {
  let state: MatchState = {
    tiles: [],
    firstSelected: null,
    moves: 0,
    matchesFound: 0,
    startTime: 0,
    timerInterval: null,
    timeElapsed: 0,
    bestTime: progress.moduleGet(`arcade.match.best.${set.id}`, Infinity),
  };

  function resetGame() {
    if (state.timerInterval) clearInterval(state.timerInterval);
    state = {
      tiles: generateMatchGrid(set, Math.min(6, set.items.length)),
      firstSelected: null,
      moves: 0,
      matchesFound: 0,
      startTime: Date.now(),
      timerInterval: null,
      timeElapsed: 0,
      bestTime: state.bestTime,
    };
    state.timerInterval = window.setInterval(() => {
      state.timeElapsed = Math.floor((Date.now() - state.startTime) / 1000);
      updateTimerDisplay();
    }, 1000);
    renderGrid();
  }

  function updateTimerDisplay() {
    const timerEl = container.querySelector('#match-timer');
    if (timerEl) timerEl.textContent = `${state.timeElapsed}s`;
    const bestEl = container.querySelector('#match-best');
    if (bestEl) bestEl.textContent = state.bestTime === Infinity ? '--' : `${state.bestTime}s`;
  }

  function handleTileClick(tile: MatchTile) {
    if (tile.matched || state.firstSelected === tile) return;
    if (state.firstSelected === null) {
      state.firstSelected = tile;
      renderGrid();
      return;
    }

    state.moves++;
    const match = state.firstSelected.itemId === tile.itemId && state.firstSelected.type !== tile.type;

    if (match) {
      state.firstSelected.matched = true;
      tile.matched = true;
      state.matchesFound++;
      sfx.play('correct');
      // Award mastery for the matched item
      const item = set.items.find(i => i.id === state.firstSelected!.itemId);
      if (item) {
        void mastery.record(set.id, item.id, { correct: true });
        progress.answered(true);
      }
    } else {
      sfx.play('wrong');
      progress.answered(false);
      // Penalty: brief flash
      renderGrid();
      setTimeout(() => {
        state.firstSelected = null;
        renderGrid();
      }, 800);
      return;
    }

    state.firstSelected = null;

    if (state.matchesFound === state.tiles.length / 2) {
      winGame();
    } else {
      renderGrid();
    }
  }

  function winGame() {
    if (state.timerInterval) clearInterval(state.timerInterval);
    const finalTime = state.timeElapsed;
    let isNewRecord = false;
    if (finalTime < state.bestTime) {
      state.bestTime = finalTime;
      isNewRecord = true;
      progress.moduleSet(`arcade.match.best.${set.id}`, state.bestTime);
    }

    const xpEarned = Math.min(200, Math.max(50, 300 - finalTime * 2) + state.matchesFound * 15);
    progress.award(xpEarned, 'arcade');
    confetti(80);
    sfx.play('win');

    container.innerHTML = `
      <div class="space-y-6 max-w-xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto text-emerald-500">
            <i data-lucide="check-circle-2" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">Match Complete!</h2>
          <p class="text-sm text-[var(--color-muted)]">Time: <span class="font-bold text-[var(--color-text)]">${finalTime}s</span> | Moves: <span class="font-bold">${state.moves}</span></p>
          ${isNewRecord ? '<div class="badge badge-success py-1.5 px-3 text-sm font-semibold inline-block animate-pulse">🏆 New Best Time!</div>' : ''}
          <div class="badge badge-accent py-1.5 px-3 text-sm font-semibold inline-block">+${Math.round(xpEarned)} XP Awarded</div>

          <div class="pt-4 border-t border-[var(--color-border)] text-left space-y-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Stats</h4>
            <div class="grid grid-cols-2 gap-2 text-sm">
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Time:</b> ${finalTime}s</div>
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Best:</b> ${state.bestTime === Infinity ? '--' : state.bestTime}s</div>
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Moves:</b> ${state.moves}</div>
              <div class="p-2 rounded bg-[var(--color-panel)]"><b>Pairs:</b> ${state.matchesFound}</div>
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
    container.querySelector('#play-again')?.addEventListener('click', resetGame);
    container.querySelector('#back-lobby')?.addEventListener('click', onBack);
  }

  async function renderGrid() {
    const tilesHtml = await Promise.all(state.tiles.map(async (tile) => {
      let content = esc(tile.text);
      if (tile.type === 'prompt') {
        const item = set.items.find(i => i.id === tile.itemId);
        if (item?.imageId) {
          const url = await media.url(item.imageId);
          if (url) content = `<img src="${esc(url)}" alt="" class="w-full h-20 object-cover rounded-md" />`;
        }
      }
      const matched = tile.matched;
      const selected = state.firstSelected === tile;
      return `
        <button data-tile-id="${esc(tile.id)}"
          class="card aspect-square p-3 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer
            ${matched ? 'bg-emerald-500/20 border-emerald-500 cursor-default' : ''}
            ${selected && !matched ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10 ring-2 ring-[var(--color-accent)]' : ''}
            ${matched ? 'opacity-60' : ''}"
          ${matched ? 'disabled' : ''}>
          ${content}
          <span class="text-xs text-[var(--color-muted)] capitalize">${tile.type}</span>
        </button>
      `;
    }));

    container.innerHTML = `
      <div class="space-y-6 max-w-3xl mx-auto animate-fade-in">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <button id="arcade-back" class="btn-ghost btn-sm"><i data-lucide="arrow-left" class="w-4 h-4 mr-1"></i> Exit Game</button>
          <div class="flex items-center gap-4 flex-wrap text-sm">
            <span class="badge" style="background: rgba(34,197,94,0.2); color: #22c55e;" id="match-timer">${state.timeElapsed}s</span>
            <span class="badge badge-accent">Best: <span id="match-best">${state.bestTime === Infinity ? '--' : state.bestTime}s</span></span>
            <span class="badge badge-warning">Moves: ${state.moves}</span>
            <span class="badge badge-success">Pairs: ${state.matchesFound}/${state.tiles.length / 2}</span>
          </div>
        </div>

        <div class="grid grid-cols-4 gap-3" id="match-grid">
          ${tilesHtml.join('')}
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#arcade-back')?.addEventListener('click', onBack);

    container.querySelectorAll<HTMLElement>('[data-tile-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tileId = btn.getAttribute('data-tile-id')!;
        const tile = state.tiles.find(t => t.id === tileId);
        if (tile) handleTileClick(tile);
      });
    });
  }

  resetGame();
}
