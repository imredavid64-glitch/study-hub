/**
 * Code Quest - Learn to code by doing.
 * Three worlds: HTML & CSS Island, JavaScript Jungle, Canvas Studio.
 * Adaptive difficulty, sandboxed execution, skill tracking, free-play playground.
 */

import { progress } from '../../core/progress';
import { esc, formatDuration } from '../../core/util';
import { icons, openDialog, toastSuccess, toastError, toastInfo, sfx, confetti } from '../../ui/kit';
import { worlds, getChallenge, getWorld, getChallengesForWorld, getNextChallenge } from '../../data/code-challenges';
import { loadProgress, saveProgress, getChallengeProgress, getChallengeStatus, recordAttempt, shouldOfferHint, getRecommendedChallenge, getSkillPanelData, getWorldProgress, UserProgress } from './adaptive';
import { createPlayground } from './playground';
import { runHTMLCSS, runJS, type RunResult, terminateSandbox } from './sandbox';
import { buildHighlightedHTML, type LanguageMode, handleTab, handleEnter, handleBracket, handleBackspace, syncScroll } from './editor';


// CSS for the code feature (injected once)
const STYLE_ID = 'code-feature-styles';
if (!document.getElementById(STYLE_ID)) {
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .code-editor-wrap { position: relative; }
    .code-gutter { position: absolute; left: 0; top: 0; bottom: 0; width: 50px; display: flex; flex-direction: column; }
    .code-gutter div { height: 1.6em; text-align: right; padding-right: 8px; }
    .code-highlight { position: absolute; left: 50px; right: 0; top: 0; bottom: 0; overflow: hidden; }
    .code-highlight .code-line { height: 1.6em; white-space: pre; }
    .code-highlight .line-num { display: inline-block; width: 50px; text-align: right; padding-right: 8px; color: var(--color-muted); user-select: none; }
    .code-textarea { position: absolute; left: 50px; right: 0; top: 0; bottom: 0; background: transparent; border: none; resize: none; outline: none; font-family: inherit; font-size: 13px; line-height: 1.6; padding: 8px 12px; color: var(--color-text); caret-color: var(--color-accent); tab-size: 2; }
    .world-card { transition: transform 0.2s, box-shadow 0.2s; }
    .world-card:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(0,0,0,0.1); }
    .world-card.locked { opacity: 0.5; pointer-events: none; }
    .challenge-node { transition: all 0.2s; }
    .challenge-node:hover { transform: scale(1.05); }
    .challenge-node.locked { opacity: 0.4; }
    .challenge-node.available { border-color: var(--color-accent); }
    .challenge-node.done { border-color: var(--color-success, #22c55e); }
    .star { color: #f59e0b; }
    .star.empty { color: var(--color-border); }
    .hint-toast { animation: slideIn 0.3s ease; }
    @keyframes slideIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    .canvas-preview { border: 2px solid var(--color-border); border-radius: 8px; background: #fafafa; }
    .canvas-preview.dark { background: #1f2937; }
    .skill-bar { height: 6px; border-radius: 3px; background: var(--color-border); overflow: hidden; }
    .skill-bar-fill { height: 100%; border-radius: 3px; transition: width 0.5s ease; }
    .split-view { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 768px) { .split-view { grid-template-columns: 1fr; } }
    .output-panel { min-height: 200px; max-height: 400px; }
    .test-result.pass { color: #22c55e; }
    .test-result.fail { color: #ef4444; }
    .console-line.error { color: #ef4444; }
    .console-line.warn { color: #f59e0b; }
    .console-line.log { color: var(--color-text); }
    .console-line.info { color: #3b82f6; }
    .tab-btn[aria-selected="true"] { color: var(--color-text) !important; border-bottom-color: var(--color-accent) !important; }
    .code-line { display: flex; }
    .hl-comment { color: #6b7280; font-style: italic; }
    .hl-keyword { color: #8b5cf6; font-weight: 600; }
    .hl-string { color: #22c55e; }
    .hl-number { color: #f59e0b; }
    .hl-type { color: #06b6d4; }
    .hl-property { color: #a855f7; }
    .hl-value { color: #ef4444; }
    .hl-tag { color: #8b5cf6; }
    .hl-entity { color: #06b6d4; }
    .hl-punct { color: var(--color-muted); }
    .hl-op { color: #f59e0b; }
    .hl-ident { color: var(--color-text); }
  `;
  document.head.appendChild(style);
}

export function codeFeature(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'h-full flex flex-col';
  root.id = 'code-feature';

  // State
  let userProgress: UserProgress | null = null;
  let currentView: 'map' | 'challenge' | 'playground' = 'map';
  let currentChallengeId: string | null = null;
  let currentWorldId: string = 'html-css';
  let challengeStartTime = 0;
  let hintsUsed = 0;
  let isFirstAttempt = true;

  // UI Refs
  let playgroundContainer: HTMLElement | null = null;

  async function init() {
    userProgress = await loadProgress();
    currentWorldId = userProgress.currentWorld;
    currentChallengeId = userProgress.currentChallenge;
    render();
  }

  function render() {
    if (!userProgress) return;

    root.innerHTML = `
      <div class="h-full flex flex-col">
        <!-- Header -->
        <header class="p-4 border-b border-[var(--color-border)] bg-[var(--color-panel)] flex-shrink-0">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 class="text-2xl font-bold text-[var(--color-text)]">Code Quest</h1>
              <p class="text-sm text-[var(--color-muted)] mt-1">Learn to code by doing — three worlds, adaptive challenges, real execution</p>
            </div>
            <div class="flex items-center gap-3">
              <div class="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--color-card)] border border-[var(--color-border)]">
                <i data-lucide="zap" class="w-4 h-4 text-amber-500"></i>
                <span class="font-mono font-semibold text-[var(--color-text)]">${userProgress.totalXP} XP</span>
              </div>
              <button id="playground-btn" class="btn-primary" data-lucide="terminal"><i data-lucide="terminal" class="w-4 h-4 mr-1"></i>Playground</button>
            </div>
          </div>

          <!-- World Tabs -->
          <div id="world-tabs" class="flex gap-2 mt-4 overflow-x-auto pb-2" role="tablist">
            ${worlds.map((world) => `
              <button role="tab" data-world="${world.id}" class="world-tab px-4 py-2 text-sm font-medium whitespace-nowrap rounded-lg transition-colors ${world.id === currentWorldId
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-card)]'
              }" aria-selected="${world.id === currentWorldId}" style="--world-color: ${world.color};">
                <i data-lucide="${world.icon}" class="w-4 h-4 inline mr-1"></i>${world.name}
              </button>
            `).join('')}
          </div>

          <!-- Progress Summary -->
          <div id="progress-summary" class="mt-3 grid grid-cols-3 gap-3 text-center">
            ${worlds.map(world => {
              const wp = getWorldProgress(userProgress!, world.id);
              return `
                <div class="p-3 rounded-xl bg-[var(--color-card)] border border-[var(--color-border)]">
                  <div class="text-xs text-[var(--color-muted)]">${world.name}</div>
                  <div class="font-bold text-[var(--color-text)]">${wp.completed}/${wp.total}</div>
                  <div class="text-xs text-amber-500 flex items-center justify-center gap-1">${'★'.repeat(Math.round(wp.starPercent / 20))}${'☆'.repeat(5 - Math.round(wp.starPercent / 20))} ${wp.starPercent}%</div>
                </div>
              `;
            }).join('')}
          </div>
        </header>

        <!-- Main Content -->
        <main class="flex-1 overflow-auto" id="code-main-content">
          ${currentView === 'map' ? renderMap() : currentView === 'challenge' ? renderChallenge() : ''}
        </main>

        <!-- Playground is rendered in-place when active -->
        <div id="playground-slot" class="hidden h-[600px]"></div>
      </div>
    `;

    playgroundContainer = root.querySelector('#playground-slot');

    attachListeners();
    icons();
  }

  function renderMap(): string {
    if (!userProgress) return '';
    const world = getWorld(currentWorldId)!;
    const challenges = getChallengesForWorld(currentWorldId);

    return `
      <div class="p-4 space-y-6">
        <!-- World Header -->
        <div class="flex items-center gap-4 p-4 rounded-2xl" style="background: linear-gradient(135deg, ${world.color}22, ${world.color}11); border: 1px solid ${world.color}44;">
          <div class="w-14 h-14 rounded-2xl flex items-center justify-center" style="background: ${world.color}22;">
            <i data-lucide="${world.icon}" class="w-7 h-7" style="color: ${world.color};"></i>
          </div>
          <div class="flex-1">
            <h2 class="text-xl font-bold text-[var(--color-text)]">${world.name}</h2>
            <p class="text-sm text-[var(--color-muted)] mt-1">${world.description}</p>
            <div class="mt-2 flex items-center gap-4 text-xs">
              <span class="flex items-center gap-1 text-[var(--color-muted)]">
                <i data-lucide="check-circle" class="w-3 h-3 text-emerald-500"></i>
                ${challenges.filter(c => getChallengeStatus(userProgress!, c.id) === 'done').length}/${challenges.length} completed
              </span>
              <span class="flex items-center gap-1 text-[var(--color-muted)]">
                <i data-lucide="star" class="w-3 h-3 text-amber-500"></i>
                ${challenges.reduce((sum, c) => sum + (getChallengeProgress(userProgress!, c.id).stars || 0), 0)}/${challenges.length * 3} stars
              </span>
            </div>
          </div>
          ${getRecommendedChallenge(userProgress) && getRecommendedChallenge(userProgress)!.challengeId !== currentChallengeId ? `
            <button id="continue-rec" class="btn-primary btn-sm whitespace-nowrap" data-lucide="play"><i data-lucide="play" class="w-4 h-4 mr-1"></i>Continue</button>
          ` : ''}
        </div>

        <!-- Quest Map - Visual Path -->
        <div class="relative" style="min-height: 400px;">
          <!-- Path line -->
          <svg class="absolute left-10 top-0 bottom-0 w-4" style="z-index: 0;" viewBox="0 0 16 400" preserveAspectRatio="none">
            <path d="M8,0 C8,100 8,200 8,300 C8,350 8,400 8,400" stroke="var(--color-border)" stroke-width="2" fill="none" stroke-dasharray="8,8" />
          </svg>

          <!-- Challenge Nodes -->
          <div class="relative pl-16 space-y-8" style="padding-top: 40px; padding-bottom: 40px;">
            ${challenges.map((challenge, index) => {
              const status = getChallengeStatus(userProgress!, challenge.id);
              const cp = getChallengeProgress(userProgress!, challenge.id);
              const stars = cp.stars || 0;
              const isCurrent = challenge.id === currentChallengeId;
              const available = status !== 'locked';

              return `
                <div class="challenge-node flex items-center gap-4 p-3 rounded-xl border-2 transition-all cursor-pointer ${status === 'locked' ? 'locked bg-[var(--color-panel)] border-[var(--color-border)]' : status === 'done' ? 'done bg-emerald-50 dark:bg-emerald-900/20 border-emerald-500' : 'available bg-[var(--color-card)] border-[var(--color-accent)]'}" data-challenge="${challenge.id}" ${!available ? 'aria-disabled="true"' : ''}>
                  <!-- Node marker -->
                  <div class="relative flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center border-2 z-10" style="background: ${status === 'done' ? '#22c55e' : status === 'available' ? 'var(--color-accent)' : 'var(--color-panel)'}; border-color: ${status === 'done' ? '#22c55e' : status === 'available' ? 'var(--color-accent)' : 'var(--color-border)'};">
                    ${status === 'done' ? '<i data-lucide="check" class="w-5 h-5 text-white"></i>' : `<span class="font-bold text-lg" style="color: ${status === 'available' ? 'white' : 'var(--color-muted)'}">${index + 1}</span>`}
                    ${isCurrent ? '<span class="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-amber-500 animate-pulse"></span>' : ''}
                  </div>

                  <!-- Challenge info -->
                  <div class="flex-1 min-w-0 ${status === 'locked' ? 'opacity-50' : ''}">
                    <div class="flex items-center gap-2">
                      <h3 class="font-semibold text-[var(--color-text)] truncate">${challenge.title}</h3>
                      <span class="badge badge-sm" style="background: ${challenge.difficulty === 1 ? 'var(--color-accent-soft)' : challenge.difficulty === 2 ? 'var(--color-warning-soft, #fef3c7)' : 'var(--color-danger-soft, #fee2e2)'}; color: ${challenge.difficulty === 1 ? 'var(--color-accent)' : challenge.difficulty === 2 ? '#f59e0b' : 'var(--color-danger)'};">
                        ${challenge.difficulty === 1 ? 'Beginner' : challenge.difficulty === 2 ? 'Intermediate' : 'Advanced'}
                      </span>
                    </div>
                    <p class="text-sm text-[var(--color-muted)] mt-1 truncate">${challenge.story}</p>
                    <div class="flex items-center gap-3 mt-2 text-xs">
                      <span class="flex items-center gap-1 text-[var(--color-muted)]">${challenge.xp} XP</span>
                      <span class="flex items-center gap-1 text-amber-500">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>
                      ${status === 'locked' ? '<span class="text-[var(--color-muted)]"><i data-lucide="lock" class="w-3 h-3 mr-1"></i>Locked</span>' : status === 'done' ? '<span class="text-emerald-500"><i data-lucide="check-circle" class="w-3 h-3 mr-1"></i>Completed</span>' : '<span class="text-[var(--color-accent)]"><i data-lucide="play" class="w-3 h-3 mr-1"></i>Start</span>'}
                    </div>
                  </div>

                  <!-- Arrow -->
                  <i data-lucide="chevron-right" class="w-5 h-5 text-[var(--color-muted)] flex-shrink-0 ${status === 'locked' ? 'opacity-50' : ''}"></i>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Skill Panel Preview -->
        <div class="card p-4">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-semibold text-[var(--color-text)] flex items-center gap-2"><i data-lucide="brain" class="w-5 h-5 text-[var(--color-accent)]"></i>Skill Levels</h3>
            <button id="open-skills" class="btn-ghost btn-sm">View All</button>
          </div>
          <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            ${getSkillPanelData(userProgress)
              .filter(s => s.attempts > 0)
              .sort((a, b) => b.level - a.level)
              .slice(0, 8)
              .map(skill => `
                <div class="p-3 rounded-lg bg-[var(--color-panel)]">
                  <div class="flex justify-between text-xs mb-1">
                    <span class="font-medium text-[var(--color-text)] capitalize">${skill.concept.replace(/-/g, ' ')}</span>
                    <span class="text-[var(--color-muted)]">${skill.level}%</span>
                  </div>
                  <div class="skill-bar">
                    <div class="skill-bar-fill" style="width: ${skill.level}%; background: linear-gradient(90deg, var(--color-accent), var(--color-accent-soft));"></div>
                  </div>
                  <div class="text-xs text-[var(--color-muted)] mt-1">${skill.attempts} attempts · ${skill.accuracy}% accuracy</div>
                </div>
              `).join('')}
          </div>
          ${Object.values(userProgress.skills).filter(s => s.attempts > 0).length === 0 ? '<p class="text-center text-[var(--color-muted)] py-4">Complete challenges to see your skill levels</p>' : ''}
        </div>

        <!-- Recommended Next -->
        ${(() => {
          const rec = getRecommendedChallenge(userProgress);
          if (rec && rec.challengeId !== currentChallengeId) {
            const ch = getChallenge(rec.challengeId)!;
            return `
              <div class="card p-4 border-2 border-[var(--color-accent)] bg-[var(--color-accent-soft)]">
                <div class="flex items-start gap-3">
                  <div class="w-10 h-10 rounded-xl bg-[var(--color-accent)] flex items-center justify-center shrink-0">
                    <i data-lucide="target" class="w-5 h-5 text-white"></i>
                  </div>
                  <div class="flex-1">
                    <h3 class="font-semibold text-[var(--color-text)]">Recommended: ${ch.title}</h3>
                    <p class="text-sm text-[var(--color-muted)] mt-1">${rec.reason}</p>
                    <button id="start-rec" data-challenge="${ch.id}" class="btn-primary btn-sm mt-2" data-lucide="play"><i data-lucide="play" class="w-4 h-4 mr-1"></i>Start Challenge</button>
                  </div>
                </div>
              </div>
            `;
          }
          return '';
        })()}
      </div>
    `;
  }

  function renderChallenge(): string {
    if (!userProgress || !currentChallengeId) return '';
    const challenge = getChallenge(currentChallengeId)!;
    const cp = getChallengeProgress(userProgress, currentChallengeId);
    const status = getChallengeStatus(userProgress, currentChallengeId);
    const world = getWorld(challenge.worldId)!;

    const mode = challenge.mode;
    const starterCode = challenge.starterCode;
    const isHTMLCSS = mode === 'html' || mode === 'css';
    const isCanvas = mode === 'canvas';

    return `
      <div class="h-full flex flex-col">
        <!-- Challenge Header -->
        <header class="p-4 border-b border-[var(--color-border)] bg-[var(--color-panel)] flex-shrink-0">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="flex items-center gap-3">
              <button id="back-to-map" class="btn-ghost p-2" data-lucide="arrow-left" aria-label="Back to map"><i data-lucide="arrow-left" class="w-5 h-5"></i></button>
              <div>
                <div class="flex items-center gap-2 text-sm">
                  <span class="px-2 py-0.5 rounded text-xs font-medium" style="background: ${world.color}22; color: ${world.color};">${world.name}</span>
                  <span class="text-[var(--color-muted)]">/</span>
                  <span class="font-medium text-[var(--color-text)]">${challenge.title}</span>
                </div>
                <p class="text-sm text-[var(--color-muted)] mt-1">${challenge.instructions}</p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <span class="badge ${cp.firstTry ? 'badge-success' : ''}">${cp.stars > 0 ? '★'.repeat(cp.stars) + '☆'.repeat(3 - cp.stars) : '☆☆☆'}</span>
              <button id="run-code" class="btn-primary" data-lucide="play"><i data-lucide="play" class="w-4 h-4 mr-1"></i>Run (Ctrl+Enter)</button>
            </div>
          </div>

          <!-- Hint Bar -->
          <div id="hint-bar" class="hidden mt-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
            <div class="flex items-start gap-3">
              <i data-lucide="lightbulb" class="w-5 h-5 text-amber-600 shrink-0 mt-0.5"></i>
              <div class="flex-1">
                <p class="font-medium text-amber-800 dark:text-amber-200" id="hint-text"></p>
                <div class="flex gap-2 mt-2">
                  <button id="use-hint" class="btn-secondary btn-sm">Use Hint</button>
                  <button id="dismiss-hint" class="btn-ghost btn-sm">Dismiss</button>
                </div>
              </div>
            </div>
          </div>
        </header>

        <!-- Main Split View -->
        <div class="flex-1 split-view overflow-hidden">
          <!-- Editor Panel -->
          <div class="flex flex-col min-w-0">
            <div class="flex items-center justify-between p-3 border-b border-[var(--color-border)] bg-[var(--color-panel)]">
              <div class="flex items-center gap-2">
                <i data-lucide="${mode === 'html' ? 'code' : mode === 'css' ? 'palette' : mode === 'js' ? 'braces' : 'palette'}" class="w-4 h-4 text-[var(--color-muted)]"></i>
                <span class="font-medium text-[var(--color-text)] capitalize">${mode === 'canvas' ? 'Canvas' : mode.toUpperCase()}</span>
                ${isHTMLCSS ? '<span class="badge badge-sm badge-accent">Live Preview</span>' : ''}
              </div>
              <div class="flex items-center gap-2">
                <span class="text-xs text-[var(--color-muted)]" id="editor-status">Ready</span>
              </div>
            </div>

            <div class="flex-1 code-editor-wrap relative" id="editor-wrap">
              <!-- Gutter -->
              <div class="code-gutter bg-[var(--color-panel)] border-r border-[var(--color-border)] select-none px-2 py-2 font-mono text-xs text-[var(--color-muted)] overflow-hidden" id="code-gutter" style="line-height: 1.6;"></div>
              <!-- Highlight Overlay -->
              <div class="code-highlight font-mono text-sm" id="code-highlight" style="line-height: 1.6; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;"></div>
              <!-- Textarea -->
              <textarea id="code-textarea" class="code-textarea" spellcheck="false" aria-label="${mode} editor" data-mode="${mode}">${esc(starterCode)}</textarea>
            </div>
          </div>

          <!-- Output/Preview Panel -->
          <div class="flex flex-col min-w-0">
            <div class="flex items-center justify-between p-3 border-b border-[var(--color-border)] bg-[var(--color-panel)]">
              <div class="flex items-center gap-2">
                <i data-lucide="${isHTMLCSS ? 'layout' : isCanvas ? 'image' : 'terminal'}" class="w-4 h-4 text-[var(--color-muted)]"></i>
                <span class="font-medium text-[var(--color-text)]">${isHTMLCSS ? 'Live Preview' : isCanvas ? 'Canvas Output' : 'Console Output'}</span>
              </div>
              <div class="flex items-center gap-2">
                <button id="clear-output" class="btn-ghost btn-sm" data-lucide="x-circle"><i data-lucide="x-circle" class="w-4 h-4"></i></button>
              </div>
            </div>

            <div class="flex-1 output-panel relative" id="output-panel">
              ${isHTMLCSS ? `
                <iframe id="preview-frame" class="w-full h-full border-0 bg-white" sandbox="allow-scripts" title="Live Preview"></iframe>
              ` : isCanvas ? `
                <div class="w-full h-full flex items-center justify-center">
                  <canvas id="canvas-output" class="canvas-preview max-w-full max-h-full" width="400" height="300"></canvas>
                </div>
                <div id="target-canvas-wrap" class="hidden absolute top-4 right-4">
                  <p class="text-xs text-[var(--color-muted)] text-center mb-1">Target</p>
                  <canvas id="target-canvas" class="canvas-preview" width="200" height="150"></canvas>
                </div>
              ` : `
                <div id="console-output" class="w-full h-full overflow-auto p-3 font-mono text-sm text-[var(--color-text)]"></div>
              `}
            </div>
          </div>
        </div>

        <!-- Footer Actions -->
        <footer class="p-4 border-t border-[var(--color-border)] bg-[var(--color-panel)] flex-shrink-0">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="flex items-center gap-3">
              <button id="show-hint" class="btn-secondary btn-sm" data-lucide="lightbulb"><i data-lucide="lightbulb" class="w-4 h-4 mr-1"></i>Hint (${hintsUsed}/${challenge.hints.length})</button>
              <button id="show-solution" class="btn-ghost btn-sm" data-lucide="key"><i data-lucide="key" class="w-4 h-4 mr-1"></i>Solution</button>
            </div>
            <div class="flex items-center gap-2">
              ${status === 'available' ? `
                <button id="submit-solution" class="btn-primary" data-lucide="check"><i data-lucide="check" class="w-4 h-4 mr-1"></i>Submit</button>
              ` : status === 'done' ? `
                <span class="text-emerald-500 font-medium flex items-center gap-1"><i data-lucide="check-circle" class="w-4 h-4"></i>Completed! ${cp.firstTry ? '<span class="badge badge-success">First Try</span>' : ''} ${cp.noHints ? '<span class="badge badge-accent">No Hints</span>' : ''}</span>
                <button id="next-challenge" class="btn-primary btn-sm" data-lucide="arrow-right"><i data-lucide="arrow-right" class="w-4 h-4 mr-1"></i>Next</button>
              ` : ''}
            </div>
          </div>
        </footer>
      </div>
    `;
  }

  function attachListeners() {
    // World tabs
    root.querySelectorAll<HTMLElement>('.world-tab').forEach(btn => {
      btn.addEventListener('click', () => switchWorld(btn.dataset.world!));
    });

    // Map interactions
    if (currentView === 'map') {
      root.querySelectorAll<HTMLElement>('.challenge-node:not(.locked)').forEach(node => {
        node.addEventListener('click', () => openChallenge(node.dataset.challenge!));
      });
      root.querySelector('#continue-rec')?.addEventListener('click', () => {
        const rec = getRecommendedChallenge(userProgress!);
        if (rec) openChallenge(rec.challengeId);
      });
      root.querySelector('#start-rec')?.addEventListener('click', (e) => openChallenge((e.target as HTMLElement).closest<HTMLElement>('[data-challenge]')?.dataset.challenge!));
      root.querySelector('#open-skills')?.addEventListener('click', showSkillsPanel);
    }

    // Challenge interactions
    if (currentView === 'challenge') {
      root.querySelector('#back-to-map')?.addEventListener('click', () => { currentView = 'map'; render(); });
      root.querySelector('#run-code')?.addEventListener('click', runCode);
      root.querySelector('#submit-solution')?.addEventListener('click', submitSolution);
      root.querySelector('#next-challenge')?.addEventListener('click', goToNextChallenge);
      root.querySelector('#show-hint')?.addEventListener('click', showNextHint);
      root.querySelector('#use-hint')?.addEventListener('click', useCurrentHint);
      root.querySelector('#dismiss-hint')?.addEventListener('click', () => { root.querySelector('#hint-bar')?.classList.add('hidden'); });
      root.querySelector('#show-solution')?.addEventListener('click', showSolution);
      root.querySelector('#clear-output')?.addEventListener('click', clearOutput);

      // Editor setup
      setupEditor();
    }

    // Playground
    root.querySelector('#playground-btn')?.addEventListener('click', togglePlayground);
  }

  function switchWorld(worldId: string) {
    currentWorldId = worldId;
    if (userProgress) userProgress.currentWorld = worldId;
    currentView = 'map';
    render();
  }

  function openChallenge(challengeId: string) {
    currentChallengeId = challengeId;
    currentView = 'challenge';
    if (userProgress) userProgress.currentChallenge = challengeId;
    challengeStartTime = Date.now();
    hintsUsed = 0;
    isFirstAttempt = true;
    render();
  }

  function goToNextChallenge() {
    if (!currentChallengeId || !userProgress) return;
    const next = getNextChallenge(currentChallengeId);
    if (next) {
      openChallenge(next.id);
    } else {
      // World complete - go to next world
      const worldOrder = ['html-css', 'javascript', 'canvas'];
      const currentIndex = worldOrder.indexOf(currentWorldId);
      if (currentIndex < worldOrder.length - 1) {
        switchWorld(worldOrder[currentIndex + 1]);
      } else {
        toastSuccess('🎉 All worlds completed! Try the Playground.');
        currentView = 'map';
        render();
      }
    }
  }

  // Editor setup
  function setupEditor() {
    const textarea = root.querySelector('#code-textarea') as HTMLTextAreaElement;
    const gutter = root.querySelector('#code-gutter') as HTMLElement;
    const highlight = root.querySelector('#code-highlight') as HTMLElement;

    if (!textarea || !gutter || !highlight) return;

    const mode = textarea.dataset.mode as LanguageMode;

    function updateHighlight() {
      const lines = textarea.value.split('\n');
      highlight.innerHTML = buildHighlightedHTML(lines, mode);
      gutter.innerHTML = lines.map((_, i) => `<div>${i + 1}</div>`).join('');
      syncScroll(textarea, gutter);
    }

    let composing = false;
    textarea.addEventListener('compositionstart', () => { composing = true; });
    textarea.addEventListener('compositionend', () => { composing = false; updateHighlight(); });

    textarea.addEventListener('input', () => {
      if (!composing) updateHighlight();
    });

    textarea.addEventListener('scroll', () => syncScroll(textarea, gutter));

    textarea.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const result = handleTab({
          value: textarea.value,
          cursorStart: textarea.selectionStart,
          cursorEnd: textarea.selectionEnd,
        }, e.shiftKey);
        textarea.value = result.value;
        textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
        updateHighlight();
      } else if (e.key === 'Enter') {
        const result = handleEnter({
          value: textarea.value,
          cursorStart: textarea.selectionStart,
          cursorEnd: textarea.selectionEnd,
        });
        textarea.value = result.value;
        textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
        updateHighlight();
      } else if (['(', '[', '{', '"', "'", '`'].includes(e.key)) {
        const result = handleBracket({
          value: textarea.value,
          cursorStart: textarea.selectionStart,
          cursorEnd: textarea.selectionEnd,
        }, e.key);
        if (result) {
          e.preventDefault();
          textarea.value = result.value;
          textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
          updateHighlight();
        }
      } else if (e.key === 'Backspace') {
        const result = handleBackspace({
          value: textarea.value,
          cursorStart: textarea.selectionStart,
          cursorEnd: textarea.selectionEnd,
        });
        if (result) {
          e.preventDefault();
          textarea.value = result.value;
          textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
          updateHighlight();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        runCode();
      }
    });

    // Initial highlight
    updateHighlight();
    textarea.focus();
  }

  async function runCode() {
    if (!currentChallengeId || !userProgress) return;
    const challenge = getChallenge(currentChallengeId)!;
    const textarea = root.querySelector('#code-textarea') as HTMLTextAreaElement;
    const code = textarea?.value || '';
    const statusEl = root.querySelector('#editor-status') as HTMLElement;

    statusEl.textContent = 'Running...';
    sfx.play('tick');

    try {
      let result: RunResult;
      if (challenge.mode === 'html' || challenge.mode === 'css') {
        const html = challenge.mode === 'html' ? code : challenge.starterCode;
        const css = challenge.mode === 'css' ? code : '';
        const js = ''; // JS not editable in HTML/CSS challenges yet
        result = await runHTMLCSS(html, css, js);
        renderHTMLPreview();
      } else if (challenge.mode === 'canvas') {
        result = await runJS(code, true);
        renderCanvasOutput(result);
      } else {
        result = await runJS(code, false);
        renderConsoleOutput(result);
      }

      // Check for adaptive hint
      const timeSpent = Date.now() - challengeStartTime;
      const hint = shouldOfferHint(userProgress, currentChallengeId, timeSpent);
      if (hint && hintsUsed < challenge.hints.length) {
        showHintBar(hint);
      }

      statusEl.textContent = result.error ? 'Error' : 'Done';
    } catch (err) {
      statusEl.textContent = 'Error';
      toastError('Execution failed: ' + (err instanceof Error ? err.message : String(err)));
    }
  }

  function renderHTMLPreview() {
    const frame = root.querySelector('#preview-frame') as HTMLIFrameElement;
    if (!frame) return;

    // We need to re-run with the actual HTML/CSS to show in iframe
    // The runHTMLCSS already returns result, but we need the actual rendered page
    // For simplicity, we'll inject the result into the iframe
    const challenge = getChallenge(currentChallengeId!)!;
    const textarea = root.querySelector('#code-textarea') as HTMLTextAreaElement;
    const code = textarea?.value || '';

    const html = challenge.mode === 'html' ? code : challenge.starterCode;
    const css = challenge.mode === 'css' ? code : '';
    const js = '';

    const fullHTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 10px; font-family: system-ui, sans-serif; background: #fff; }
    ${css}
  </style>
</head>
<body>
  ${html}
  <script>
    const consoleBuffer = [];
    ['log','error','warn','info'].forEach(level => {
      const orig = console[level];
      console[level] = (...args) => {
        consoleBuffer.push({ type: level, args: args.map(a => { try { return JSON.parse(JSON.stringify(a)); } catch { return String(a); } }) });
        orig.apply(console, args);
      };
    });
    window.test = {
      assertEqual: (a, e, n) => console.log('%c✓ ' + n, 'color:green', a, e),
      assertTrue: (a, n) => console.log('%c✓ ' + n, 'color:green', a),
      assertFalse: (a, n) => console.log('%c✓ ' + n, 'color:green', a)
    };
    try { ${js} } catch (err) { console.error(err); }
    setTimeout(() => {
      parent.postMessage({ type: 'previewResult', console: consoleBuffer }, '*');
    }, 100);
  <\/script>
</body>
</html>`;

    frame.srcdoc = fullHTML;
  }

  function renderCanvasOutput(result: RunResult) {
    const canvas = root.querySelector('#canvas-output') as HTMLCanvasElement;
    if (!canvas) return;

    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw shapes
    if (result.shapes) {
      drawShapes(ctx, result.shapes);
    }

    // Render console output below
    renderConsoleOutput(result);
  }

  function drawShapes(ctx: CanvasRenderingContext2D, shapes: any[]) {
    for (const shape of shapes) {
      drawShape(ctx, shape);
    }
  }

  function drawShape(ctx: CanvasRenderingContext2D, shape: any) {
    ctx.save();
    const opacity = shape.opacity ?? 1;
    ctx.globalAlpha = opacity;

    switch (shape.type) {
      case 'Rect':
        ctx.fillStyle = shape.fill || 'transparent';
        if (shape.border) { ctx.strokeStyle = shape.border; ctx.lineWidth = shape.borderWidth || 1; }
        ctx.fillRect(shape.x - (shape.width/2), shape.y - (shape.height/2), shape.width, shape.height);
        if (shape.border) ctx.strokeRect(shape.x - (shape.width/2), shape.y - (shape.height/2), shape.width, shape.height);
        break;
      case 'Circle':
        ctx.beginPath();
        ctx.arc(shape.x, shape.y, shape.radius, 0, Math.PI * 2);
        ctx.fillStyle = shape.fill || 'transparent';
        ctx.fill();
        if (shape.border) { ctx.strokeStyle = shape.border; ctx.lineWidth = shape.borderWidth || 1; ctx.stroke(); }
        break;
      case 'Line':
        ctx.beginPath();
        ctx.moveTo(shape.x1, shape.y1);
        ctx.lineTo(shape.x2, shape.y2);
        ctx.strokeStyle = shape.stroke || shape.fill || 'black';
        ctx.lineWidth = shape.strokeWidth || 2;
        ctx.stroke();
        break;
      case 'Polygon':
        if (shape.points && shape.points.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(shape.points[0][0], shape.points[0][1]);
          for (let i = 1; i < shape.points.length; i++) {
            ctx.lineTo(shape.points[i][0], shape.points[i][1]);
          }
          ctx.closePath();
          ctx.fillStyle = shape.fill || 'transparent';
          ctx.fill();
          if (shape.border) { ctx.strokeStyle = shape.border; ctx.lineWidth = shape.borderWidth || 1; ctx.stroke(); }
        }
        break;
      case 'Label':
        ctx.font = `${shape.fontSize || 14}px system-ui`;
        ctx.fillStyle = shape.fill || 'black';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(shape.text, shape.x, shape.y);
        break;
      case 'Group':
        if (shape.children) {
          for (const child of shape.children) {
            drawShape(ctx, child);
          }
        }
        break;
    }
    ctx.restore();
  }

  function renderConsoleOutput(result: RunResult) {
    const consoleEl = root.querySelector('#console-output') as HTMLElement;
    if (!consoleEl) return;

    let html = '';
    if (result.error) {
      html += `<div class="console-line error">✗ ${esc(result.error.message)}${result.error.line ? ` (line ${result.error.line})` : ''}</div>`;
      if (result.error.stack) {
        html += `<details class="mt-1"><summary class="text-xs text-[var(--color-muted)]">Stack</summary><pre class="text-xs mt-1 whitespace-pre-wrap">${esc(result.error.stack)}</pre></details>`;
      }
    }
    if (result.console && result.console.length > 0) {
      for (const msg of result.console) {
        const colorClass = msg.type === 'error' ? 'error' : msg.type === 'warn' ? 'warn' : msg.type === 'info' ? 'info' : 'log';
        const args = msg.args.map(a => typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a)).join(' ');
        html += `<div class="console-line ${colorClass}">[${msg.type}] ${esc(args)}</div>`;
      }
    }
    if (result.tests && result.tests.length > 0) {
      html += '<div class="mt-2 font-medium">Tests:</div>';
      for (const test of result.tests) {
        const passClass = test.passed ? 'pass' : 'fail';
        const icon = test.passed ? '✓' : '✗';
        html += `<div class="test-result ${passClass} mt-1">${icon} ${esc(test.name)}`;
        if (!test.passed && test.message) html += ` — ${esc(test.message)}`;
        html += `</div>`;
      }
    }
    if (!html) html = '<span class="text-[var(--color-muted)]">No output. Add console.log or tests.</span>';
    consoleEl.innerHTML = html;
  }

  function clearOutput() {
    const challenge = getChallenge(currentChallengeId!);
    if (!challenge) return;

    if (challenge.mode === 'html' || challenge.mode === 'css') {
      const frame = root.querySelector('#preview-frame') as HTMLIFrameElement;
      if (frame) frame.srcdoc = '';
    } else if (challenge.mode === 'canvas') {
      const canvas = root.querySelector('#canvas-output') as HTMLCanvasElement;
      if (canvas) {
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#fafafa';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    } else {
      const consoleEl = root.querySelector('#console-output') as HTMLElement;
      if (consoleEl) consoleEl.innerHTML = '<span class="text-[var(--color-muted)]">Output cleared.</span>';
    }
  }

  function showHintBar(hint: { text: string; unlockAfter: number }) {
    const hintBar = root.querySelector('#hint-bar') as HTMLElement;
    const hintText = root.querySelector('#hint-text') as HTMLElement;
    if (hintBar && hintText) {
      hintText.textContent = hint.text;
      hintBar.classList.remove('hidden');
    }
  }

  function showNextHint() {
    if (!currentChallengeId || !userProgress) return;
    const challenge = getChallenge(currentChallengeId)!;
    if (hintsUsed < challenge.hints.length) {
      const hint = challenge.hints[hintsUsed];
      showHintBar(hint);
      hintsUsed++;
      root.querySelector('#show-hint')?.setAttribute('data-hints', `${hintsUsed}/${challenge.hints.length}`);
    }
  }

  function useCurrentHint() {
    const hintBar = root.querySelector('#hint-bar') as HTMLElement;
    if (hintBar) hintBar.classList.add('hidden');
  }

  function showSolution() {
    if (!currentChallengeId) return;
    const challenge = getChallenge(currentChallengeId)!;
    const dialog = openDialog('Model Solution');
    dialog.body.innerHTML = `
      <p class="text-sm text-[var(--color-muted)] mb-3">Study the solution, then close this to try again.</p>
      <pre class="bg-[var(--color-panel)] border border-[var(--color-border)] rounded-lg p-4 overflow-auto text-sm font-mono max-h-96"><code>${esc(challenge.solution)}</code></pre>
      <div class="mt-3 flex justify-end">
        <button class="btn-primary" data-close>Got it</button>
      </div>
    `;
    dialog.body.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  }

  async function submitSolution() {
    if (!currentChallengeId || !userProgress) return;
    const challenge = getChallenge(currentChallengeId)!;
    const textarea = root.querySelector('#code-textarea') as HTMLTextAreaElement;
    const code = textarea?.value || '';

    const statusEl = root.querySelector('#editor-status') as HTMLElement;
    statusEl.textContent = 'Checking...';

    // Run tests
    let result: RunResult;
    if (challenge.mode === 'html' || challenge.mode === 'css') {
      const html = challenge.mode === 'html' ? code : challenge.starterCode;
      const css = challenge.mode === 'css' ? code : '';
      result = await runHTMLCSS(html, css, '');
    } else if (challenge.mode === 'canvas') {
      result = await runJS(code, true);
    } else {
      result = await runJS(code, false);
    }

    const allPassed = result.tests.length > 0 && result.tests.every(t => t.passed) && !result.error;
    const timeSpent = Date.now() - challengeStartTime;

    const { progress: newProgress, starsEarned, xpEarned, leveledUp } = recordAttempt(
      userProgress,
      currentChallengeId,
      allPassed,
      hintsUsed,
      isFirstAttempt
    );
    userProgress = newProgress;
    await saveProgress(userProgress);

    if (allPassed) {
      sfx.play('win');
      confetti(50);
      progress.award(xpEarned, 'code');
      progress.minutes(timeSpent / 60000);
      progress.answered(true, 1);

      toastSuccess(`Challenge complete! +${xpEarned} XP ${starsEarned > 1 ? `· ${starsEarned} stars` : ''}`);
      if (leveledUp.length > 0) {
        toastInfo(`Skill level up: ${leveledUp.map(s => s.replace(/-/g, ' ')).join(', ')}`);
      }

      // Show stars earned
      const cp = getChallengeProgress(userProgress, currentChallengeId);
      renderStarsCelebration(cp.stars);

      currentView = 'challenge'; // Stay to show completion
      render();
    } else {
      sfx.play('wrong');
      progress.answered(false, 1);
      progress.minutes(timeSpent / 60000);

      const errorMsg = result.error ? result.error.message : result.tests.find(t => !t.passed)?.message || 'Some tests failed';
      toastError(`Not quite right: ${errorMsg}`);

      isFirstAttempt = false;
      statusEl.textContent = 'Try again';
    }
  }

  function renderStarsCelebration(stars: number) {
    const container = document.createElement('div');
    container.className = 'fixed inset-0 z-50 flex items-center justify-center pointer-events-none';
    container.innerHTML = `
      <div class="flex gap-2" style="animation: popIn 0.5s ease, fadeOut 0.5s ease 2s forwards;">
        ${Array.from({ length: stars }, (_, i) => `
          <i data-lucide="star" class="w-12 h-12 text-amber-500" style="animation-delay: ${i * 0.15}s; filter: drop-shadow(0 0 10px #f59e0b);"></i>
        `).join('')}
      </div>
      <style>
        @keyframes popIn { from { transform: scale(0); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        @keyframes fadeOut { to { transform: scale(1.5); opacity: 0; } }
      </style>
    `;
    document.body.appendChild(container);
    icons();
    setTimeout(() => container.remove(), 2500);
  }

  function togglePlayground() {
    const slot = root.querySelector('#playground-slot') as HTMLElement;
    const mainContent = root.querySelector('#code-main-content') as HTMLElement;
    const btn = root.querySelector('#playground-btn') as HTMLButtonElement;

    if (slot.classList.contains('hidden')) {
      // Show playground
      slot.classList.remove('hidden');
      mainContent.classList.add('hidden');
      btn.innerHTML = '<i data-lucide="map" class="w-4 h-4 mr-1"></i>Quest Map';

      // Create playground if not exists
      if (!playgroundContainer?.querySelector('[data-playground]')) {
        const playground = createPlayground();
        playground.setAttribute('data-playground', 'true');
        playgroundContainer!.appendChild(playground);
      }
    } else {
      // Hide playground
      slot.classList.add('hidden');
      mainContent.classList.remove('hidden');
      btn.innerHTML = '<i data-lucide="terminal" class="w-4 h-4 mr-1"></i>Playground';
    }
    icons();
  }

  function showSkillsPanel() {
    if (!userProgress) return;
    const dialog = openDialog('Skill Panel', { wide: true });
    const skills = getSkillPanelData(userProgress).filter(s => s.attempts > 0);

    dialog.body.innerHTML = `
      <div class="space-y-3 max-h-96 overflow-auto">
        ${skills.length === 0 ? `
          <p class="text-center text-[var(--color-muted)] py-8">Complete challenges to see your skill levels</p>
        ` : skills.map(skill => `
          <div class="p-4 rounded-xl bg-[var(--color-card)] border border-[var(--color-border)]">
            <div class="flex justify-between items-center mb-2">
              <h4 class="font-medium text-[var(--color-text)] capitalize">${skill.concept.replace(/-/g, ' ')}</h4>
              <span class="text-sm font-semibold text-[var(--color-accent)]">${skill.level}%</span>
            </div>
            <div class="skill-bar mb-2">
              <div class="skill-bar-fill" style="width: ${skill.level}%; background: linear-gradient(90deg, var(--color-accent), var(--color-accent-soft));"></div>
            </div>
            <div class="flex justify-between text-xs text-[var(--color-muted)]">
              <span>${skill.attempts} attempts</span>
              <span>${skill.accuracy}% accuracy</span>
              <span>${skill.lastPracticed ? 'Last: ' + formatDuration(Date.now() - skill.lastPracticed) + ' ago' : 'Never'}</span>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  // Cleanup on unmount
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      terminateSandbox();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Initialize
  init();

  return root;
}