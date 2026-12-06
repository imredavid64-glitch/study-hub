import { state } from '../../core/state.js';
import { questionBank } from '../../services/questionBank.js';
import { Input, Select } from '../../ui/components/Input.js';
import { toastSuccess, toastError, toastInfo } from '../../ui/components/Toast.js';
import { createIcons } from '../../ui/icons.js';
import type { QuizQuestion, GameMode, GamePhase, QuizGamePlayer } from '../../core/types.js';

interface GameState {
  gameId: string;
  hostId: string;
  mode: GameMode;
  phase: GamePhase;
  questions: QuizQuestion[];
  currentQuestionIndex: number;
  timePerQuestion: number;
  players: QuizGamePlayer[];
  startedAt: number;
  questionStartTime: number;
  gameCode: string;
  settings: QuizGameSettings;
}

interface QuizGameSettings {
  questionCount: number;
  timePerQuestion: number;
  visibility: 'public' | 'private';
  allowLateJoin: boolean;
  showExplanations: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}

let currentGame: GameState | null = null;
let questionTimerInterval: number | null = null;
let localPlayerId: string = '';

export function quizGameFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in';
  container.id = 'quiz-game-feature';

  localPlayerId = state.getState().user?.id || 'local-user';

  container.innerHTML = `
    <div id="quiz-game-tabs"></div>
    <div id="lobby-panel"></div>
    <div id="create-game-panel" class="hidden"></div>
    <div id="join-game-panel" class="hidden"></div>
    <div id="game-panel" class="hidden"></div>
  `;

  const lobbyPanel = container.querySelector('#lobby-panel') as HTMLDivElement;
  const createGamePanel = container.querySelector('#create-game-panel') as HTMLDivElement;
  const joinGamePanel = container.querySelector('#join-game-panel') as HTMLDivElement;
  const gamePanel = container.querySelector('#game-panel') as HTMLDivElement;

  function switchPanel(tab: string): void {
    lobbyPanel.classList.toggle('hidden', tab !== 'lobby');
    createGamePanel.classList.toggle('hidden', tab !== 'create');
    joinGamePanel.classList.toggle('hidden', tab !== 'join');
    gamePanel.classList.toggle('hidden', tab !== 'game');

    if (tab === 'lobby') renderLobbyPanel();
    if (tab === 'create') renderCreateGamePanel();
    if (tab === 'join') renderJoinGamePanel();
    if (tab === 'game') renderGamePanel();
  }

  function renderLobbyPanel(): void {
    const { groups } = state.getState();
    const userGames = groups.filter(g => g.memberIds.includes(localPlayerId));

    lobbyPanel.innerHTML = `
      <div class="space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-xl font-bold text-[var(--color-text)]">Your Games</h2>
            <p class="text-[var(--color-muted)]">Active and recent quiz games</p>
          </div>
        </div>

        ${userGames.length > 0 ? `
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            ${userGames.map(g => `
              <div class="card p-5 relative group cursor-pointer" data-game-id="${g.id}">
                <div class="flex items-center justify-between mb-3">
                  <div class="w-10 h-10 rounded-xl bg-[var(--color-accent)]/10 flex items-center justify-center text-[var(--color-accent)] font-bold text-lg">
                    ${g.name.charAt(0)}
                  </div>
                  <span class="px-2 py-1 rounded text-xs font-medium ${g.isPublic ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-700'}">
                    ${g.isPublic ? 'Public' : 'Private'}
                  </span>
                </div>
                <h3 class="font-bold text-[var(--color-text)] text-base mb-1">${g.name}</h3>
                <p class="text-xs text-[var(--color-muted)] mb-3">${g.memberIds.length} members</p>
                <div class="flex gap-2">
                  <button class="btn-primary flex-1 text-sm" data-join="${g.id}">Join</button>
                  <button class="btn-ghost flex-1 text-sm" data-leave="${g.id}">Leave</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="card p-8 text-center">
            <div class="flex items-center justify-center w-16 h-16 rounded-full bg-[var(--color-accent)]/10 text-[var(--color-accent)] mx-auto mb-4">
              <i data-lucide="gamepad-2" class="w-8 h-8"></i>
            </div>
            <h3 class="font-bold text-[var(--color-text)]">No games yet</h3>
            <p class="text-xs text-[var(--color-muted)] mb-4">Create a game or join one with a code</p>
            <button id="lobby-create-btn" class="btn-primary" data-lucide="plus">Create Game</button>
          </div>
        `}

        <div class="card p-5 mt-6">
          <div class="card-header pb-2">
            <div class="card-title">Join a Game</div>
            <div class="card-description">Enter a game code to join a live quiz</div>
          </div>
          <div class="card-content space-y-4">
            <div class="flex gap-2">
              <input type="text" id="join-code-input" placeholder="Enter game code (e.g., ABC123)" class="flex-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] text-center text-xl tracking-widest uppercase" maxlength="6" />
              <button id="join-game-btn" class="btn-primary px-6" data-lucide="log-in">Join</button>
            </div>
          </div>
        </div>
      </div>
    `;

    lobbyPanel.querySelectorAll<HTMLElement>('[data-join]').forEach(btn => {
      btn.addEventListener('click', () => joinGame(btn.getAttribute('data-join')!));
    });
    lobbyPanel.querySelectorAll<HTMLElement>('[data-leave]').forEach(btn => {
      btn.addEventListener('click', () => leaveGame());
    });
    lobbyPanel.querySelector('#lobby-create-btn')?.addEventListener('click', () => {
      switchPanel('create');
    });
    lobbyPanel.querySelector('#join-game-btn')?.addEventListener('click', () => {
      const input = lobbyPanel.querySelector('#join-code-input') as HTMLInputElement;
      const code = input.value.trim().toUpperCase();
      if (!code) {
        toastError('Enter a game code');
        return;
      }
      joinGameByCode(code);
      input.value = '';
    });

    createIcons();
  }

  function renderCreateGamePanel(): void {
    const settings: QuizGameSettings = {
      questionCount: 10,
      timePerQuestion: 30,
      visibility: 'public',
      allowLateJoin: true,
      showExplanations: true,
      shuffleQuestions: true,
      shuffleOptions: true,
    };

    createGamePanel.innerHTML = `
      <div class="space-y-6 max-w-2xl">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-xl font-bold text-[var(--color-text)]">Create New Game</h2>
            <p class="text-[var(--color-muted)]">Set up a new quiz game for your friends or class</p>
          </div>
        </div>

        <div class="card p-6 space-y-6">
          <div class="card-header pb-2">
            <div class="card-title">Game Settings</div>
            <div class="card-description">Configure your quiz game</div>
          </div>
          <form id="create-game-form" class="space-y-5">
            <div class="grid gap-4 sm:grid-cols-2">
              ${Input({ label: 'Game Name', placeholder: 'e.g., Calculus Battle', required: true, id: 'game-name' })}
              ${Select({ label: 'Subject', options: [
                { value: 'Mathematics', label: 'Mathematics' },
                { value: 'Physics', label: 'Physics' },
                { value: 'Chemistry', label: 'Chemistry' },
                { value: 'Biology', label: 'Biology' },
                { value: 'Computer Science', label: 'Computer Science' },
                { value: 'History', label: 'History' },
                { value: 'Literature', label: 'Literature' },
                { value: 'General', label: 'General Knowledge' },
              ], required: true, id: 'game-subject' })}
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              ${Select({ label: 'Game Mode', options: [
                { value: 'classic', label: 'Classic - Self-paced, score based' },
                { value: 'lightning', label: 'Lightning - Timed, streak bonuses' },
                { value: 'team', label: 'Team - Group vs group competition' },
                { value: 'battle-royale', label: 'Battle Royale - Elimination style' },
                { value: 'speed-round', label: 'Speed Round - Fastest correct wins' },
              ], required: true, id: 'game-mode' })}
              ${Select({ label: 'Question Count', options: [
                { value: '5', label: '5 Questions' },
                { value: '10', label: '10 Questions' },
                { value: '15', label: '15 Questions' },
                { value: '20', label: '20 Questions' },
              ], required: true, id: 'question-count', value: settings.questionCount.toString() })}
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              ${Input({ label: 'Time per Question (seconds)', type: 'number', min: '10', max: '120', value: settings.timePerQuestion.toString(), required: true, id: 'time-per-question' })}
              ${Select({ label: 'Visibility', options: [
                { value: 'public', label: 'Public - Anyone with code can join' },
                { value: 'private', label: 'Private - Invite only' },
              ], required: true, id: 'game-visibility', value: settings.visibility })}
            </div>
            <div class="flex items-center gap-2">
              <input type="checkbox" id="allow-late-join" class="accent-[var(--color-accent)]" checked />
              <label for="allow-late-join" class="text-sm text-[var(--color-text)]">Allow late join</label>
            </div>
            <div class="flex items-center gap-2">
              <input type="checkbox" id="show-explanations" class="accent-[var(--color-accent)]" checked />
              <label for="show-explanations" class="text-sm text-[var(--color-text)]">Show explanations after each question</label>
            </div>
            <div class="flex items-center gap-2">
              <input type="checkbox" id="shuffle-questions" class="accent-[var(--color-accent)]" checked />
              <label for="shuffle-questions" class="text-sm text-[var(--color-text)]">Shuffle question order</label>
            </div>
            <div class="flex items-center gap-2">
              <input type="checkbox" id="shuffle-options" class="accent-[var(--color-accent)]" checked />
              <label for="shuffle-options" class="text-sm text-[var(--color-text)]">Shuffle answer options</label>
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" id="cancel-create-btn" class="btn-secondary">Cancel</button>
              <button type="submit" class="btn-primary" data-lucide="gamepad-2">Create Game</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const form = createGamePanel.querySelector('#create-game-form') as HTMLFormElement;
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = (form.querySelector('#game-name') as HTMLInputElement).value.trim();
      const subject = (form.querySelector('#game-subject') as HTMLSelectElement).value;
      const mode = (form.querySelector('#game-mode') as HTMLSelectElement).value as GameMode;
      const questionCount = parseInt((form.querySelector('#question-count') as HTMLSelectElement).value);
      const timePerQuestion = parseInt((form.querySelector('#time-per-question') as HTMLInputElement).value);
      const visibility = (form.querySelector('#game-visibility') as HTMLSelectElement).value as 'public' | 'private';
      const allowLateJoin = (form.querySelector('#allow-late-join') as HTMLInputElement).checked;
      const showExplanations = (form.querySelector('#show-explanations') as HTMLInputElement).checked;
      const shuffleQuestions = (form.querySelector('#shuffle-questions') as HTMLInputElement).checked;
      const shuffleOptions = (form.querySelector('#shuffle-options') as HTMLInputElement).checked;

      if (!name) {
        toastError('Enter a game name');
        return;
      }

      try {
        const questions = await questionBank.getQuestions({ subject, limit: questionCount });
        if (questions.length === 0) {
          toastError('No questions available for this subject. Try another or import from question bank.');
          return;
        }

        const gameId = 'game-' + Date.now();
        const gameCode = generateGameCode();

        const gameState: GameState = {
          gameId,
          hostId: localPlayerId,
          mode,
          phase: 'lobby',
          questions: questions.slice(0, questionCount),
          currentQuestionIndex: 0,
          timePerQuestion,
          players: [{
            id: localPlayerId,
            name: state.getState().user?.name || 'Host',
            score: 0,
            streak: 0,
            isHost: true,
            isEliminated: false,
            answers: [],
          }],
          startedAt: 0,
          questionStartTime: 0,
          gameCode,
          settings: {
            questionCount,
            timePerQuestion,
            visibility,
            allowLateJoin,
            showExplanations,
            shuffleQuestions,
            shuffleOptions,
          },
        };

        currentGame = gameState;

        toastSuccess('Game created! Code: ' + gameCode);
        switchPanel('game');
        renderGamePanel();
      } catch (err) {
        toastError('Failed to create game');
        console.error(err);
      }
    });

    createGamePanel.querySelector('#cancel-create-btn')?.addEventListener('click', () => {
      switchPanel('lobby');
    });

    createIcons();
  }

  function renderJoinGamePanel(): void {
    joinGamePanel.innerHTML = `
      <div class="space-y-6 max-w-md">
        <div class="card p-6 text-center">
          <div class="flex items-center justify-center w-16 h-16 rounded-full bg-[var(--color-accent)]/10 text-[var(--color-accent)] mx-auto mb-4">
            <i data-lucide="log-in" class="w-8 h-8"></i>
          </div>
          <h2 class="text-xl font-bold text-[var(--color-text)]">Join a Game</h2>
          <p class="text-[var(--color-muted)] mt-2">Enter the game code shared by the host</p>
        </div>

        <div class="card p-6 space-y-4">
          <form id="join-game-form" class="space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              ${Input({ label: 'Game Code', placeholder: 'ABC123', required: true, id: 'join-code' })}
              ${Input({ label: 'Your Name', placeholder: 'Your display name', required: true, id: 'player-name', value: state.getState().user?.name || '' })}
            </div>
            <button type="submit" class="btn-primary w-full" data-lucide="log-in">Join Game</button>
          </form>
        </div>
      </div>
    `;

    const form = joinGamePanel.querySelector('#join-game-form') as HTMLFormElement;
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = (form.querySelector('#join-code') as HTMLInputElement).value.trim().toUpperCase();
      const name = (form.querySelector('#player-name') as HTMLInputElement).value.trim();
      if (!code || !name) {
        toastError('Enter both game code and your name');
        return;
      }
      joinGameByCode(code, name);
    });

    createIcons();
  }

  function generateGameCode(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  function joinGame(gameId: string): void {
    const game = state.getState().groups.find(g => g.id === gameId);
    if (!game) {
      toastError('Game not found');
      return;
    }
    currentGame = {
      gameId: game.id,
      hostId: game.ownerId,
      mode: 'classic',
      phase: 'lobby',
      questions: [],
      currentQuestionIndex: 0,
      timePerQuestion: 30,
      players: game.memberIds.map((id, i) => ({
        id,
        name: 'Player ' + (i + 1),
        score: 0,
        streak: 0,
        isHost: id === game.ownerId,
        isEliminated: false,
        answers: [],
      })),
      startedAt: 0,
      questionStartTime: 0,
      gameCode: game.id.slice(-6),
      settings: {
        questionCount: 10,
        timePerQuestion: 30,
        visibility: 'public',
        allowLateJoin: true,
        showExplanations: true,
        shuffleQuestions: true,
        shuffleOptions: true,
      },
    };
    switchPanel('game');
    renderGamePanel();
  }

  function joinGameByCode(code: string, playerName?: string): void {
    toastInfo('Joining game ' + code + '...');
    const mockGame: GameState = {
      gameId: 'game-' + code,
      hostId: 'host-1',
      mode: 'classic',
      phase: 'lobby',
      questions: [],
      currentQuestionIndex: 0,
      timePerQuestion: 30,
      players: [{
        id: localPlayerId,
        name: playerName || state.getState().user?.name || 'Player',
        score: 0,
        streak: 0,
        isHost: false,
        isEliminated: false,
        answers: [],
      }],
      startedAt: 0,
      questionStartTime: 0,
      gameCode: code,
      settings: {
        questionCount: 10,
        timePerQuestion: 30,
        visibility: 'public',
        allowLateJoin: true,
        showExplanations: true,
        shuffleQuestions: true,
        shuffleOptions: true,
      },
    };
    currentGame = mockGame;
    switchPanel('game');
    renderGamePanel();
  }

  function leaveGame(): void {
    if (confirm('Leave this game?')) {
      toastSuccess('Left game');
      renderLobbyPanel();
    }
  }

  function renderGamePanel(): void {
    if (!currentGame) {
      gamePanel.innerHTML = '<p class="text-center text-[var(--color-muted)]">No active game</p>';
      return;
    }

    const { phase } = currentGame;

    if (phase === 'lobby') {
      renderGameLobby();
    } else if (phase === 'playing') {
      renderQuestionView();
    } else if (phase === 'results') {
      renderResultsView();
    } else if (phase === 'ended') {
      renderGameEnded();
    }
  }

  function renderGameLobby(): void {
    gamePanel.innerHTML = `
      <div class="space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-xl font-bold text-[var(--color-text)]">Game Lobby</h2>
            <p class="text-[var(--color-muted)]">Game Code: <span class="font-mono text-[var(--color-accent)] text-lg">${currentGame?.gameCode}</span></p>
          </div>
        </div>

        <div class="card p-5">
          <div class="card-header pb-2">
            <div class="card-title">Players (${currentGame!.players.length})</div>
          </div>
          <div class="card-content space-y-3">
            ${currentGame!.players.map((p) => `
              <div class="flex items-center justify-between p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]">
                <div class="flex items-center gap-3">
                  <div class="w-8 h-8 rounded-full bg-[var(--color-accent)]/10 flex items-center justify-center text-[var(--color-accent)] font-bold text-sm">
                    ${p.name.charAt(0)}
                  </div>
                  <div>
                    <p class="font-medium text-[var(--color-text)]">${p.name}${p.isHost ? ' <span class="px-1.5 py-0.5 rounded text-xs bg-[var(--color-accent)]/10 text-[var(--color-accent)]">Host</span>' : ''}</p>
                    <p class="text-xs text-[var(--color-muted)]">Score: ${p.score} | Streak: ${p.streak}</p>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        ${currentGame!.players.find(p => p.id === localPlayerId)?.isHost ? `
          <div class="flex gap-3">
            <button id="start-game-btn" class="btn-primary flex-1 py-3 text-lg" data-lucide="play">Start Game</button>
            <button id="copy-code-btn" class="btn-secondary flex-1 py-3" data-lucide="copy">Copy Game Code</button>
          </div>
        ` : `
          <div class="text-center p-4 text-[var(--color-muted)]">
            Waiting for host to start the game...
          </div>
        `}

        <div class="card p-5 mt-4 border-l-4 border-[var(--color-accent)]">
          <div class="card-title">How to Play</div>
          <div class="card-description mt-2 space-y-1 text-sm">
            <p>• Questions will appear one at a time</p>
            <p>• Answer before time runs out</p>
            <p>• Faster correct answers = more points</p>
            <p>• Streak bonus for consecutive correct answers</p>
          </div>
        </div>
      </div>
    `;

    gamePanel.querySelector('#start-game-btn')?.addEventListener('click', () => startGame());
    gamePanel.querySelector('#copy-code-btn')?.addEventListener('click', () => copyGameCode());

    createIcons();
  }

  function startGame(): void {
    if (!currentGame) return;

    const subject = 'General';
    questionBank.getQuestions({ subject, limit: currentGame!.settings.questionCount }).then(questions => {
      if (questions.length === 0) {
        toastError('No questions available');
        return;
      }

      currentGame!.questions = questions.slice(0, currentGame!.settings.questionCount);
      currentGame!.phase = 'playing';
      currentGame!.currentQuestionIndex = 0;
      currentGame!.startedAt = Date.now();
      startQuestionTimer();
      renderGamePanel();
    }).catch(() => {
      toastError('Failed to load questions');
    });
  }

  function startQuestionTimer(): void {
    if (!currentGame) return;

    currentGame!.phase = 'playing';
    currentGame!.questionStartTime = Date.now();
    renderGamePanel();

    questionTimerInterval = window.setInterval(() => {
      if (!currentGame || currentGame.phase !== 'playing') {
        clearInterval(questionTimerInterval!);
        return;
      }

      const elapsed = Date.now() - currentGame!.questionStartTime;
      const remaining = Math.max(0, currentGame!.timePerQuestion - Math.floor(elapsed / 1000));

      const timerEl = document.getElementById('question-timer');
      if (timerEl) {
        timerEl.textContent = remaining.toString();
        timerEl.classList.toggle('text-red-500', remaining <= 5);
      }

      if (remaining <= 0) {
        clearInterval(questionTimerInterval!);
        handleTimeUp();
      }
    }, 100);
  }

  function handleTimeUp(): void {
    if (!currentGame) return;

    submitAnswer(-1, 0, 0);
  }

  function submitAnswer(selectedOption: number, confidence: number, timeSpent: number): void {
    if (!currentGame) return;

    const question = currentGame.questions[currentGame.currentQuestionIndex];
    if (!question) return;

    const player = currentGame.players.find(p => p.id === localPlayerId);
    if (!player) return;

    const correctAnswer = typeof question.correctAnswer === 'number' ? question.correctAnswer : -1;
    const isCorrect = selectedOption === correctAnswer;

    if (isCorrect) {
      const timeBonus = Math.max(0, Math.floor((currentGame!.timePerQuestion - (Date.now() - currentGame!.questionStartTime) / 1000) * 10));
      const streakBonus = player.streak * 50;
      const basePoints = 100;
      const points = basePoints + timeBonus + streakBonus;

      player.score += points;
      player.streak += 1;
    } else {
      player.streak = 0;
    }

    player.answers.push({
      questionId: question.id,
      answer: selectedOption >= 0 ? question.options?.[selectedOption] || '' : '',
      isCorrect,
      timeSpent,
      selectedOption,
      confidence,
      points: isCorrect ? 100 : 0,
    });

    state.addXP(isCorrect ? 15 : 5);

    currentGame!.currentQuestionIndex++;
    if (currentGame.currentQuestionIndex >= currentGame.questions.length) {
      endGame();
    } else {
      startQuestionTimer();
    }
    renderGamePanel();
  }

  function endGame(): void {
    if (!currentGame) return;

    clearInterval(questionTimerInterval!);
    currentGame!.phase = 'ended';
    renderGamePanel();
  }

  function renderResultsView(): void {
    const { players, questions } = currentGame!;
    const sortedPlayers = [...players].sort((a, b) => b.score - a.score);
    const currentPlayer = players.find(p => p.id === localPlayerId);
    const rank = sortedPlayers.findIndex(p => p.id === localPlayerId) + 1;

    gamePanel.innerHTML = `
      <div class="space-y-6">
        <div class="card p-6 text-center">
          <div class="text-4xl font-bold text-[var(--color-accent)] mb-2">
            ${currentPlayer ? currentPlayer.score : 0} pts
          </div>
          <p class="text-[var(--color-muted)]">Rank: ${rank} of ${players.length}</p>
          <p class="text-[var(--color-muted)]">Streak: ${currentPlayer?.streak || 0} | Correct: ${currentPlayer?.answers.filter(a => a.isCorrect).length || 0}/${questions.length}</p>
        </div>

        <div class="card p-5">
          <div class="card-header pb-2">
            <div class="card-title">Leaderboard</div>
          </div>
          <div class="card-content space-y-3">
            ${sortedPlayers.map((p, i) => `
              <div class="flex items-center justify-between p-3 rounded-lg ${p.id === localPlayerId ? 'bg-[var(--color-accent)]/10 border border-[var(--color-accent)]' : 'bg-[var(--color-panel)]'} border border-[var(--color-border)]">
                <div class="flex items-center gap-3">
                  <span class="w-8 h-8 rounded-full bg-[var(--color-accent)]/10 flex items-center justify-center text-[var(--color-accent)] font-bold text-sm">${i + 1}</span>
                  <div>
                    <p class="font-medium text-[var(--color-text)]">${p.name}${p.id === localPlayerId ? ' (You)' : ''}</p>
                    <p class="text-xs text-[var(--color-muted)]">${p.answers.filter(a => a.isCorrect).length}/${questions.length} correct</p>
                  </div>
                  <div class="text-right">
                    <p class="text-2xl font-bold text-[var(--color-accent)]">${p.score}</p>
                    <p class="text-xs text-[var(--color-muted)]">${p.streak} streak</p>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="flex gap-3">
          <button id="play-again-btn" class="btn-primary flex-1" data-lucide="rotate-cw">Play Again</button>
          <button id="back-to-lobby-btn" class="btn-secondary flex-1" data-lucide="home">Back to Lobby</button>
        </div>
      </div>
    `;

    gamePanel.querySelector('#play-again-btn')?.addEventListener('click', () => {
      currentGame!.phase = 'lobby';
      currentGame!.currentQuestionIndex = 0;
      currentGame!.players.forEach(p => {
        p.score = 0;
        p.streak = 0;
        p.answers = [];
        p.isEliminated = false;
      });
      renderGamePanel();
    });

    gamePanel.querySelector('#back-to-lobby-btn')?.addEventListener('click', () => {
      switchPanel('lobby');
      currentGame = null;
    });

    createIcons();
  }

  function renderGameEnded(): void {
    gamePanel.innerHTML = `
      <div class="text-center py-12">
        <div class="w-20 h-20 rounded-full bg-[var(--color-accent)]/10 flex items-center justify-center mx-auto mb-4">
          <i data-lucide="trophy" class="w-10 h-10 text-[var(--color-accent)]"></i>
        </div>
        <h2 class="text-2xl font-bold text-[var(--color-text)]">Game Ended</h2>
        <p class="text-[var(--color-muted)] mt-2">Thanks for playing!</p>
        <div class="flex gap-3 justify-center mt-6">
          <button id="back-to-lobby-btn-2" class="btn-primary" data-lucide="home">Back to Lobby</button>
        </div>
      </div>
    `;

    gamePanel.querySelector('#back-to-lobby-btn-2')?.addEventListener('click', () => {
      switchPanel('lobby');
      currentGame = null;
    });

    createIcons();
  }

  function renderQuestionView(): void {
    if (!currentGame) return;

    const { questions, currentQuestionIndex, timePerQuestion, players } = currentGame!;
    const question = questions[currentQuestionIndex];
    const currentPlayer = players.find(p => p.id === localPlayerId);
    const elapsed = Date.now() - currentGame!.questionStartTime;
    const remaining = Math.max(0, timePerQuestion - Math.floor(elapsed / 1000));

    gamePanel.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-4">
            <div class="flex-1 h-2 rounded-full bg-[var(--color-border)] overflow-hidden">
              <div class="h-full bg-[var(--color-accent)] transition-all duration-100" style="width: ${((currentQuestionIndex + 1) / questions.length) * 100}%"></div>
            </div>
            <div class="w-20 h-20 rounded-full border-4 border-[var(--color-accent)] flex items-center justify-center" id="timer-container">
              <span id="question-timer" class="text-2xl font-bold text-[var(--color-accent)] font-mono">${remaining}s</span>
            </div>
            <div class="text-right">
              <p class="text-xs text-[var(--color-muted)]">Question ${currentQuestionIndex + 1} of ${questions.length}</p>
              <p class="text-sm font-bold text-[var(--color-accent)]">${currentPlayer?.score || 0} pts</p>
            </div>
          </div>

          <div class="card p-6 space-y-6">
            <h3 class="font-bold text-lg text-[var(--color-text)]">${question.question}</h3>

            <div class="space-y-2" id="options-container">
              ${(question.options || []).map((opt, optIndex) => `
                <label class="flex items-center gap-3 p-4 rounded-xl border-2 border-[var(--color-border)] bg-[var(--color-panel)] hover:border-[var(--color-accent)] hover:bg-[var(--color-accent)]/5 cursor-pointer transition-all" data-option="${optIndex}">
                  <input type="radio" name="quiz-option" value="${optIndex}" class="accent-[var(--color-accent)] h-5 w-5" />
                  <span class="text-[var(--color-text)]">${opt}</span>
                </label>
              `).join('')}
            </div>

            <div class="flex items-center gap-2 pl-2 mt-4">
              <span class="text-xs uppercase tracking-wider text-[var(--color-muted)]">Confidence:</span>
              <label class="flex items-center gap-1 text-xs text-[var(--color-muted)] cursor-pointer"><input type="radio" name="confidence" value="30" class="accent-[var(--color-accent)]" /> Guessed</label>
              <label class="flex items-center gap-1 text-xs text-[var(--color-muted)] cursor-pointer"><input type="radio" name="confidence" value="60" class="accent-[var(--color-accent)]" /> Fairly Sure</label>
              <label class="flex items-center gap-1 text-xs text-[var(--color-muted)] cursor-pointer"><input type="radio" name="confidence" value="90" class="accent-[var(--color-accent)]" /> Sure</label>
            </div>

            <button id="submit-answer-btn" class="btn-primary w-full mt-4" disabled>Submit Answer</button>
          </div>
        </div>
      </div>
    `;

    const optionLabels = gamePanel.querySelectorAll<HTMLElement>('#options-container label');
    const submitBtn = gamePanel.querySelector('#submit-answer-btn') as HTMLButtonElement;

    let selectedOption = -1;

    optionLabels.forEach(label => {
      label.addEventListener('click', () => {
        selectedOption = parseInt(label.getAttribute('data-option')!);
        optionLabels.forEach(l => l.classList.remove('border-[var(--color-accent)]', 'bg-[var(--color-accent)]/5'));
        label.classList.add('border-[var(--color-accent)]', 'bg-[var(--color-accent)]/5');
        (label.querySelector('input') as HTMLInputElement).checked = true;
        submitBtn.disabled = false;
      });
    });

    submitBtn?.addEventListener('click', () => {
      if (selectedOption === -1) return;

      const confRadio = gamePanel.querySelector('input[name="confidence"]:checked') as HTMLInputElement;
      const confidence = confRadio ? parseInt(confRadio.value) : 60;
      const timeSpent = Math.floor((Date.now() - currentGame!.questionStartTime) / 1000);

      submitAnswer(selectedOption, confidence, timeSpent);
    });

    createIcons();
  }

  function copyGameCode(): void {
    const code = currentGame?.gameCode || '';
    navigator.clipboard.writeText(code);
    toastSuccess('Game code copied: ' + code);
  }

  // Initial render
  function initialRender(): void {
    switchPanel('lobby');
  }
  initialRender();

  return container;
}
