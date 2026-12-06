import { StudySet, StudyItem, buildChoices, canMultipleChoice } from '../../../core/library.js';
import { mastery } from '../../../core/mastery.js';
import { progress } from '../../../core/progress.js';
import { gradeTyped } from '../../../core/util.js';
import { sfx, confetti, openDialog, confirmDialog } from '../../../ui/kit.js';
import {
  classroomReducer,
  type ClassroomState,
  type ClassroomPlayer
} from '../../arcade/engine.js';
import { createIcons } from '../../../ui/icons.js';
import { uid } from '../../../core/util.js';

const CHANNEL_NAME = 'studyhub_classroom';

interface ClassroomMessage {
  type: 'state' | 'action' | 'ping';
  payload: any;
  senderId: string;
  timestamp: number;
}

export interface ClassroomSettings {
  timePerQuestion: number;
  questionsPerGame: number;
  mode: 'host' | 'join';
  roomCode?: string;
  playerName: string;
}

export async function renderClassroomGame(
  container: HTMLElement,
  set: StudySet,
  onBack: () => void,
  settings?: Partial<ClassroomSettings>
): Promise<void> {
  let channel: BroadcastChannel | null = null;
  let localState: ClassroomState | null = null;
  let localPlayerId = uid('player');
  let isHost = false;
  let questions: StudyItem[] = [];
  let currentQuestionIdx = 0;
  let questionStartTime = 0;
  let questionTimer: number | null = null;
  let hasAnswered = false;
  let typedAnswer = '';
  let stateVersion = 0;
  let misses: StudyItem[] = [];

  // Generate a 6-digit room code
  function generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No confusing chars
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  // Initialize channel
  function initChannel(roomCode: string): BroadcastChannel {
    const ch = new BroadcastChannel(`${CHANNEL_NAME}_${roomCode}`);
    ch.onmessage = (event: MessageEvent<ClassroomMessage>) => {
      const msg = event.data;
      if (msg.senderId === localPlayerId) return; // Ignore own messages

      if (msg.type === 'state') {
        localState = msg.payload;
        stateVersion++;
        renderBasedOnPhase();
      } else if (msg.type === 'action') {
        // Host processes actions from players
        if (isHost && localState) {
          localState = classroomReducer(localState, msg.payload);
          broadcastState();
        }
      } else if (msg.type === 'ping') {
        // Respond to ping with current state
        if (isHost && localState) {
          sendTo(msg.senderId, { type: 'state', payload: localState, senderId: localPlayerId, timestamp: Date.now() });
        }
      }
    };
    ch.onmessageerror = () => console.error('Classroom channel error');
    return ch;
  }

  function broadcastState() {
    if (!channel || !localState) return;
    channel.postMessage({
      type: 'state',
      payload: localState,
      senderId: localPlayerId,
      timestamp: Date.now(),
    });
  }

  function sendAction(action: { type: string; payload?: any }) {
    if (!channel) return;
    channel.postMessage({
      type: 'action',
      payload: action,
      senderId: localPlayerId,
      timestamp: Date.now(),
    });
  }

  function sendTo(_targetId: string, msg: ClassroomMessage) {
    // Can't target specific peer with BroadcastChannel, so we broadcast
    // The recipient filters by checking senderId !== localPlayerId
    channel?.postMessage(msg);
  }

  function cleanup() {
    if (questionTimer) clearInterval(questionTimer);
    channel?.close();
    channel = null;
  }

  // Host functions
  function hostCreateRoom(roomCode: string, playerName: string) {
    isHost = true;
    localState = {
      roomCode,
      hostId: localPlayerId,
      phase: 'lobby',
      currentIndex: 0,
      players: [{
        id: localPlayerId,
        name: playerName,
        score: 0,
        streak: 0,
        isHost: true,
        ready: true,
        lastAnswerCorrect: false,
      }],
      questionStartTime: 0,
      timePerQuestion: settings?.timePerQuestion ?? 20,
    };
    channel = initChannel(roomCode);
    renderLobby();
  }

  function hostStartGame() {
    if (!localState) return;
    questions = set.items.slice().sort(() => Math.random() - 0.5).slice(0, settings?.questionsPerGame ?? 8);
    localState = classroomReducer(localState, { type: 'START_GAME' });
    broadcastState();
    startQuestion();
  }

  function startQuestion() {
    if (!localState) return;
    currentQuestionIdx = localState.currentIndex;
    questionStartTime = Date.now();
    localState.questionStartTime = questionStartTime;
    broadcastState();
    startQuestionTimer();
  }

  function startQuestionTimer() {
    if (questionTimer) clearInterval(questionTimer);
    hasAnswered = false;
    typedAnswer = '';

    questionTimer = window.setInterval(() => {
      if (!localState) return;
      const elapsed = Math.floor((Date.now() - questionStartTime) / 1000);
      const remaining = Math.max(0, localState.timePerQuestion - elapsed);

      const timerEl = container.querySelector('#classroom-timer');
      if (timerEl) timerEl.textContent = `${remaining}s`;
      if (remaining <= 3 && remaining > 0) sfx.play('tick');

      if (remaining <= 0) {
        clearInterval(questionTimer!);
        handleTimeUp();
      }
    }, 100);
  }

  function handleTimeUp() {
    if (!localState || hasAnswered) return;
    hasAnswered = true;
    submitAnswer(false, 0);
  }

  function submitAnswer(correct: boolean, timeSpent: number) {
    if (!localState) return;
    const player = localState.players.find(p => p.id === localPlayerId);
    if (!player) return;

    if (isHost) {
      localState = classroomReducer(localState, {
        type: 'SUBMIT_ANSWER',
        payload: { playerId: localPlayerId, correct, timeSpent }
      });
      broadcastState();
    } else {
      sendAction({
        type: 'SUBMIT_ANSWER',
        payload: { playerId: localPlayerId, correct, timeSpent }
      });
    }

    // Award mastery
    const item = questions[currentQuestionIdx];
    if (item) {
      void mastery.record(set.id, item.id, { correct });
      if (correct) {
        progress.answered(true);
      } else {
        misses.push(item);
        progress.answered(false);
      }
    }

    // Show results after brief delay
    setTimeout(() => {
      if (isHost && localState) {
        localState = classroomReducer(localState, { type: 'SHOW_RESULTS' });
        broadcastState();
      }
      renderResults();
    }, 1500);
  }

  function nextQuestion() {
    if (!localState || !isHost) return;
    currentQuestionIdx++;
    if (currentQuestionIdx >= questions.length) {
      localState = classroomReducer(localState, { type: 'SHOW_PODIUM' });
      broadcastState();
      renderPodium();
    } else {
      localState = classroomReducer(localState, { type: 'NEXT_QUESTION' });
      broadcastState();
      startQuestion();
    }
  }

  // Player (join) functions
  async function playerJoinRoom(roomCode: string, playerName: string) {
    isHost = false;
    channel = initChannel(roomCode);

    // Send join action
    const player: ClassroomPlayer = {
      id: localPlayerId,
      name: playerName,
      score: 0,
      streak: 0,
      isHost: false,
      ready: true,
      lastAnswerCorrect: false,
    };
    sendAction({ type: 'JOIN_ROOM', payload: player });

    // Request state from host
    channel.postMessage({
      type: 'ping',
      payload: {},
      senderId: localPlayerId,
      timestamp: Date.now(),
    });

    // Wait for state
    let attempts = 0;
    while (!localState && attempts < 50) {
      await new Promise(r => setTimeout(r, 100));
      attempts++;
    }

    if (!localState) {
      cleanup();
      throw new Error('Could not connect to host. Make sure the host is still in the lobby.');
    }

    renderBasedOnPhase();
  }

  // Render functions
  function renderBasedOnPhase() {
    if (!localState) return;
    switch (localState.phase) {
      case 'lobby': renderLobby(); break;
      case 'question': renderQuestion(); break;
      case 'results': renderResults(); break;
      case 'podium': renderPodium(); break;
    }
  }

  function renderLobby() {
    if (!localState) return;
    const players = localState.players;

    container.innerHTML = `
      <div class="space-y-6 max-w-2xl mx-auto animate-fade-in">
        <div class="flex items-center justify-between">
          <button id="arcade-back" class="btn-ghost btn-sm"><i data-lucide="arrow-left" class="w-4 h-4 mr-1"></i> Exit</button>
          <div class="text-center">
            <p class="text-xs text-[var(--color-muted)]">Room Code</p>
            <p class="font-mono text-3xl font-bold text-[var(--color-accent)] tracking-widest">${localState.roomCode}</p>
          </div>
        </div>

        <div class="card p-5">
          <div class="card-header pb-2">
            <div class="card-title">Players (${players.length})</div>
            <div class="card-description">${isHost ? 'Waiting for players...' : 'Waiting for host to start'}</div>
          </div>
          <div class="card-content space-y-2">
            ${players.map(p => `
              <div class="flex items-center justify-between p-3 rounded-lg ${p.id === localPlayerId ? 'bg-[var(--color-accent)]/10 border border-[var(--color-accent)]' : 'bg-[var(--color-panel)]'} border border-[var(--color-border)]">
                <div class="flex items-center gap-3">
                  <div class="w-8 h-8 rounded-full bg-[var(--color-accent)]/10 flex items-center justify-center text-[var(--color-accent)] font-bold text-sm">${p.name.charAt(0)}</div>
                  <div>
                    <p class="font-medium text-[var(--color-text)]">${p.name}${p.isHost ? ' <span class="badge badge-accent text-xs">Host</span>' : ''}${p.id === localPlayerId ? ' <span class="badge badge-success text-xs">You</span>' : ''}</p>
                    <p class="text-xs text-[var(--color-muted)]">Score: ${p.score} | Streak: ${p.streak}</p>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        ${isHost ? `
          <button id="start-game-btn" class="btn-primary w-full py-3 text-lg" ${players.length < 2 ? 'disabled' : ''}>
            <i data-lucide="play" class="w-5 h-5 mr-2"></i> Start Game
          </button>
          <button id="copy-code-btn" class="btn-secondary w-full mt-2"><i data-lucide="copy" class="w-4 h-4 mr-1"></i> Copy Room Code</button>
        ` : `
          <div class="text-center p-4 text-[var(--color-muted)]">
            <i data-lucide="clock" class="w-8 h-8 mx-auto mb-2 opacity-50"></i>
            <p>Waiting for host to start the game...</p>
          </div>
        `}

        <div class="card p-4 border-l-4 border-[var(--color-accent)] text-sm text-[var(--color-muted)]">
          <p><b>Note:</b> This multiplayer works across browser tabs/windows on the <b>same device and browser</b> using BroadcastChannel.</p>
          <p class="mt-1">Open this link in another tab to join as a second player.</p>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#arcade-back')?.addEventListener('click', () => { cleanup(); onBack(); });
    container.querySelector('#start-game-btn')?.addEventListener('click', hostStartGame);
    container.querySelector('#copy-code-btn')?.addEventListener('click', () => {
      navigator.clipboard.writeText(localState!.roomCode);
      // Show toast via inline message
      const btn = container.querySelector('#copy-code-btn') as HTMLButtonElement;
      const original = btn.innerHTML;
      btn.innerHTML = '<i data-lucide="check" class="w-4 h-4 mr-1"></i> Copied!';
      createIcons();
      setTimeout(() => { btn.innerHTML = original; createIcons(); }, 1500);
    });
  }

  function renderQuestion() {
    if (!localState) return;
    const item = questions[currentQuestionIdx];
    const useMC = canMultipleChoice(set, 3);
    const choices = useMC ? buildChoices(set, item, 4) : null;
    const me = localState.players.find(p => p.id === localPlayerId);
    const elapsed = Math.floor((Date.now() - questionStartTime) / 1000);
    const remaining = Math.max(0, localState.timePerQuestion - elapsed);

    container.innerHTML = `
      <div class="space-y-4 max-w-2xl mx-auto animate-fade-in">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <button id="arcade-back" class="btn-ghost btn-sm"><i data-lucide="x" class="w-4 h-4 mr-1"></i> Leave</button>
          <div class="flex items-center gap-2 flex-1">
            <div class="flex-1 h-2 rounded-full bg-[var(--color-border)] overflow-hidden">
              <div class="h-full bg-[var(--color-accent)] transition-all duration-100" style="width: ${((currentQuestionIdx + 1) / questions.length) * 100}%"></div>
            </div>
            <div class="w-16 h-16 rounded-full border-4 border-[var(--color-accent)] flex items-center justify-center relative">
              <span id="classroom-timer" class="text-xl font-bold text-[var(--color-accent)] font-mono">${remaining}s</span>
            </div>
          </div>
          <div class="text-right">
            <p class="text-xs text-[var(--color-muted)]">Q ${currentQuestionIdx + 1}/${questions.length}</p>
            <p class="text-sm font-bold text-[var(--color-accent)]">${me?.score || 0} pts</p>
          </div>
        </div>

        <div class="card p-6 space-y-6">
          <h2 class="text-2xl font-bold text-[var(--color-text)] text-center">${item.prompt}</h2>

          ${choices ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3" id="choices-grid">
              ${choices.options.map((opt, idx) => `
                <button data-option="${idx}" class="card p-4 text-center font-medium hover:border-[var(--color-accent)] transition-all cursor-pointer bg-[var(--color-panel)] text-[var(--color-text)] ${hasAnswered ? 'opacity-50 cursor-not-allowed' : ''}" ${hasAnswered ? 'disabled' : ''}>
                  ${opt}
                </button>
              `).join('')}
            </div>
          ` : `
            <div class="space-y-4">
              <label class="block text-sm text-[var(--color-muted)]">Type your answer:</label>
              <input type="text" id="classroom-typed" class="w-full px-4 py-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-lg text-center focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" ${hasAnswered ? 'disabled' : ''} autocomplete="off" spellcheck="false" />
              <button id="submit-typed" class="btn-primary w-full" ${hasAnswered ? 'disabled' : ''}>Submit</button>
            </div>
          `}
        </div>

        <div class="card p-4">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)] mb-3">Live Scores</h3>
          <div class="space-y-2">
            ${localState.players.map(p => `
              <div class="flex items-center justify-between p-2 rounded-lg ${p.id === localPlayerId ? 'bg-[var(--color-accent)]/10' : 'bg-[var(--color-panel)]'}">
                <span>${p.name}${p.id === localPlayerId ? ' (You)' : ''}</span>
                <span class="font-bold">${p.score}</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#arcade-back')?.addEventListener('click', async () => {
      if (await confirmDialog('Leave the game?')) { cleanup(); onBack(); }
    });

    if (!hasAnswered && choices) {
      container.querySelectorAll<HTMLElement>('[data-option]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (hasAnswered) return;
          hasAnswered = true;
          const idx = parseInt(btn.getAttribute('data-option')!);
          const correct = idx === choices.correctIndex;
          const timeSpent = Math.floor((Date.now() - questionStartTime) / 1000);
          submitAnswer(correct, timeSpent);
        });
      });
    }

    if (!hasAnswered && !choices) {
      const input = container.querySelector('#classroom-typed') as HTMLInputElement;
      const submitBtn = container.querySelector('#submit-typed') as HTMLButtonElement;
      input?.focus();

      const doSubmit = () => {
        if (hasAnswered || !input?.value.trim()) return;
        hasAnswered = true;
        typedAnswer = input.value.trim();
        const grade = gradeTyped(item.answer, typedAnswer);
        const correct = grade !== 'wrong';
        const timeSpent = Math.floor((Date.now() - questionStartTime) / 1000);
        submitAnswer(correct, timeSpent);
      };

      submitBtn?.addEventListener('click', doSubmit);
      input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubmit(); });
    }
  }

  function renderResults() {
    if (!localState) return;
    const item = questions[currentQuestionIdx];
    const me = localState.players.find(p => p.id === localPlayerId);
    const lastCorrect = me?.lastAnswerCorrect ?? false;

    container.innerHTML = `
      <div class="space-y-6 max-w-2xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full ${lastCorrect ? 'bg-emerald-500/20' : 'bg-red-500/20'} flex items-center justify-center mx-auto ${lastCorrect ? 'text-emerald-500' : 'text-red-500'}">
            <i data-lucide="${lastCorrect ? 'check-circle-2' : 'x-circle'}" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">${lastCorrect ? 'Correct!' : 'Not Quite'}</h2>
          <p class="text-sm text-[var(--color-muted)]">The answer was: <span class="font-bold text-[var(--color-text)]">${item.answer}</span></p>
          <p class="text-sm text-[var(--color-muted)]">${lastCorrect ? `+${Math.max(50, 200 - Math.floor((Date.now() - questionStartTime) / 1000) * 10)} points!` : 'Better luck next time!'}</p>

          <div class="pt-4 border-t border-[var(--color-border)] text-left space-y-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Current Standings</h4>
            ${[...localState.players].sort((a, b) => b.score - a.score).map((p, i) => `
              <div class="flex items-center justify-between p-2 rounded-lg ${p.id === localPlayerId ? 'bg-[var(--color-accent)]/10' : 'bg-[var(--color-panel)]'}">
                <span class="w-6 text-center">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}</span>
                <span>${p.name}${p.id === localPlayerId ? ' (You)' : ''}</span>
                <span class="font-bold">${p.score}</span>
              </div>
            `).join('')}
          </div>

          ${isHost ? `
            <button id="next-btn" class="btn-primary w-full mt-4">${currentQuestionIdx + 1 >= questions.length ? 'Show Podium' : 'Next Question'}</button>
          ` : `
            <p class="text-sm text-[var(--color-muted)] mt-4">Waiting for host...</p>
          `}
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#next-btn')?.addEventListener('click', nextQuestion);
    container.querySelector('#arcade-back')?.addEventListener('click', async () => {
      if (await confirmDialog('Leave the game?')) { cleanup(); onBack(); }
    });
  }

  function renderPodium() {
    if (!localState) return;
    const sorted = [...localState.players].sort((a, b) => b.score - a.score);
    const me = localState.players.find(p => p.id === localPlayerId);
    const myRank = sorted.findIndex(p => p.id === localPlayerId) + 1;
    const xpEarned = Math.min(300, (me?.score || 0) / 5 + (me?.score || 0) / 10);

    progress.award(xpEarned, 'arcade');
    confetti(100);
    sfx.play('win');

    container.innerHTML = `
      <div class="space-y-6 max-w-2xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full bg-[var(--color-accent-soft)] flex items-center justify-center mx-auto text-[var(--color-accent)]">
            <i data-lucide="trophy" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">Game Over!</h2>
          <p class="text-sm text-[var(--color-muted)]">You finished <span class="font-bold text-[var(--color-accent)]">#${myRank}</span> with <span class="font-bold text-[var(--color-text)]">${me?.score || 0} points</span>!</p>
          <div class="badge badge-success py-1.5 px-3 text-sm font-semibold inline-block">+${Math.round(xpEarned)} XP Awarded</div>

          <div class="space-y-2 mt-4 text-left">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Final Podium</h3>
            ${sorted.map((p, i) => `
              <div class="flex items-center justify-between p-3 rounded-xl ${p.id === localPlayerId ? 'bg-[var(--color-accent-soft)] border border-[var(--color-accent)] font-bold' : 'bg-[var(--color-panel)]'}">
                <div class="flex items-center gap-3">
                  <span class="w-8 text-center">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}</span>
                  <span>${p.name}${p.id === localPlayerId ? ' (You)' : ''}</span>
                </div>
                <span class="font-bold">${p.score}</span>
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
      misses = [];
      if (isHost) hostStartGame();
      else {
        // Re-join
        const code = localState!.roomCode;
        const name = me?.name || 'Player';
        cleanup();
        playerJoinRoom(code, name).catch(() => onBack());
      }
    });
    container.querySelector('#back-lobby')?.addEventListener('click', () => { cleanup(); onBack(); });
    container.querySelector('#save-misses-btn')?.addEventListener('click', async () => {
      const { library } = await import('../../../core/library.js');
      await library.create({
        title: `${set.title} (Classroom Misses)`,
        type: set.type,
        items: misses,
        source: 'manual',
      });
      openDialog('Success', {}).body.innerHTML = '<p class="text-sm">Created new set from missed items!</p>';
    });
  }

  // Start by showing join/create UI
  function renderEntry() {
    container.innerHTML = `
      <div class="space-y-6 max-w-md mx-auto animate-fade-in">
        <div class="card p-6 text-center">
          <div class="w-16 h-16 rounded-full bg-[var(--color-accent)]/10 flex items-center justify-center mx-auto mb-4 text-[var(--color-accent)]">
            <i data-lucide="users" class="w-8 h-8"></i>
          </div>
          <h2 class="text-xl font-bold text-[var(--color-text)]">Classroom Multiplayer</h2>
          <p class="text-[var(--color-muted)] mt-2">Play live with friends across browser tabs on the same device</p>
        </div>

        <div class="card p-6 space-y-4">
          <h3 class="font-semibold text-[var(--color-text)]">Create a Room</h3>
          <p class="text-sm text-[var(--color-muted)]">You'll be the host and control the game pace</p>
          <div class="space-y-3">
            <label class="block"><span class="text-sm text-[var(--color-muted)]">Your Name</span><input type="text" id="host-name" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" placeholder="Enter your name" value="${settings?.playerName || ''}" /></label>
            <button id="create-room-btn" class="btn-primary w-full"><i data-lucide="plus-circle" class="w-4 h-4 mr-1"></i> Create Room</button>
          </div>
        </div>

        <div class="relative">
          <div class="absolute inset-0 flex items-center"><div class="w-full border-t border-[var(--color-border)]"></div></div>
          <div class="relative flex justify-center text-sm">
            <span class="bg-[var(--color-bg)] px-4 text-[var(--color-muted)]">or</span>
          </div>
        </div>

        <div class="card p-6 space-y-4">
          <h3 class="font-semibold text-[var(--color-text)]">Join a Room</h3>
          <p class="text-sm text-[var(--color-muted)]">Enter a 6-digit code from the host</p>
          <div class="space-y-3">
            <label class="block"><span class="text-sm text-[var(--color-muted)]">Your Name</span><input type="text" id="join-name" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" placeholder="Enter your name" value="${settings?.playerName || ''}" /></label>
            <label class="block"><span class="text-sm text-[var(--color-muted)]">Room Code</span><input type="text" id="join-code" class="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-center tracking-widest uppercase" placeholder="ABC123" maxlength="6" /></label>
            <button id="join-room-btn" class="btn-primary w-full"><i data-lucide="log-in" class="w-4 h-4 mr-1"></i> Join Room</button>
          </div>
        </div>

        <div class="card p-4 border-l-4 border-amber-500 bg-amber-500/10 text-sm text-amber-800 dark:text-amber-200">
          <p><b>⚠️ Browser Limitation:</b> BroadcastChannel only works between tabs/windows in the <b>same browser profile</b>. For cross-device play, a signaling server would be needed.</p>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#create-room-btn')?.addEventListener('click', () => {
      const nameInput = container.querySelector('#host-name') as HTMLInputElement | null;
      const name = nameInput?.value.trim();
      if (!name) { nameInput?.focus(); return; }
      const code = generateRoomCode();
      hostCreateRoom(code, name);
    });

    container.querySelector('#join-room-btn')?.addEventListener('click', async () => {
      const name = (container.querySelector('#join-name') as HTMLInputElement)?.value.trim();
      const code = (container.querySelector('#join-code') as HTMLInputElement)?.value.trim().toUpperCase();
      if (!name || !code) return;
      try {
        await playerJoinRoom(code, name);
      } catch (e) {
        // Show error inline
        const btn = container.querySelector('#join-room-btn') as HTMLButtonElement;
        btn.textContent = 'Failed to join - check code';
        btn.classList.add('btn-danger');
        setTimeout(() => { btn.textContent = 'Join Room'; btn.classList.remove('btn-danger'); createIcons(); }, 2000);
      }
    });
  }

  renderEntry();
}

// Pass & Play (Hot-seat) mode
export async function renderPassAndPlay(container: HTMLElement, set: StudySet, onBack: () => void): Promise<void> {
  interface HotSeatPlayer {
    id: string;
    name: string;
    score: number;
    color: string;
  }

  let players: HotSeatPlayer[] = [];
  let currentPlayerIdx = 0;
  let questions: StudyItem[] = [];
  let currentQ = 0;
  let round = 1;
  let misses: StudyItem[] = [];

  function renderSetup() {
    container.innerHTML = `
      <div class="space-y-6 max-w-md mx-auto animate-fade-in">
        <div class="card p-6 text-center">
          <div class="w-16 h-16 rounded-full bg-purple-500/20 flex items-center justify-center mx-auto mb-4 text-purple-500">
            <i data-lucide="user-round-cog" class="w-8 h-8"></i>
          </div>
          <h2 class="text-xl font-bold text-[var(--color-text)]">Pass & Play</h2>
          <p class="text-[var(--color-muted)] mt-2">Hot-seat mode: pass the device between players</p>
        </div>

        <div class="card p-6 space-y-4">
          <h3 class="font-semibold text-[var(--color-text)]">Players</h3>
          <div id="player-list" class="space-y-2">
            ${players.map((p, i) => `
              <div class="flex items-center gap-3 p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]">
                <div class="w-8 h-8 rounded-full flex items-center justify-center text-white font-bold" style="background: ${p.color}">${p.name.charAt(0)}</div>
                <span class="font-medium">${p.name}</span>
                <button data-remove="${i}" class="btn-ghost btn-sm text-[var(--color-danger)]"><i data-lucide="x" class="w-4 h-4"></i></button>
              </div>
            `).join('')}
          </div>
          <div class="flex gap-2">
            <input type="text" id="new-player-name" class="flex-1 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" placeholder="Player name" />
            <button id="add-player-btn" class="btn-primary"><i data-lucide="plus" class="w-4 h-4 mr-1"></i> Add</button>
          </div>
          <button id="start-hotseat-btn" class="btn-primary w-full mt-4" ${players.length < 2 ? 'disabled' : ''}><i data-lucide="play" class="w-4 h-4 mr-1"></i> Start Game</button>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#add-player-btn')?.addEventListener('click', () => {
      const input = container.querySelector('#new-player-name') as HTMLInputElement;
      const name = input.value.trim();
      if (!name) return;
      const colors = ['#0f766e', '#f59e0b', '#ef4444', '#3b82f6', '#a855f7', '#22c55e'];
      players.push({ id: uid('p'), name, score: 0, color: colors[players.length % colors.length] });
      input.value = '';
      renderSetup();
    });
    container.querySelector('#player-list')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('[data-remove]');
      if (btn) {
        players.splice(parseInt(btn.getAttribute('data-remove')!), 1);
        renderSetup();
      }
    });
    container.querySelector('#start-hotseat-btn')?.addEventListener('click', startGame);
    container.querySelector('#arcade-back')?.addEventListener('click', onBack);
  }

  function startGame() {
    questions = set.items.slice().sort(() => Math.random() - 0.5).slice(0, 8);
    currentQ = 0;
    round = 1;
    currentPlayerIdx = 0;
    misses = [];
    renderQuestion();
  }

  function renderQuestion() {
    const item = questions[currentQ];
    const useMC = canMultipleChoice(set, 3);
    const choices = useMC ? buildChoices(set, item, 4) : null;
    const player = players[currentPlayerIdx];

    container.innerHTML = `
      <div class="space-y-6 max-w-2xl mx-auto animate-fade-in">
        <div class="flex items-center justify-between">
          <button id="arcade-back" class="btn-ghost btn-sm"><i data-lucide="x" class="w-4 h-4 mr-1"></i> Exit</button>
          <div class="text-center">
            <p class="text-xs text-[var(--color-muted)]">Round ${round} • Question ${currentQ + 1}/${questions.length}</p>
            <p class="font-bold text-xl" style="color: ${player.color}">${player.name}'s Turn</p>
          </div>
        </div>

        <div class="card p-6 space-y-6">
          <h2 class="text-2xl font-bold text-[var(--color-text)] text-center">${item.prompt}</h2>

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
              <input type="text" id="hotseat-typed" class="w-full px-4 py-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-lg text-center focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" autocomplete="off" spellcheck="false" />
              <button id="submit-typed" class="btn-primary w-full">Submit</button>
            </div>
          `}
        </div>

        <div class="card p-4">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)] mb-3">Scores</h3>
          <div class="space-y-2">
            ${players.map(p => `
              <div class="flex items-center justify-between p-2 rounded-lg ${p.id === player.id ? 'bg-[var(--color-accent)]/10' : 'bg-[var(--color-panel)]'}">
                <span style="color: ${p.color}">● ${p.name}</span>
                <span class="font-bold">${p.score}</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#arcade-back')?.addEventListener('click', async () => {
      if (await confirmDialog('Exit Pass & Play?')) onBack();
    });

    if (choices) {
      container.querySelectorAll<HTMLElement>('[data-option]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.getAttribute('data-option')!);
          handleAnswer(idx === choices.correctIndex);
        });
      });
    } else {
      const input = container.querySelector('#hotseat-typed') as HTMLInputElement;
      const submitBtn = container.querySelector('#submit-typed') as HTMLButtonElement;
      input?.focus();

      const doSubmit = () => {
        const val = input.value.trim();
        if (!val) return;
        const grade = gradeTyped(item.answer, val);
        handleAnswer(grade !== 'wrong');
      };

      submitBtn?.addEventListener('click', doSubmit);
      input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubmit(); });
    }
  }

  function handleAnswer(correct: boolean) {
    const player = players[currentPlayerIdx];
    const item = questions[currentQ];

    if (correct) {
      const points = 100 + player.score; // Increasing bonus
      player.score += points;
      sfx.play('correct');
      void mastery.record(set.id, item.id, { correct: true });
      progress.answered(true);
    } else {
      misses.push(item);
      sfx.play('wrong');
      void mastery.record(set.id, item.id, { correct: false });
      progress.answered(false);
    }

    // Show result
    container.innerHTML = `
      <div class="space-y-6 max-w-2xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full ${correct ? 'bg-emerald-500/20' : 'bg-red-500/20'} flex items-center justify-center mx-auto ${correct ? 'text-emerald-500' : 'text-red-500'}">
            <i data-lucide="${correct ? 'check-circle-2' : 'x-circle'}" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">${correct ? 'Correct!' : 'Not Quite'}</h2>
          <p class="text-sm text-[var(--color-muted)]">Answer: <span class="font-bold">${item.answer}</span></p>
          <p class="text-sm" style="color: ${player.color}">${player.name} ${correct ? `+${100 + player.score} pts!` : ''}</p>
          <button id="continue-btn" class="btn-primary w-full mt-4">Next Player</button>
        </div>
      </div>
    `;

    createIcons();
    container.querySelector('#continue-btn')?.addEventListener('click', nextTurn);
  }

  function nextTurn() {
    currentPlayerIdx = (currentPlayerIdx + 1) % players.length;
    currentQ++;

    if (currentQ >= questions.length) {
      currentQ = 0;
      round++;
      if (round > 3) { // 3 rounds
        renderPodium();
        return;
      }
      questions = set.items.slice().sort(() => Math.random() - 0.5).slice(0, 8);
    }
    renderQuestion();
  }

  function renderPodium() {
    const sorted = [...players].sort((a, b) => b.score - a.score);
    const xpEarned = Math.min(300, sorted[0].score / 5);
    progress.award(xpEarned, 'arcade');
    confetti(100);
    sfx.play('win');

    container.innerHTML = `
      <div class="space-y-6 max-w-2xl mx-auto text-center animate-fade-in">
        <div class="card p-8 space-y-4">
          <div class="w-16 h-16 rounded-full bg-purple-500/20 flex items-center justify-center mx-auto text-purple-500">
            <i data-lucide="trophy" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl font-bold text-[var(--color-text)]">Game Over!</h2>
          <p class="text-sm text-[var(--color-muted)]">Winner: <span class="font-bold" style="color: ${sorted[0].color}">${sorted[0].name}</span> with <span class="font-bold">${sorted[0].score} points</span>!</p>
          <div class="badge badge-success py-1.5 px-3 text-sm font-semibold inline-block">+${Math.round(xpEarned)} XP Awarded</div>

          <div class="space-y-2 mt-4 text-left">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">Final Standings</h3>
            ${sorted.map((p, i) => `
              <div class="flex items-center justify-between p-3 rounded-xl ${i === 0 ? 'bg-purple-500/20 border border-purple-500' : 'bg-[var(--color-panel)]'}">
                <div class="flex items-center gap-3">
                  <span class="w-8 text-center">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}</span>
                  <span style="color: ${p.color}">${p.name}</span>
                </div>
                <span class="font-bold">${p.score}</span>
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
      players.forEach(p => p.score = 0);
      misses = [];
      startGame();
    });
    container.querySelector('#back-lobby')?.addEventListener('click', onBack);
    container.querySelector('#save-misses-btn')?.addEventListener('click', async () => {
      const { library } = await import('../../../core/library.js');
      await library.create({
        title: `${set.title} (Pass & Play Misses)`,
        type: set.type,
        items: misses,
        source: 'manual',
      });
      openDialog('Success', {}).body.innerHTML = '<p class="text-sm">Created new set from missed items!</p>';
    });
  }

  renderSetup();
}
