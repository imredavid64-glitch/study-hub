import { state, subscribeToState } from '../../core/state.js';
import { router } from '../../core/router.js';
import { eventBus } from '../../core/events.js';
import type { StudySession, Task, Goal, VirtualForest, VirtualTree, AmbientSoundType } from '../../core/types.js';
import { toastSuccess } from '../../ui/components/Toast.js';
import { createIcons } from '../../ui/icons.js';
import { TREE_SPECIES, AMBIENT_SOUNDS } from '../../core/config.js';

type TreeSpeciesId = (typeof TREE_SPECIES)[number]['id'];
type AmbientSoundId = AmbientSoundType;

class AmbientAudioPlayer {
  private ctx: AudioContext | null = null;
  private noiseNode: AudioNode | null = null;
  private gainNode: GainNode | null = null;
  private oscNodes: OscillatorNode[] = [];
  private binauralGain: GainNode | null = null;

  private init(): void {
    if (!this.ctx) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioContextClass();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  play(mode: AmbientSoundType, volume: number = 0.4): void {
    this.stop();
    this.init();
    if (!this.ctx) return;

    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.setValueAtTime(volume, this.ctx.currentTime);
    this.gainNode.connect(this.ctx.destination);

    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const whiteNoise = this.ctx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;
    whiteNoise.loop = true;
    this.noiseNode = whiteNoise;

    if (mode === 'off') {
      return;
    }

    // Rain - lowpass filtered noise
    if (mode === 'rain') {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(800, this.ctx.currentTime);
      whiteNoise.connect(filter);
      filter.connect(this.gainNode);
    }
    // Forest - bandpass with slight modulation
    else if (mode === 'forest') {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(600, this.ctx.currentTime);
      filter.Q.setValueAtTime(2, this.ctx.currentTime);
      whiteNoise.connect(filter);
      filter.connect(this.gainNode);
    }
    // Cafe - pink noise style with high frequency rolloff
    else if (mode === 'cafe') {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2000, this.ctx.currentTime);
      whiteNoise.connect(filter);
      filter.connect(this.gainNode);

      // Add occasional cafe sounds (subtle)
      const cafeOsc = this.ctx.createOscillator();
      cafeOsc.frequency.setValueAtTime(200, this.ctx.currentTime);
      cafeOsc.type = 'sine';
      const cafeGain = this.ctx.createGain();
      cafeGain.gain.setValueAtTime(0.01, this.ctx.currentTime);
      cafeOsc.connect(cafeGain);
      cafeGain.connect(this.gainNode);
      cafeOsc.start();
      this.oscNodes.push(cafeOsc);
    }
    // White noise
    else if (mode === 'white-noise') {
      whiteNoise.connect(this.gainNode);
    }
    // Ocean waves - bandpass with slow LFO
    else if (mode === 'waves') {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(400, this.ctx.currentTime);
      filter.Q.setValueAtTime(1.8, this.ctx.currentTime);

      const lfo = this.ctx.createOscillator();
      lfo.frequency.setValueAtTime(0.12, this.ctx.currentTime);
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.setValueAtTime(250, this.ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      this.oscNodes.push(lfo);

      whiteNoise.connect(filter);
      filter.connect(this.gainNode);
    }
    // Binaural beats - requires stereo
    else if (mode.startsWith('binaural')) {
      this.playBinaural(mode, volume);
      return;
    }
    // Lo-fi beats - simple rhythm
    else if (mode === 'lofi') {
      this.playLoFi(volume);
      return;
    }

    whiteNoise.start();
  }

  private playBinaural(mode: AmbientSoundId, volume: number): void {
    if (!this.ctx) return;

    // Binaural beats require stereo panning
    const baseFreq = 200; // Base carrier frequency
    let beatFreq = 10; // Default alpha

    if (mode === 'binaural-beta') beatFreq = 20; // 14-30Hz
    else if (mode === 'binaural-alpha') beatFreq = 10; // 8-14Hz
    else if (mode === 'binaural-theta') beatFreq = 6; // 4-8Hz

    // Left ear
    const oscL = this.ctx.createOscillator();
    oscL.frequency.setValueAtTime(baseFreq, this.ctx.currentTime);
    oscL.type = 'sine';
    const gainL = this.ctx.createGain();
    gainL.gain.setValueAtTime(volume * 0.3, this.ctx.currentTime);
    const panL = this.ctx.createStereoPanner();
    panL.pan.setValueAtTime(-1, this.ctx.currentTime);
    oscL.connect(gainL);
    gainL.connect(panL);
    panL.connect(this.ctx.destination);
    oscL.start();
    this.oscNodes.push(oscL);

    // Right ear - slightly different frequency creates binaural beat
    const oscR = this.ctx.createOscillator();
    oscR.frequency.setValueAtTime(baseFreq + beatFreq, this.ctx.currentTime);
    oscR.type = 'sine';
    const gainR = this.ctx.createGain();
    gainR.gain.setValueAtTime(volume * 0.3, this.ctx.currentTime);
    const panR = this.ctx.createStereoPanner();
    panR.pan.setValueAtTime(1, this.ctx.currentTime);
    oscR.connect(gainR);
    gainR.connect(panR);
    panR.connect(this.ctx.destination);
    oscR.start();
    this.oscNodes.push(oscR);

    // Add subtle noise bed
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = (Math.random() * 2 - 1) * 0.1;
    }
    const whiteNoise = this.ctx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;
    whiteNoise.loop = true;
    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(volume * 0.2, this.ctx.currentTime);
    whiteNoise.connect(noiseGain);
    noiseGain.connect(this.ctx.destination);
    whiteNoise.start();
    this.noiseNode = whiteNoise;
  }

  private playLoFi(volume: number): void {
    if (!this.ctx) return;

    // Simple lo-fi beat pattern
    const kick = () => {
      const osc = this.ctx!.createOscillator();
      osc.frequency.setValueAtTime(60, this.ctx!.currentTime);
      osc.frequency.exponentialRampToValueAtTime(30, this.ctx!.currentTime + 0.3);
      osc.type = 'sine';
      const gain = this.ctx!.createGain();
      gain.gain.setValueAtTime(volume * 0.5, this.ctx!.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx!.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(this.ctx!.destination);
      osc.start();
      osc.stop(this.ctx!.currentTime + 0.3);
    };

    const snare = () => {
      const bufferSize = this.ctx!.sampleRate * 0.2;
      const noiseBuffer = this.ctx!.createBuffer(1, bufferSize, this.ctx!.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      const source = this.ctx!.createBufferSource();
      source.buffer = noiseBuffer;
      const gain = this.ctx!.createGain();
      gain.gain.setValueAtTime(volume * 0.2, this.ctx!.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx!.currentTime + 0.15);
      const filter = this.ctx!.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2000, this.ctx!.currentTime);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx!.destination);
      source.start();
      source.stop(this.ctx!.currentTime + 0.15);
    };

    // Play pattern every 1.5 seconds (80 BPM)
    const playPattern = () => {
      kick();
      setTimeout(() => kick(), 375);
      setTimeout(() => snare(), 750);
      setTimeout(() => kick(), 1125);
      setTimeout(() => snare(), 1500);
    };

    playPattern();
    const interval = setInterval(playPattern, 1500);
    this.oscNodes.push({ stop: () => clearInterval(interval) } as any);
  }

  stop(): void {
    if (this.noiseNode) {
      try { (this.noiseNode as any).stop(); } catch (e) {}
      this.noiseNode.disconnect();
      this.noiseNode = null;
    }
    this.oscNodes.forEach(node => {
      try {
        if (node && typeof node === 'object' && 'stop' in node) {
          (node as any).stop();
        }
      } catch (e) {}
    });
    this.oscNodes = [];
    if (this.gainNode) {
      this.gainNode.disconnect();
      this.gainNode = null;
    }
    if (this.binauralGain) {
      this.binauralGain.disconnect();
      this.binauralGain = null;
    }
  }
}

const ambientAudio = new AmbientAudioPlayer();

// Virtual Forest Feature
function getTreeSpecies(id: TreeSpeciesId) {
  return TREE_SPECIES.find(s => s.id === id) || TREE_SPECIES[0];
}

function getTreeStage(tree: VirtualTree): 'seed' | 'sprout' | 'young' | 'mature' | 'ancient' | 'withered' {
  const progress = tree.focusMinutes / tree.requiredMinutes;
  if (!tree.isAlive) return 'withered';
  if (progress >= 1) return tree.focusMinutes >= tree.requiredMinutes * 4 ? 'ancient' : 'mature';
  if (progress >= 0.66) return 'young';
  if (progress >= 0.33) return 'sprout';
  return 'seed';
}

function calculateRequiredMinutes(speciesId: TreeSpeciesId, treeCount: number): number {
  const species = getTreeSpecies(speciesId);
  // Base minutes + scaling with tree count (diminishing returns)
  return species.growthMinutes + Math.floor(treeCount * 2);
}

function getNextUnlockedSpecies(forest: VirtualForest): typeof TREE_SPECIES[number] | null {
  const totalHours = forest.totalFocusHours;
  const unlocked = TREE_SPECIES.filter(s => s.unlockHours <= totalHours && !forest.unlockedSpecies.includes(s.id));
  return unlocked.length > 0 ? unlocked[0] : null;
}

function plantTree(forest: VirtualForest, sessionMinutes: number, sessionId?: string): VirtualTree {
  // Determine which species to plant based on unlocked species
  let speciesId: TreeSpeciesId = 'oak';
  for (const species of TREE_SPECIES) {
    if (forest.unlockedSpecies.includes(species.id) && species.unlockHours <= forest.totalFocusHours) {
      speciesId = species.id;
    }
  }

  const treeCount = forest.trees.filter(t => t.isAlive).length;
  const requiredMinutes = calculateRequiredMinutes(speciesId, treeCount);

  const newTree: VirtualTree = {
    id: 'tree-' + Date.now(),
    userId: forest.userId,
    species: speciesId,
    stage: 'seed',
    plantedAt: Date.now(),
    focusMinutes: sessionMinutes,
    requiredMinutes,
    sessionId,
    isAlive: true,
    xpReward: getTreeSpecies(speciesId).xpReward,
    coinsReward: getTreeSpecies(speciesId).coinsReward,
  };

  forest.trees.push(newTree);
  return newTree;
}

function initializeVirtualForest(userId: string): VirtualForest {
  return {
    userId,
    trees: [],
    totalFocusHours: 0,
    unlockedSpecies: ['oak'], // Start with oak unlocked
    coins: 0,
    currentStreak: 0,
    longestStreak: 0,
    ambientSound: 'rain',
  };
}

function renderForestPreview(forest: VirtualForest): string {
  const aliveTrees = forest.trees.filter(t => t.isAlive);
  const deadTrees = forest.trees.filter(t => !t.isAlive);
  const nextSpecies = getNextUnlockedSpecies(forest);

  if (aliveTrees.length === 0 && deadTrees.length === 0) {
    return `
      <div class="text-center py-8 text-[var(--color-muted)]">
        <p class="text-4xl mb-2">🌱</p>
        <p class="font-medium">Your forest is empty</p>
        <p class="text-xs mt-1">Complete a focus session to plant your first tree!</p>
      </div>
    `;
  }

  const stageEmoji: Record<string, string> = {
    seed: '🌱',
    sprout: '🌿',
    young: '🌳',
    mature: '🌲',
    ancient: '🌳',
    withered: '🪵',
  };

  const speciesInfo: Record<string, { emoji: string; name: string }> = {
    oak: { emoji: '🌳', name: 'Oak' },
    pine: { emoji: '🌲', name: 'Pine' },
    cherry: { emoji: '🌸', name: 'Cherry Blossom' },
    willow: { emoji: '🌿', name: 'Willow' },
    maple: { emoji: '🍁', name: 'Maple' },
    bamboo: { emoji: '🎋', name: 'Bamboo' },
    redwood: { emoji: '🌲', name: 'Redwood' },
    bonsai: { emoji: '🪴', name: 'Bonsai' },
  };

  return `
    <div class="flex items-center justify-between mb-3">
      <div class="flex items-center gap-2">
        <span class="text-lg">${speciesInfo[aliveTrees[aliveTrees.length - 1]?.species || 'oak']?.emoji || '🌳'}</span>
        <span class="font-semibold text-[var(--color-text)]">${aliveTrees.length} tree${aliveTrees.length !== 1 ? 's' : ''} growing</span>
      </div>
      <div class="text-right">
        <p class="text-xs text-[var(--color-muted)]">${Math.floor(forest.totalFocusHours)}h total focus</p>
        <p class="text-xs text-[var(--color-warning)]">${forest.coins} 🪙</p>
      </div>
    </div>
    <div class="flex gap-2 overflow-x-auto pb-2" style="scrollbar-width: thin;">
      ${aliveTrees.slice(-5).map(tree => {
        const species = speciesInfo[tree.species];
        const stage = getTreeStage(tree);
        const progress = Math.min(100, Math.round((tree.focusMinutes / tree.requiredMinutes) * 100));
        return `
          <div class="flex-shrink-0 w-24 text-center">
            <div class="text-3xl mb-1">${stageEmoji[stage]}${species?.emoji || ''}</div>
            <p class="text-[10px] font-medium text-[var(--color-text)]">${species?.name || tree.species}</p>
            <div class="w-full bg-[var(--color-border)]/50 h-1.5 rounded-full mt-1">
              <div class="bg-[var(--color-accent)] h-1.5 rounded-full" style="width: ${progress}%"></div>
            </div>
            <p class="text-[9px] text-[var(--color-muted)] mt-0.5">${progress}%</p>
          </div>
        `;
      }).join('')}
    </div>
    ${nextSpecies ? `
      <div class="pt-2 border-t border-[var(--color-border)] flex items-center justify-between">
        <span class="text-xs text-[var(--color-muted)]">Next unlock:</span>
        <span class="px-2 py-1 text-xs font-medium rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
          ${nextSpecies.emoji} ${nextSpecies.name} at ${nextSpecies.unlockHours}h
        </span>
      </div>
    ` : ''}
  `;
}

function renderForestView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in';
  container.id = 'forest-view';

  const render = () => {
    const forest = state.getState().virtualForest || initializeVirtualForest('local-user');
    const aliveTrees = forest.trees.filter(t => t.isAlive);
    const deadTrees = forest.trees.filter(t => !t.isAlive);

    container.innerHTML = `
      <div class="flex items-center justify-between">
        <div>
          <h1 class="text-2xl font-bold text-[var(--color-text)]">Your Virtual Forest 🌲</h1>
          <p class="text-[var(--color-muted)]">Every focus session grows your ecosystem</p>
        </div>
        <div class="flex items-center gap-3">
          <span class="px-3 py-1 text-sm font-bold bg-[var(--color-warning)]/20 text-[var(--color-warning)] rounded-full">${forest.coins} 🪙</span>
          <span class="px-3 py-1 text-sm font-bold bg-[var(--color-accent-soft)]/20 text-[var(--color-accent)] rounded-full">${Math.floor(forest.totalFocusHours)}h focus</span>
        </div>
      </div>

      <div class="card p-6">
        <div class="card-header flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-[var(--color-border)]">
          <div>
            <div class="card-title">Forest Overview</div>
            <div class="card-description">${aliveTrees.length} living trees · ${deadTrees.length} withered</div>
          </div>
          <div class="flex gap-2">
            <button id="plant-tree-btn" class="btn-primary" data-lucide="plus">Plant Tree</button>
          </div>
        </div>

        <div class="card-content">
          ${aliveTrees.length === 0 && deadTrees.length === 0 ? `
            <div class="text-center py-12">
              <p class="text-6xl mb-4">🌱</p>
              <h3 class="text-lg font-bold text-[var(--color-text)] mb-2">Your forest awaits</h3>
              <p class="text-[var(--color-muted)] mb-6">Complete a focus session to plant your first oak tree!</p>
              <button id="start-first-session" class="btn-primary px-6 py-3" data-lucide="play">Start Focus Session</button>
            </div>
          ` : `
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4" id="tree-grid">
              ${aliveTrees.map(tree => renderTreeCard(tree, true)).join('')}
              ${deadTrees.map(tree => renderTreeCard(tree, false)).join('')}
            </div>
          `}
        </div>
      </div>

      <!-- Unlocked Species Gallery -->
      <div class="card p-6">
        <div class="card-header pb-3 border-b border-[var(--color-border)]">
          <div class="card-title">Discovered Species</div>
          <div class="card-description">${forest.unlockedSpecies.length} / ${TREE_SPECIES.length} unlocked</div>
        </div>
        <div class="card-content">
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3" id="species-gallery">
            ${TREE_SPECIES.map(species => {
              const unlocked = forest.unlockedSpecies.includes(species.id);
              return `
                <div class="p-4 rounded-xl text-center ${unlocked ? 'bg-[var(--color-panel)] border border-[var(--color-border)]' : 'bg-[var(--color-border)]/50 border border-dashed border-[var(--color-border)] opacity-50'}">
                  <div class="text-4xl mb-2">${species.emoji}</div>
                  <p class="font-medium text-sm ${unlocked ? 'text-[var(--color-text)]' : 'text-[var(--color-muted)]'}">${species.name}</p>
                  <p class="text-[10px] ${unlocked ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'} mt-1">
                    ${unlocked ? 'Unlocked' : `${species.unlockHours}h focus to unlock`}
                  </p>
                  ${unlocked ? `<p class="text-[10px] text-[var(--color-muted)] mt-1">${species.growthMinutes}min growth</p>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      <!-- Ambient Soundscape -->
      <div class="card p-6">
        <div class="card-header pb-3 border-b border-[var(--color-border)]">
          <div class="card-title flex items-center gap-2">
            <i data-lucide="headphones" class="w-5 h-5 text-[var(--color-accent)]"></i>
            <span>Focus Soundscapes</span>
          </div>
          <div class="card-description">Immersive audio for deep work</div>
        </div>
        <div class="card-content">
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2" id="soundscape-grid">
            ${AMBIENT_SOUNDS.map(sound => `
              <button data-sound="${sound.id}" class="soundscape-btn p-3 rounded-xl text-left transition-all hover:shadow-md ${forest.ambientSound === sound.id ? 'bg-[var(--color-accent-soft)] border border-[var(--color-accent)]' : 'bg-[var(--color-panel)] border border-[var(--color-border)]'}">
                <i data-lucide="${sound.icon}" class="w-5 h-5 mb-1 ${forest.ambientSound === sound.id ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'}"></i>
                <p class="text-xs font-medium ${forest.ambientSound === sound.id ? 'text-[var(--color-accent)]' : 'text-[var(--color-text)]'}">${sound.name}</p>
              </button>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    // Tree click handlers
    container.querySelectorAll<HTMLElement>('.tree-card').forEach(card => {
      card.addEventListener('click', () => {
        const treeId = (card as HTMLElement).dataset.treeId;
        if (treeId) showTreeDetails(treeId);
      });
    });

    // Plant tree button
    container.querySelector('#plant-tree-btn')?.addEventListener('click', () => {
      // Quick plant a tree (simulates 25 min session)
      const forest = state.getState().virtualForest || initializeVirtualForest('local-user');
      plantTree(forest, 25);
      state.setState({ virtualForest: forest });
      toastSuccess('Planted a new tree! 🌱');
      render();
    });

    // Start first session
    container.querySelector('#start-first-session')?.addEventListener('click', () => {
      router.navigate('today');
      setTimeout(() => {
        const timerStart = document.querySelector('#timer-start') as HTMLButtonElement;
        timerStart?.click();
      }, 100);
    });

    // Soundscape buttons
    container.querySelectorAll<HTMLElement>('.soundscape-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const soundId = (btn as HTMLElement).dataset.sound as AmbientSoundId;
        const forest = state.getState().virtualForest || initializeVirtualForest('local-user');
        forest.ambientSound = soundId;
        state.setState({ virtualForest: forest });
        ambientAudio.play(soundId);
        toastSuccess(`Playing ${soundId.replace('-', ' ')}`);
        render();
      });
    });

    createIcons();
  };

  function renderTreeCard(tree: VirtualTree, isAlive: boolean): string {
    const species = getTreeSpecies(tree.species);
    const stage = getTreeStage(tree);
    const progress = Math.min(100, Math.round((tree.focusMinutes / tree.requiredMinutes) * 100));
    const stageEmojis: Record<string, string> = { seed: '🌱', sprout: '🌿', young: '🌳', mature: '🌲', ancient: '🌳', withered: '🪵' };

    return `
      <div class="tree-card p-4 rounded-xl text-center cursor-pointer transition-all hover:shadow-lg ${isAlive ? 'bg-[var(--color-panel)] border border-[var(--color-border)]' : 'bg-[var(--color-border)]/50 border border-dashed border-[var(--color-border)] opacity-70'}" data-tree-id="${tree.id}">
        <div class="text-4xl mb-2">${stageEmojis[stage]}${species.emoji}</div>
        <p class="font-medium text-sm text-[var(--color-text)]">${species.name}</p>
        <p class="text-[10px] text-[var(--color-muted)] mt-1">${stage.charAt(0).toUpperCase() + stage.slice(1)}</p>
        <div class="w-full bg-[var(--color-border)]/50 h-1.5 rounded-full mt-2">
          <div class="bg-[var(--color-accent)] h-1.5 rounded-full" style="width: ${progress}%"></div>
        </div>
        <p class="text-[9px] text-[var(--color-muted)] mt-1">${tree.focusMinutes} / ${tree.requiredMinutes} min</p>
        ${isAlive && tree.stage === 'mature' ? `<span class="inline-block mt-2 px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-500/20 text-emerald-500">Mature! +${tree.xpReward} XP</span>` : ''}
        ${!isAlive ? `<span class="inline-block mt-2 px-2 py-0.5 text-[10px] font-bold rounded-full bg-red-500/20 text-red-500">Withered</span>` : ''}
      </div>
    `;
  }

  function showTreeDetails(treeId: string) {
    const forest = state.getState().virtualForest || initializeVirtualForest('local-user');
    const tree = forest.trees.find(t => t.id === treeId);
    if (!tree) return;

    const species = getTreeSpecies(tree.species);
    const stage = getTreeStage(tree);
    const plantedDate = new Date(tree.plantedAt).toLocaleDateString();

    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in';
    modal.innerHTML = `
      <div class="w-full max-w-md p-6 rounded-2xl bg-[var(--color-card)] border border-[var(--color-border)] shadow-2xl space-y-4 animate-slide-up">
        <div class="flex items-center justify-between">
          <h3 class="font-bold text-lg text-[var(--color-text)]">${species.emoji} ${species.name} Tree</h3>
          <button class="p-1 text-[var(--color-muted)] hover:text-[var(--color-text)]" data-close>&times;</button>
        </div>
        <div class="text-center py-4">
          <div class="text-6xl">${getTreeStage(tree) === 'withered' ? '🪵' : '🌳'}</div>
          <p class="text-sm text-[var(--color-muted)] mt-2">Stage: ${stage.charAt(0).toUpperCase() + stage.slice(1)}</p>
        </div>
        <div class="space-y-2 text-sm">
          <div class="flex justify-between"><span class="text-[var(--color-muted)]">Planted</span><span class="font-medium">${plantedDate}</span></div>
          <div class="flex justify-between"><span class="text-[var(--color-muted)]">Focus Time</span><span class="font-medium">${tree.focusMinutes} min</span></div>
          <div class="flex justify-between"><span class="text-[var(--color-muted)]">Required</span><span class="font-medium">${tree.requiredMinutes} min</span></div>
          <div class="flex justify-between"><span class="text-[var(--color-muted)]">Progress</span><span class="font-medium">${Math.min(100, Math.round((tree.focusMinutes / tree.requiredMinutes) * 100))}%</span></div>
          <div class="flex justify-between pt-2 border-t border-[var(--color-border)]"><span class="text-[var(--color-muted)]">Rewards</span><span class="font-medium text-[var(--color-warning)]">+${tree.xpReward} XP · +${tree.coinsReward} 🪙</span></div>
        </div>
        ${tree.isAlive && tree.stage === 'mature' && !tree.maturedAt ? `
          <button class="btn-primary w-full" data-claim>Claim Rewards</button>
        ` : tree.isAlive ? `
          <button class="btn-secondary w-full" disabled>Keep growing...</button>
        ` : ''}
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('[data-close]')?.addEventListener('click', () => modal.remove());
    modal.querySelector('[data-claim]')?.addEventListener('click', () => {
      state.addXP(tree.xpReward);
      tree.maturedAt = Date.now();
      forest.coins += tree.coinsReward;
      state.setState({ virtualForest: forest });
      toastSuccess(`Claimed +${tree.xpReward} XP and +${tree.coinsReward} coins!`);
      modal.remove();
      render();
    });

    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  render();
  return container;
}

export function todayFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in';
  container.id = 'today-feature';

  container.innerHTML = `
    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" id="metrics-grid"></div>
    <div class="grid gap-4 lg:grid-cols-3" id="main-grid">
      <section class="lg:col-span-2 space-y-4" id="primary-section"></section>
      <section class="space-y-4" id="secondary-section"></section>
    </div>
  `;

  const metricsGrid = container.querySelector('#metrics-grid') as HTMLDivElement;
  const primarySection = container.querySelector('#primary-section') as HTMLElement;
  const secondarySection = container.querySelector('#secondary-section') as HTMLElement;

  function render(): void {
    const { user, settings } = state.getState();
    const sessions = getRecentSessions();
    const tasks = getTodaysTasks();
    const goals = getActiveGoals();

    renderMetrics(metricsGrid, sessions, tasks, user);
    renderPrimarySection(primarySection, sessions, tasks, goals, settings);
    renderSecondarySection(secondarySection, tasks, goals);
    createIcons();
  }

  function renderMetrics(grid: HTMLDivElement, sessions: StudySession[], tasks: Task[], user: any): void {
    const weekMins = sessions.filter(s => Date.now() - s.startedAt < 7 * 86400000).reduce((sum, s) => sum + s.actualMinutes, 0);
    const completedTasks = tasks.filter(t => t.status === 'done').length;
    const streak = state.getStudyStreak();

    const metrics = [
      { label: 'Study Time (7d)', value: `${Math.round(weekMins / 60 * 10) / 10}h`, icon: 'clock', trend: '+12%' },
      { label: 'Tasks Done', value: `${completedTasks}/${tasks.length}`, icon: 'check-circle', trend: completedTasks > 0 ? '+3' : '' },
      { label: 'Streak', value: `${streak} day${streak !== 1 ? 's' : ''}`, icon: 'flame', trend: streak > 3 ? '🔥' : '' },
      { label: 'XP Level', value: user ? `${user.xp} XP` : '0 XP', icon: 'star', trend: '+50' },
    ];

    grid.innerHTML = metrics.map(m => `
      <div class="card p-5 hover:shadow-[var(--shadow-md)] transition-shadow">
        <div class="flex items-start justify-between">
          <div>
            <p class="text-sm text-[var(--color-muted)]">${m.label}</p>
            <p class="text-2xl font-bold text-[var(--color-text)] mt-1">${m.value}</p>
            ${m.trend ? `<p class="text-xs text-[var(--color-success)] mt-1">${m.trend}</p>` : ''}
          </div>
          <div class="w-10 h-10 rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)] flex items-center justify-center">
            <i data-lucide="${m.icon}" class="w-5 h-5"></i>
          </div>
        </div>
      </div>
    `).join('');
  }

  function renderPrimarySection(section: HTMLElement, _sessions: StudySession[], tasks: Task[], goals: Goal[], settings: any): void {
    const nextAction = getNextAction(tasks, goals);

    section.innerHTML = `
      ${nextAction ? `
        <div class="card p-5 border-l-4 border-[var(--color-accent)] bg-[var(--color-accent-soft)]/50">
          <div class="flex items-start justify-between gap-4">
            <div class="flex-1">
              <div class="flex items-center gap-2 mb-2">
                <span class="px-2 py-0.5 text-xs font-medium rounded-full bg-[var(--color-accent)] text-white">${nextAction.type}</span>
                <h3 class="font-semibold text-[var(--color-text)]">Suggested: ${nextAction.title}</h3>
              </div>
              <p class="text-sm text-[var(--color-muted)]">${nextAction.reason}</p>
            </div>
            <button data-action="${nextAction.action}" class="btn-primary shrink-0">${nextAction.buttonText}</button>
          </div>
        </div>
      ` : ''}

      <div class="card p-6 space-y-4">
        <div class="card-header flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-[var(--color-border)] pb-3">
          <div>
            <div class="card-title">Focus Timer</div>
            <div class="card-description">Pomodoro sprint with synthesized ambient sound</div>
          </div>
          <div class="flex gap-2">
            <button id="open-forest-view" class="btn-secondary btn-sm" title="View your Virtual Forest"><i data-lucide="trees" class="w-4 h-4 mr-1"></i>Forest</button>
            <button id="open-fullscreen-focus" class="btn-secondary btn-sm" title="Distraction-free Fullscreen Focus"><i data-lucide="maximize" class="w-4 h-4 mr-1"></i>Fullscreen</button>
          </div>
        </div>

        <div class="card-content space-y-6">
          <div id="timer-display" class="text-center py-4">
            <div class="text-6xl font-mono font-bold text-[var(--color-text)]" id="timer-time">${settings.sessionMinutes}:00</div>
            <div class="text-sm text-[var(--color-muted)] mt-2" id="timer-status">Ready to focus</div>
          </div>

          <div class="flex items-center justify-center gap-3" id="timer-controls">
            <button id="timer-start" class="btn-primary w-32" data-lucide="play">Start</button>
            <button id="timer-pause" class="btn-secondary w-32 hidden" data-lucide="pause">Pause</button>
            <button id="timer-reset" class="btn-ghost" data-lucide="rotate-ccw">Reset</button>
          </div>

          <!-- Ambient Audio Selector -->
          <div class="pt-4 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-3 text-sm">
            <div class="flex items-center gap-2">
              <i data-lucide="headphones" class="w-4 h-4 text-[var(--color-accent)]"></i>
              <span class="text-xs font-semibold text-[var(--color-muted)]">Ambient Sound:</span>
              <select id="ambient-sound-select" class="px-2.5 py-1 text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]">
                <option value="off">Off (Silent)</option>
                <option value="rain">Soft Rain</option>
                <option value="forest">Forest Ambience</option>
                <option value="cafe">Coffee Shop</option>
                <option value="white-noise">White Noise</option>
                <option value="binaural-beta">Focus (Beta 14-30Hz)</option>
                <option value="binaural-alpha">Relax (Alpha 8-14Hz)</option>
                <option value="binaural-theta">Deep Focus (Theta 4-8Hz)</option>
                <option value="lofi">Lo-Fi Beats</option>
                <option value="waves">Ocean Waves</option>
              </select>
            </div>
            <span class="text-xs text-[var(--color-muted)] font-mono">Synthesized via Web Audio</span>
          </div>
        </div>
      </div>

      ${tasks.length > 0 ? `
        <div class="card">
          <div class="card-header">
            <div class="card-title">Today's Tasks</div>
            <div class="card-description">${tasks.filter(t => t.status !== 'done').length} remaining</div>
          </div>
          <div class="card-content">
            <ul class="space-y-2" id="tasks-list"></ul>
          </div>
        </div>
      ` : ''}
    `;

    const tasksList = section.querySelector('#tasks-list');
    if (tasksList && tasks.length > 0) {
      tasksList.innerHTML = tasks.slice(0, 5).map(task => `
        <li class="flex items-center gap-3 p-3 rounded-lg hover:bg-[var(--color-border)]/50 transition-colors">
          <input type="checkbox" ${task.status === 'done' ? 'checked' : ''} data-task-id="${task.id}" class="w-5 h-5 accent-[var(--color-accent)]">
          <div class="flex-1 min-w-0">
            <p class="font-medium text-[var(--color-text)] ${task.status === 'done' ? 'line-through text-[var(--color-muted)]' : ''}">${task.title}</p>
            <p class="text-xs text-[var(--color-muted)]">${task.subject} · ~${task.estimatedMinutes}min</p>
          </div>
          <span class="badge-${task.priority}">${task.priority}</span>
        </li>
      `).join('');

      tasksList.querySelectorAll<HTMLElement>('input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', (e) => {
          const target = e.target as HTMLInputElement;
          const taskId = target.dataset.taskId;
          if (taskId) {
            state.updateTask(taskId, { status: target.checked ? 'done' : 'todo' });
            eventBus.emit({ type: 'TASK_COMPLETED', payload: { task: { id: taskId, status: target.checked ? 'done' : 'todo' } as any } });
            toastSuccess(target.checked ? 'Task completed! +15 XP' : 'Task reopened');
            render();
          }
        });
      });
    }

    const timerStart = section.querySelector('#timer-start') as HTMLButtonElement;
    const timerPause = section.querySelector('#timer-pause') as HTMLButtonElement;
    const timerReset = section.querySelector('#timer-reset') as HTMLButtonElement;
    const timerTime = section.querySelector('#timer-time') as HTMLDivElement;
    const timerStatus = section.querySelector('#timer-status') as HTMLDivElement;
    const ambientSelect = section.querySelector('#ambient-sound-select') as HTMLSelectElement;

    let timerInterval: number;
    let timeLeft = settings.sessionMinutes * 60;

    ambientSelect?.addEventListener('change', (e) => {
      const mode = (e.target as HTMLSelectElement).value as any;
      if (mode === 'off') {
        ambientAudio.stop();
      } else {
        ambientAudio.play(mode);
        toastSuccess(`Playing ${mode} ambient background sound`);
      }
    });

    function updateTimerDisplay(): void {
      const mins = Math.floor(timeLeft / 60);
      const secs = timeLeft % 60;
      timerTime.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    timerStart.addEventListener('click', () => {
      timerStart.classList.add('hidden');
      timerPause.classList.remove('hidden');
      timerStatus.textContent = 'Focusing...';

      if (ambientSelect && ambientSelect.value !== 'off') {
        ambientAudio.play(ambientSelect.value as any);
      }

      let active = true;
      timerInterval = window.setInterval(() => {
        if (!active) return;
        timeLeft--;
        updateTimerDisplay();
        if (timeLeft <= 0) {
          clearInterval(timerInterval);
          ambientAudio.stop();
          timerComplete();
        }
      }, 1000);

      return () => { active = false; };
    });

    timerPause.addEventListener('click', () => {
      clearInterval(timerInterval);
      ambientAudio.stop();
      timerStart.classList.remove('hidden');
      timerPause.classList.add('hidden');
      timerStart.textContent = 'Resume';
      timerStatus.textContent = 'Paused';
    });

    timerReset.addEventListener('click', () => {
      clearInterval(timerInterval);
      ambientAudio.stop();
      timeLeft = settings.sessionMinutes * 60;
      updateTimerDisplay();
      timerStart.classList.remove('hidden');
      timerPause.classList.add('hidden');
      timerStart.textContent = 'Start';
      timerStatus.textContent = 'Ready to focus';
    });

    function timerComplete(): void {
      timerStart.classList.remove('hidden');
      timerPause.classList.add('hidden');
      timerStart.textContent = 'Start';
      timerStatus.textContent = 'Session complete! Great work!';

      const sessionData = {
        subject: tasks.length > 0 ? tasks[0].subject : 'General Study',
        mode: 'custom' as const,
        plannedMinutes: settings.sessionMinutes,
        actualMinutes: settings.sessionMinutes,
        quality: 8 as const,
        startedAt: Date.now() - settings.sessionMinutes * 60000,
        endedAt: Date.now(),
      };

      const session = state.addStudySession(sessionData);

      // Plant/grow tree in Virtual Forest
      let forest = state.getState().virtualForest || initializeVirtualForest('local-user');
      const newTree = plantTree(forest, settings.sessionMinutes, session.id);
      forest.totalFocusHours += settings.sessionMinutes / 60;

      // Check for new species unlocks
      const nextUnlock = getNextUnlockedSpecies(forest);
      if (nextUnlock && !forest.unlockedSpecies.includes(nextUnlock.id)) {
        forest.unlockedSpecies.push(nextUnlock.id);
        toastSuccess(`New species unlocked: ${nextUnlock.emoji} ${nextUnlock.name}!`);
      }

      state.setState({ virtualForest: forest });

      toastSuccess(`${settings.sessionMinutes}min focus session completed! +${Math.round(settings.sessionMinutes * 1.5)} XP · 🌱 ${newTree.xpReward} bonus XP!`);
      state.addXP(newTree.xpReward);
      navigator.vibrate?.([200, 100, 200]);
      render();
    }

    section.querySelector('#open-fullscreen-focus')?.addEventListener('click', () => {
      openFullscreenFocus(timeLeft, settings.sessionMinutes, tasks);
    });

    section.querySelector('#open-forest-view')?.addEventListener('click', () => {
      openForestView();
    });

    section.querySelectorAll<HTMLElement>('[data-action]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const target = e.currentTarget as HTMLButtonElement;
        const action = target.dataset.action;
        if (action === 'start-timer') {
          timerStart.click();
        } else if (action === 'open-plan') {
          router.navigate('plan');
        } else if (action === 'open-learn') {
          router.navigate('learn');
        }
      });
    });
  }

  function openFullscreenFocus(initialTimeLeft: number, sessionMinutes: number, tasks: Task[]): void {
    const existing = document.getElementById('fullscreen-focus-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'fullscreen-focus-overlay';
    overlay.className = 'fixed inset-0 z-[120] bg-black text-white flex flex-col justify-between p-8 animate-fade-in';

    let fsTimeLeft = initialTimeLeft;
    let fsInterval: number;

    overlay.innerHTML = `
      <div class="flex justify-between items-center">
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded-full bg-[var(--color-accent)] animate-ping"></span>
          <span class="font-bold text-sm tracking-wide uppercase text-gray-300">Fullscreen Focus Mode</span>
        </div>
        <button id="close-fs" class="px-3 py-1.5 rounded-lg border border-gray-700 hover:bg-gray-800 text-xs font-mono text-gray-400 hover:text-white">Exit (ESC)</button>
      </div>

      <div class="text-center space-y-6">
        <div class="text-8xl sm:text-9xl font-mono font-extrabold tracking-tight text-white" id="fs-clock">
          ${Math.floor(fsTimeLeft / 60)}:${(fsTimeLeft % 60).toString().padStart(2, '0')}
        </div>
        <p class="text-lg text-gray-400 font-medium" id="fs-task">
          Focus: ${tasks.length > 0 ? tasks[0].title : 'Deep Study Session'}
        </p>
        <div class="flex justify-center gap-4 pt-4">
          <button id="fs-start" class="btn-primary px-8 py-3 rounded-full text-base font-bold">Start Sprint</button>
          <button id="fs-pause" class="btn-secondary px-8 py-3 rounded-full text-base font-bold hidden">Pause</button>
        </div>
      </div>

      <div class="flex justify-between items-center text-xs text-gray-500">
        <span>Session length: ${sessionMinutes} minutes</span>
        <span>Study Hub Focus Protocol</span>
      </div>
    `;

    document.body.appendChild(overlay);

    const clock = overlay.querySelector('#fs-clock') as HTMLDivElement;
    const startBtn = overlay.querySelector('#fs-start') as HTMLButtonElement;
    const pauseBtn = overlay.querySelector('#fs-pause') as HTMLButtonElement;
    const closeBtn = overlay.querySelector('#close-fs') as HTMLButtonElement;

    const updateFsDisplay = () => {
      const mins = Math.floor(fsTimeLeft / 60);
      const secs = fsTimeLeft % 60;
      clock.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    startBtn.addEventListener('click', () => {
      startBtn.classList.add('hidden');
      pauseBtn.classList.remove('hidden');
      let active = true;
      fsInterval = window.setInterval(() => {
        if (!active) return;
        fsTimeLeft--;
        updateFsDisplay();
        if (fsTimeLeft <= 0) {
          clearInterval(fsInterval);
          ambientAudio.stop();
          state.addStudySession({
            subject: tasks.length > 0 ? tasks[0].subject : 'General Study',
            mode: 'custom',
            plannedMinutes: sessionMinutes,
            actualMinutes: sessionMinutes,
            quality: 8,
            startedAt: Date.now() - sessionMinutes * 60000,
            endedAt: Date.now(),
          });
          toastSuccess('Fullscreen focus sprint completed! +50 XP');
          overlay.remove();
          render();
        }
      }, 1000);
    });

    pauseBtn.addEventListener('click', () => {
      clearInterval(fsInterval);
      startBtn.classList.remove('hidden');
      pauseBtn.classList.add('hidden');
      startBtn.textContent = 'Resume';
    });

    const exitFs = () => {
      if (fsInterval) clearInterval(fsInterval);
      overlay.remove();
      render();
    };

    closeBtn.addEventListener('click', exitFs);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitFs();
        document.removeEventListener('keydown', handleEsc);
      }
    };
    document.addEventListener('keydown', handleEsc);
  }

  function openForestView(): void {
    const forestView = renderForestView();
    const existing = document.getElementById('forest-view-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'forest-view-overlay';
    overlay.className = 'fixed inset-0 z-[110] bg-[var(--color-bg)] flex flex-col';
    overlay.innerHTML = `
      <div class="sticky top-0 z-10 bg-[var(--color-bg)]/95 backdrop-blur-sm border-b border-[var(--color-border)] p-4 flex items-center justify-between">
        <h2 class="text-xl font-bold text-[var(--color-text)]">Virtual Forest</h2>
        <button id="close-forest-view" class="btn-ghost p-2" data-lucide="x">Close</button>
      </div>
      <div class="flex-1 overflow-auto" id="forest-view-content"></div>
    `;

    document.body.appendChild(overlay);
    const content = overlay.querySelector('#forest-view-content') as HTMLElement;
    content.appendChild(forestView);

    overlay.querySelector('#close-forest-view')?.addEventListener('click', () => {
      overlay.remove();
    });

    // Close on Escape
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        overlay.remove();
        document.removeEventListener('keydown', handleEsc);
      }
    };
    document.addEventListener('keydown', handleEsc);

    createIcons();
  }

  function getNextAction(tasks: Task[], goals: Goal[]): { type: string; title: string; reason: string; action: string; buttonText: string } | null {
    if (tasks.length === 0 && goals.length === 0) {
      return { type: 'Setup', title: 'Add your first goal', reason: 'Goals help you stay focused and track progress', action: 'open-plan', buttonText: 'Create Goal' };
    }
    const pendingTasks = tasks.filter(t => t.status !== 'done');
    if (pendingTasks.length > 0) {
      const task = pendingTasks[0];
      return { type: 'Task', title: task.title, reason: `Due ${task.dueDate ? new Date(task.dueDate).toLocaleDateString() : 'soon'}`, action: 'start-timer', buttonText: 'Start Session' };
    }
    if (goals.length > 0) {
      const goal = goals[0];
      return { type: 'Goal', title: goal.title, reason: `${Math.ceil((goal.deadline - Date.now()) / 86400000)} days left`, action: 'open-plan', buttonText: 'View Plan' };
    }
    return null;
  }

  function renderSecondarySection(section: HTMLElement, _tasks: Task[], goals: Goal[]): void {
    const forest = state.getState().virtualForest || initializeVirtualForest('local-user');

    section.innerHTML = `
      <div class="card">
        <div class="card-header flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-[var(--color-border)] pb-3">
          <div>
            <div class="card-title flex items-center gap-2">
              <span class="text-xl">🌲</span>
              <span>Virtual Forest</span>
            </div>
            <div class="card-description">Grow trees with every focus session</div>
          </div>
          <button id="open-forest" class="btn-secondary btn-sm">View Forest</button>
        </div>
        <div class="card-content">
          <div class="space-y-4" id="forest-preview">
            ${renderForestPreview(forest)}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Streak Calendar</div>
          <div class="card-description">Last 4 weeks</div>
        </div>
        <div class="card-content">
          <div class="grid grid-cols-7 gap-1 text-center" id="streak-calendar"></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Quick Actions</div>
        </div>
        <div class="card-content">
          <div class="grid grid-cols-2 gap-2">
            <button data-nav="learn" class="btn-secondary p-4 text-left hover:bg-[var(--color-border)]">
              <i data-lucide="book-open" class="w-5 h-5 mb-2 text-[var(--color-accent)]"></i>
              <p class="font-medium">Study</p>
              <p class="text-xs text-[var(--color-muted)]">Flashcards, Quiz, Recall</p>
            </button>
            <button data-nav="plan" class="btn-secondary p-4 text-left hover:bg-[var(--color-border)]">
              <i data-lucide="target" class="w-5 h-5 mb-2 text-[var(--color-accent)]"></i>
              <p class="font-medium">Plan</p>
              <p class="text-xs text-[var(--color-muted)]">Goals & Tasks</p>
            </button>
            <button data-nav="notes" class="btn-secondary p-4 text-left hover:bg-[var(--color-border)]">
              <i data-lucide="pen-tool" class="w-5 h-5 mb-2 text-[var(--color-accent)]"></i>
              <p class="font-medium">Notes</p>
              <p class="text-xs text-[var(--color-muted)]">Capture ideas</p>
            </button>
            <button data-nav="analytics" class="btn-secondary p-4 text-left hover:bg-[var(--color-border)]">
              <i data-lucide="bar-chart" class="w-5 h-5 mb-2 text-[var(--color-accent)]"></i>
              <p class="font-medium">Analytics</p>
              <p class="text-xs text-[var(--color-muted)]">Track progress</p>
            </button>
          </div>
        </div>
      </div>

      ${goals.length > 0 ? `
        <div class="card">
          <div class="card-header">
            <div class="card-title">Active Goals</div>
          </div>
          <div class="card-content">
            <ul class="space-y-2" id="goals-list"></ul>
          </div>
        </div>
      ` : ''}
    `;

    const streakCalendar = section.querySelector('#streak-calendar') as HTMLDivElement;
    if (streakCalendar) {
      const today = new Date();
      streakCalendar.innerHTML = Array.from({ length: 28 }, (_, i) => {
        const date = new Date(today);
        date.setDate(date.getDate() - (27 - i));
        const dateStr = date.toDateString();
        const hasSession = getRecentSessions().some(s => new Date(s.startedAt).toDateString() === dateStr);
        const isToday = i === 27;
        return `
          <div class="relative aspect-square rounded-lg ${hasSession ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-border)]'} ${isToday ? 'ring-2 ring-[var(--color-accent)]' : ''}"
               title="${date.toLocaleDateString()}${hasSession ? ' · Studied' : ''}">
            <span class="text-xs ${hasSession ? 'text-white' : 'text-[var(--color-muted)]'}">${date.getDate()}</span>
          </div>
        `;
      }).join('');
    }

    const goalsList = section.querySelector('#goals-list');
    if (goalsList && goals.length > 0) {
      goalsList.innerHTML = goals.slice(0, 3).map(goal => `
        <li class="p-3 rounded-lg bg-[var(--color-border)]/30">
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium text-[var(--color-text)]">${goal.title}</p>
              <p class="text-xs text-[var(--color-muted)]">${goal.subject} · ${Math.ceil((goal.deadline - Date.now()) / 86400000)}d left</p>
            </div>
            <div class="w-20">
              <progress value="${goal.progress}" max="100" class="w-full h-2"></progress>
            </div>
          </div>
        </li>
      `).join('');
    }

    section.querySelectorAll<HTMLElement>('[data-nav]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const target = e.currentTarget as HTMLButtonElement;
        router.navigate(target.dataset.nav as any);
      });
    });
  }

  function getRecentSessions(): StudySession[] {
    return state.getState().sessions;
  }

  function getTodaysTasks(): Task[] {
    return state.getState().tasks;
  }

  function getActiveGoals(): Goal[] {
    return state.getState().goals.filter(g => g.status === 'active');
  }

  render();

  subscribeToState(s => s.currentTab, (tab) => {
    if (tab === 'today') render();
  });

  return container;
}
