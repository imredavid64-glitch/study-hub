import { library, type StudySet, contentInfo } from '../../core/library.js';
import { SetPicker, pageHeader, openDialog } from '../../ui/kit.js';
import { router } from '../../core/router.js';
import { createIcons } from '../../ui/icons.js';
import { esc } from '../../core/util.js';
import { renderSpeedQuiz } from './games/speed-quiz.js';
import { renderGoldQuest } from './games/gold-quest.js';
import { renderMatchGame } from './games/match.js';
import { renderGravityGame } from './games/gravity.js';
import { renderClassroomGame, renderPassAndPlay } from './games/classroom.js';

interface GameDefinition {
  id: string;
  name: string;
  icon: string;
  description: string;
  minItems: number;
  render: (container: HTMLElement, set: StudySet, onBack: () => void, settings?: any) => Promise<void>;
  settingsComponent?: (container: HTMLElement, onConfirm: (settings: any) => void) => void;
}

function renderGoldQuestSettings(container: HTMLElement, onConfirm: (settings: any) => void) {
  container.innerHTML = `
    <div class="space-y-4">
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="block"><span class="text-sm text-[var(--color-muted)]">Target Gold</span>
          <input type="number" id="target-gold" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" value="3000" min="500" max="10000" step="500" /></label>
        <label class="block"><span class="text-sm text-[var(--color-muted)]">Time Limit (seconds, 0 = none)</span>
          <input type="number" id="time-limit" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" value="120" min="0" max="600" step="30" /></label>
        <label class="block"><span class="text-sm text-[var(--color-muted)]">Questions per Round</span>
          <input type="number" id="questions-per-round" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" value="8" min="3" max="20" /></label>
      </div>
      <div class="flex justify-end gap-2 pt-4">
        <button id="cancel-settings" class="btn-secondary">Cancel</button>
        <button id="confirm-settings" class="btn-primary">Start Game</button>
      </div>
    </div>
  `;
  createIcons();
  container.querySelector('#confirm-settings')?.addEventListener('click', () => {
    const settings = {
      targetGold: parseInt((container.querySelector('#target-gold') as HTMLInputElement).value),
      timeLimit: parseInt((container.querySelector('#time-limit') as HTMLInputElement).value),
      questionsPerRound: parseInt((container.querySelector('#questions-per-round') as HTMLInputElement).value),
    };
    onConfirm(settings);
  });
  container.querySelector('#cancel-settings')?.addEventListener('click', () => {
    // The outer function will handle resetting selectedGame
  });
}

function renderClassroomSettings(container: HTMLElement, onConfirm: (settings: any) => void) {
  container.innerHTML = `
    <div class="space-y-4">
      <h4 class="font-semibold text-[var(--color-text)] mb-2">Classroom Settings</h4>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="block"><span class="text-sm text-[var(--color-muted)]">Time per Question (seconds)</span>
          <input type="number" id="time-per-q" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" value="20" min="10" max="120" step="5" /></label>
        <label class="block"><span class="text-sm text-[var(--color-muted)]">Questions per Game</span>
          <input type="number" id="questions-per-game" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" value="8" min="3" max="20" /></label>
      </div>
      <div class="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-sm text-amber-800 dark:text-amber-200">
        <p><b>Note:</b> Multiplayer works via BroadcastChannel — only between tabs/windows in the <b>same browser profile</b>. For cross-device play, a server is needed.</p>
      </div>
      <div class="flex justify-end gap-2 pt-4">
        <button id="cancel-settings" class="btn-secondary">Cancel</button>
        <button id="confirm-settings" class="btn-primary">Enter Lobby</button>
      </div>
    </div>
  `;
  createIcons();
  container.querySelector('#confirm-settings')?.addEventListener('click', () => {
    const settings = {
      timePerQuestion: parseInt((container.querySelector('#time-per-q') as HTMLInputElement).value),
      questionsPerGame: parseInt((container.querySelector('#questions-per-game') as HTMLInputElement).value),
    };
    onConfirm(settings);
  });
  container.querySelector('#cancel-settings')?.addEventListener('click', () => {
    // The outer function will handle resetting selectedGame
  });
}

const GAMES: GameDefinition[] = [
  {
    id: 'speed-quiz',
    name: 'Speed Quiz',
    icon: 'zap',
    description: 'Timed multiple choice with live scoreboard and simulated classmates',
    minItems: 3,
    render: renderSpeedQuiz,
  },
  {
    id: 'gold-quest',
    name: 'Gold Quest',
    icon: 'treasure',
    description: 'Answer questions to open chests — gold, bonuses, swaps, or traps!',
    minItems: 3,
    render: renderGoldQuest,
    settingsComponent: renderGoldQuestSettings,
  },
  {
    id: 'match',
    name: 'Match',
    icon: 'shuffle',
    description: 'Match prompts to answers in a timed grid — beat your best time',
    minItems: 4,
    render: renderMatchGame,
  },
  {
    id: 'gravity',
    name: 'Gravity',
    icon: 'move-down',
    description: 'Type answers before prompts fall — levels speed up, combos multiply score',
    minItems: 3,
    render: renderGravityGame,
  },
  {
    id: 'classroom',
    name: 'Classroom',
    icon: 'users',
    description: 'Live multiplayer across tabs (same browser) — host a room with a 6-digit PIN',
    minItems: 3,
    render: renderClassroomGame,
    settingsComponent: renderClassroomSettings,
  },
  {
    id: 'pass-and-play',
    name: 'Pass & Play',
    icon: 'user-round-cog',
    description: 'Hot-seat team mode — pass the device, take turns answering',
    minItems: 3,
    render: renderPassAndPlay,
  },
];

export function arcadeFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in h-full';
  container.id = 'arcade-feature';

  // Check for set parameter from router
  const params = router.getCurrentParams();
  const preselectedSetId = params.set;

  let selectedSet: StudySet | null = null;
  let selectedGame: GameDefinition | null = null;

  function render() {
    if (!selectedSet) {
      renderSetPicker();
    } else if (!selectedGame) {
      renderGamePicker();
    } else {
      renderGameView();
    }
  }

  async function renderSetPicker() {
    const minItems = selectedGame?.minItems ?? 3;

    container.innerHTML = `
      ${pageHeader('Arcade', 'Study games that level up your mastery and XP', '')}
      <div id="set-picker"></div>
    `;

    const picker = SetPicker({
      title: 'Choose a study set to play with',
      minItems,
      onPick: (set) => {
        selectedSet = set;
        render();
      },
    });

    const pickerContainer = container.querySelector('#set-picker')!;
    pickerContainer.appendChild(picker);
    createIcons();
  }

  function renderGamePicker() {
    if (!selectedSet) return;

    const info = contentInfo(selectedSet.type);

    container.innerHTML = `
      ${pageHeader('Arcade', '', `
        <button id="change-set-btn" class="btn-ghost btn-sm"><i data-lucide="rotate-ccw" class="w-4 h-4 mr-1"></i> Change Set</button>
      `)}
      <div class="card p-4 mb-6">
        <div class="flex items-center gap-4">
          <div class="w-12 h-12 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0">
            <i data-lucide="${info.icon}" class="w-6 h-6 text-[var(--color-accent)]"></i>
          </div>
          <div class="min-w-0">
            <div class="font-semibold text-[var(--color-text)] truncate">${esc(selectedSet.title)}</div>
            <div class="text-sm text-[var(--color-muted)]">${selectedSet.items.length} items · ${esc(info.label)}</div>
          </div>
        </div>
      </div>

      <h3 class="text-lg font-semibold text-[var(--color-text)] mb-3">Choose a Game</h3>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" id="game-grid">
        ${GAMES.filter(g => selectedSet!.items.length >= g.minItems).map(game => `
          <button data-game="${game.id}" class="card p-5 text-left hover:border-[var(--color-accent)] transition-colors group">
            <div class="flex items-start gap-4">
              <div class="w-12 h-12 rounded-xl bg-[var(--color-accent)]/10 flex items-center justify-center shrink-0 group-hover:bg-[var(--color-accent)]/20 transition-colors">
                <i data-lucide="${game.icon}" class="w-6 h-6 text-[var(--color-accent)]"></i>
              </div>
              <div class="min-w-0 flex-1">
                <h4 class="font-semibold text-[var(--color-text)] group-hover:text-[var(--color-accent)] transition-colors">${esc(game.name)}</h4>
                <p class="text-sm text-[var(--color-muted)] mt-1 line-clamp-2">${esc(game.description)}</p>
                <div class="flex items-center gap-2 mt-2 text-xs text-[var(--color-muted)]">
                  <span class="badge badge-ghost">${game.minItems}+ items</span>
                </div>
              </div>
            </div>
          </button>
        `).join('')}
      </div>
      ${GAMES.some(g => selectedSet!.items.length < g.minItems) ? `
        <p class="text-xs text-[var(--color-muted)] text-center mt-4">
          Some games hidden — need more items in this set.
        </p>
      ` : ''}
    `;

    createIcons();

    container.querySelector('#change-set-btn')?.addEventListener('click', () => {
      selectedSet = null;
      selectedGame = null;
      render();
    });

    container.querySelectorAll<HTMLElement>('[data-game]').forEach(btn => {
      btn.addEventListener('click', () => {
        const gameId = btn.getAttribute('data-game')!;
        selectedGame = GAMES.find(g => g.id === gameId)!;
        if (selectedGame?.settingsComponent) {
          showSettingsModal(selectedGame);
        } else {
          renderGameView();
        }
      });
    });
  }

  function showSettingsModal(game: GameDefinition) {
    const d = openDialog(`${game.name} Settings`, { wide: true });
    game.settingsComponent!(d.body, (settings) => {
      d.close();
      renderGameView(settings);
    });
  }

  function renderGameView(settings?: any) {
    if (!selectedSet || !selectedGame) return;

    // Show loading state first
    container.innerHTML = `
      ${pageHeader(selectedGame.name, '', `
        <button id="back-to-games" class="btn-ghost btn-sm"><i data-lucide="arrow-left" class="w-4 h-4 mr-1"></i> Back</button>
      `)}
      <div id="game-container" class="flex-1 min-h-[500px]"></div>
    `;

    const gameContainer = container.querySelector('#game-container') as HTMLElement;
    gameContainer.innerHTML = '<div class="flex items-center justify-center h-64"><div class="animate-spin rounded-full h-12 w-12 border-4 border-[var(--color-accent)] border-t-transparent"></div></div>';

    // Run the game
    selectedGame.render(gameContainer, selectedSet, () => {
      selectedGame = null;
      render();
    }, settings);

    container.querySelector('#back-to-games')?.addEventListener('click', () => {
      selectedGame = null;
      render();
    });

    createIcons();
  }

  // Initial render
  if (preselectedSetId) {
    library.get(preselectedSetId).then(set => {
      if (set) {
        selectedSet = set;
        render();
      } else {
        render();
      }
    });
  } else {
    render();
  }

  return container;
}
