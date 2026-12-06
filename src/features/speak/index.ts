/**
 * Speak Module — speaking, listening and pronunciation practice.
 * Inspired by Speakology (speak out loud, get feedback) and LanguageNUT (audio-driven activities).
 */
import { router } from '../../core/router.js';
import { library, type StudySet } from '../../core/library.js';
import { mastery } from '../../core/mastery.js';
import { progress } from '../../core/progress.js';
import { ai, AIUnavailableError } from '../../core/ai.js';
import { esc, formatDuration, clamp } from '../../core/util.js';
import { speak, listen, canSpeak, canListen, SetPicker, icons, pageHeader, emptyState, progressBar, openDialog, toastSuccess, toastError, toastInfo, sfx } from '../../ui/kit.js';
import { scorePronunciation, getScoreFeedback, type AlignmentResult } from './scoring.js';
import { gradeDictation, type DictationResult, formatDiffHtml, getDictationFeedback } from './dictation.js';
import { computeMetrics, generateSummary, getSpeakingGrade, type SpeakingMetrics } from './metrics.js';
import { buildListeningQuiz, gradeListeningAnswer, type ListeningQuestion, type ListeningMode, getModeLabel } from './listening.js';
import { calculateLoopDuration, generateShadowingTimeline, type ShadowingSettings, DEFAULT_SHADOWING_SETTINGS, SHADOWING_RATES, SHADOWING_REPEATS, type ShadowingTimelineEvent } from './shadowing.js';
import { getRandomPrompt, type SpeakingPrompt } from '../../data/speak-prompts.js';

// ============================================================================
// Types & State
// ============================================================================

export type SpeakMode = 'pronounce' | 'dictation' | 'listening' | 'shadowing' | 'free';

interface SpeakState {
  currentSet: StudySet | null;
  currentMode: SpeakMode;
  currentItemIndex: number;
  queue: string[]; // item IDs in current session order
  // Pronounce mode
  pronounceResult: AlignmentResult | null;
  pronounceTranscript: string;
  pronounceAlternatives: string[];
  pronounceRecording: boolean;
  // Dictation mode
  dictationResult: DictationResult | null;
  dictationInput: string;
  dictationReplayCount: number;
  dictationMaxReplays: number;
  // Listening mode
  listeningQuestions: ListeningQuestion[];
  listeningCurrentIndex: number;
  listeningAnswer: string | number | null;
  listeningResult: { correct: boolean; feedback: string } | null;
  listeningMode: ListeningMode;
  // Shadowing mode
  shadowingSettings: ShadowingSettings;
  shadowingPhase: 'setup' | 'looping' | 'recording' | 'result';
  shadowingTimeline: ShadowingTimelineEvent[];
  shadowingLoopTimer: number | null;
  shadowingRecordStart: number | null;
  // Free speaking mode
  freePrompt: SpeakingPrompt | null;
  freeTranscript: string;
  freeRecording: boolean;
  freeStartTime: number | null;
  freeDurationMs: number;
  freeTimer: number | null;
  freeDurationSec: 30 | 60 | 120;
  freeMetrics: SpeakingMetrics | null;
  freeAILoading: boolean;
  freeAIFeedback: string | null;
  // Settings
  ttsRate: number;
  ttsVoice: SpeechSynthesisVoice | null;
  recognitionLang: string;
  // UI
  micPermissionDenied: boolean;
  mediaRecorder: MediaRecorder | null;
  recordedChunks: Blob[];
  audioContext: AudioContext | null;
  analyser: AnalyserNode | null;
  visualizerAnimation: number | null;
}

// ============================================================================
// Constants
// ============================================================================

const MODES: { id: SpeakMode; label: string; icon: string; description: string }[] = [
  { id: 'pronounce', label: 'Pronounce', icon: 'mic', description: 'Speak a phrase, get pronunciation feedback' },
  { id: 'dictation', label: 'Dictation', icon: 'type', description: 'Listen and type what you hear' },
  { id: 'listening', label: 'Listening', icon: 'headphones', description: 'Hear a phrase, choose the meaning' },
  { id: 'shadowing', label: 'Shadowing', icon: 'repeat', description: 'Repeat after the model, match timing' },
  { id: 'free', label: 'Free Speak', icon: 'message-square', description: 'Speak freely on a topic, get metrics & AI feedback' },
];

const TTS_RATES = [0.5, 0.7, 1.0, 1.25, 1.5] as const;
const FREE_DURATIONS = [30, 60, 120] as const;

// ============================================================================
// Main Export
// ============================================================================

export function speakFeature(): HTMLElement {
  const root = document.createElement('div');
  root.id = 'speak-feature';
  root.className = 'space-y-6 animate-fade-in h-full flex flex-col';

  // Initialize state
  const speakState: SpeakState = {
    currentSet: null,
    currentMode: 'pronounce',
    currentItemIndex: 0,
    queue: [],
    pronounceResult: null,
    pronounceTranscript: '',
    pronounceAlternatives: [],
    pronounceRecording: false,
    dictationResult: null,
    dictationInput: '',
    dictationReplayCount: 0,
    dictationMaxReplays: 3,
    listeningQuestions: [],
    listeningCurrentIndex: 0,
    listeningAnswer: null,
    listeningResult: null,
    listeningMode: 'phrase-to-meaning',
    shadowingSettings: { ...DEFAULT_SHADOWING_SETTINGS },
    shadowingPhase: 'setup',
    shadowingTimeline: [],
    shadowingLoopTimer: null,
    shadowingRecordStart: null,
    freePrompt: null,
    freeTranscript: '',
    freeRecording: false,
    freeStartTime: null,
    freeDurationMs: 0,
    freeTimer: null,
    freeDurationSec: 60,
    freeMetrics: null,
    freeAILoading: false,
    freeAIFeedback: null,
    ttsRate: 1.0,
    ttsVoice: null,
    recognitionLang: 'en-US',
    micPermissionDenied: false,
    mediaRecorder: null,
    recordedChunks: [],
    audioContext: null,
    analyser: null,
    visualizerAnimation: null,
  };

  // Load persisted settings
  const savedRate = progress.moduleGet('speak_ttsRate', 1.0);
  const savedVoiceURI = progress.moduleGet('speak_ttsVoiceURI', null);
  const savedRecognitionLang = progress.moduleGet('speak_recognitionLang', 'en-US');
  speakState.ttsRate = savedRate;
  speakState.recognitionLang = savedRecognitionLang;

  // Get set from router params
  const params = router.getCurrentParams();
  const setId = params.set;

  // Abort controller for cleanup
  const abortController = new AbortController();

  // ============================================================================
  // Cleanup Functions
  // ============================================================================

  function stopAllSpeech(): void {
    if (canSpeak()) window.speechSynthesis.cancel();
  }

  function stopMediaRecorder(): void {
    if (speakState.mediaRecorder && speakState.mediaRecorder.state !== 'inactive') {
      speakState.mediaRecorder.stop();
    }
    if (speakState.audioContext) {
      speakState.audioContext.close().catch(() => {});
      speakState.audioContext = null;
      speakState.analyser = null;
    }
    if (speakState.visualizerAnimation) {
      cancelAnimationFrame(speakState.visualizerAnimation);
      speakState.visualizerAnimation = null;
    }
    speakState.recordedChunks = [];
  }

  function clearTimers(): void {
    if (speakState.shadowingLoopTimer) {
      clearTimeout(speakState.shadowingLoopTimer);
      speakState.shadowingLoopTimer = null;
    }
    if (speakState.freeTimer) {
      clearInterval(speakState.freeTimer);
      speakState.freeTimer = null;
    }
  }

  function cleanup(): void {
    stopAllSpeech();
    stopMediaRecorder();
    clearTimers();
    abortController.abort();
  }

  // Check if still connected before updating UI
  function safeRender(fn: () => void): void {
    if (root.isConnected) fn();
  }

  // ============================================================================
  // Voice Loading
  // ============================================================================

  function loadVoices(): void {
    if (!canSpeak()) return;
    const voices = window.speechSynthesis.getVoices();
    if (savedVoiceURI) {
      const v = voices.find(v => v.voiceURI === savedVoiceURI);
      if (v) speakState.ttsVoice = v;
    }
    // Default to a voice matching recognitionLang
    if (!speakState.ttsVoice) {
      speakState.ttsVoice = voices.find(v => v.lang === speakState.recognitionLang)
        ?? voices.find(v => v.lang.startsWith(speakState.recognitionLang.split('-')[0]))
        ?? voices.find(v => v.lang.startsWith('en'))
        ?? null;
    }
  }

  if (canSpeak()) {
    window.speechSynthesis.onvoiceschanged = loadVoices;
    loadVoices();
  }

  // ============================================================================
  // Core Render
  // ============================================================================

  function render(): void {
    if (!root.isConnected) return;

    const hasSet = !!speakState.currentSet;
    const canSpeakNow = canSpeak();
    const canListenNow = canListen();

    root.innerHTML = `
      ${pageHeader(
        'Speak',
        'Pronunciation, listening & speaking practice',
        `
          <div class="flex items-center gap-2 flex-wrap">
            ${hasSet ? `
              <span class="badge badge-accent">${esc(speakState.currentSet!.title)}</span>
              <span class="badge">${speakState.currentSet!.items.length} items</span>
              ${speakState.currentSet!.promptLang ? `<span class="badge badge-success">${esc(speakState.currentSet!.promptLang)}</span>` : ''}
              ${speakState.currentSet!.answerLang ? `<span class="badge badge-success">${esc(speakState.currentSet!.answerLang)}</span>` : ''}
            ` : ''}
            <button id="pick-set-btn" class="btn-secondary btn-sm" data-lucide="folder-open">Change Set</button>
          </div>
        `
      )}

      ${!hasSet ? emptyState(
        'library',
        'No study set selected',
        'Choose a set to practice speaking, listening, and pronunciation. Language sets work best.',
        `<button id="pick-set-btn-main" class="btn-primary" data-lucide="folder-open">Choose a Set</button>`
      ) : ''}

      ${hasSet ? `
        <div class="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Speak modes">
          ${MODES.map(m => `
            <button
              role="tab"
              aria-selected="${speakState.currentMode === m.id}"
              data-mode="${m.id}"
              class="btn-sm ${speakState.currentMode === m.id ? 'btn-primary' : 'btn-secondary'} transition-colors"
              ${(!canSpeakNow && (m.id === 'pronounce' || m.id === 'free')) || (!canListenNow && (m.id === 'pronounce' || m.id === 'dictation' || m.id === 'listening')) ? 'data-unavailable="true"' : ''}
            >
              <i data-lucide="${m.icon}" class="w-4 h-4 mr-1"></i>${m.label}
              ${((!canSpeakNow && (m.id === 'pronounce' || m.id === 'free')) || (!canListenNow && (m.id === 'pronounce' || m.id === 'dictation' || m.id === 'listening'))) ? '<span class="ml-1 badge badge-warning">Limited</span>' : ''}
            </button>
          `).join('')}
        </div>

        ${(!canSpeakNow || !canListenNow) ? `
          <div class="card p-4 border-amber-500/50 bg-amber-50/50 dark:bg-amber-900/20 mb-4" role="alert">
            <div class="flex items-start gap-3">
              <i data-lucide="alert-triangle" class="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0"></i>
              <div class="text-sm text-amber-800 dark:text-amber-200">
                <p class="font-medium">Speech features limited in this browser</p>
                <ul class="list-disc list-inside mt-1 space-y-1">
                  ${!canSpeakNow ? '<li>Text-to-speech unavailable — audio playback will not work</li>' : ''}
                  ${!canListenNow ? '<li>Speech recognition unavailable — Pronounce, Dictation & Listening modes will use fallback (record & compare)</li>' : ''}
                </ul>
                <p class="mt-2">All modes still work with manual alternatives. <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API#browser_compatibility" target="_blank" rel="noopener" class="underline">Learn more</a></p>
              </div>
            </div>
          </div>
        ` : ''}

        <div id="mode-panel" class="flex-1 min-h-0 overflow-y-auto"></div>

        <!-- Settings Panel (collapsible) -->
        <details id="settings-panel" class="card mt-4" open>
          <summary class="cursor-pointer flex items-center justify-between p-4 font-medium text-[var(--color-text)]">
            <span><i data-lucide="settings" class="w-5 h-5 mr-2 inline"></i>Speech Settings</span>
            <i data-lucide="chevron-down" class="w-5 h-5 text-[var(--color-muted)] transition-transform"></i>
          </summary>
          <div class="p-4 pt-0 space-y-4 border-t border-[var(--color-border)]" id="settings-content"></div>
        </details>
      ` : ''}
    `;

    icons();

    // Mode tab handlers
    root.querySelectorAll<HTMLElement>('[data-mode]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const mode = (e.currentTarget as HTMLElement).dataset.mode as SpeakMode;
        if (mode) switchMode(mode);
      });
    });

    // Set picker buttons
    root.querySelector('#pick-set-btn')?.addEventListener('click', () => openSetPicker());
    root.querySelector('#pick-set-btn-main')?.addEventListener('click', () => openSetPicker());

    // Settings panel chevron animation
    root.querySelector('#settings-panel')?.addEventListener('toggle', (e) => {
      const icon = (e.target as HTMLDetailsElement).querySelector('summary i[data-lucide="chevron-down"]');
      if (icon) icon.classList.toggle('rotate-180', (e.target as HTMLDetailsElement).open);
    });

    renderSettings();
    renderModePanel();
  }

  // ============================================================================
  // Mode Switching
  // ============================================================================

  function switchMode(mode: SpeakMode): void {
    if (mode === speakState.currentMode) return;

    // Cleanup previous mode
    stopAllSpeech();
    stopMediaRecorder();
    clearTimers();

    speakState.currentMode = mode;
    speakState.currentItemIndex = 0;
    speakState.queue = [];

    // Reset mode-specific state
    speakState.pronounceResult = null;
    speakState.pronounceTranscript = '';
    speakState.pronounceAlternatives = [];
    speakState.dictationResult = null;
    speakState.dictationInput = '';
    speakState.dictationReplayCount = 0;
    speakState.listeningQuestions = [];
    speakState.listeningCurrentIndex = 0;
    speakState.listeningAnswer = null;
    speakState.listeningResult = null;
    speakState.shadowingPhase = 'setup';
    speakState.shadowingTimeline = [];
    speakState.freePrompt = null;
    speakState.freeTranscript = '';
    speakState.freeRecording = false;
    speakState.freeStartTime = null;
    speakState.freeMetrics = null;
    speakState.freeAILoading = false;
    speakState.freeAIFeedback = null;

    // Build queue for modes that use it
    if (speakState.currentSet && ['pronounce', 'dictation', 'shadowing'].includes(mode)) {
      mastery.load(speakState.currentSet.id).then(recs => {
        speakState.queue = mastery.queue(speakState.currentSet!, recs, 20, { maxNew: 5 });
      });
    } else if (mode === 'listening' && speakState.currentSet) {
      speakState.listeningQuestions = buildListeningQuiz(
        speakState.currentSet,
        speakState.listeningMode,
        10
      );
    } else if (mode === 'free') {
      // Pick a prompt matching the set's language or default to English
      const lang = speakState.currentSet?.answerLang || speakState.currentSet?.promptLang || 'en-US';
      const prompt = getRandomPrompt(lang);
      speakState.freePrompt = prompt ?? getRandomPrompt('en-US') ?? null;
    }

    safeRender(() => {
      render();
    });
  }

  // ============================================================================
  // Set Picker
  // ============================================================================

  function openSetPicker(): void {
    const picker = SetPicker({
      title: 'Choose a study set',
      minItems: 1,
      onPick: async (set) => {
        speakState.currentSet = set;
        // Update recognition language from set
        speakState.recognitionLang = set.answerLang || set.promptLang || 'en-US';
        progress.moduleSet('speak_recognitionLang', speakState.recognitionLang);
        loadVoices();

        // Reset to first mode
        speakState.currentMode = 'pronounce';
        switchMode('pronounce');
      },
    });

    const dialog = openDialog('Choose a Set', { wide: true });
    dialog.body.appendChild(picker);
  }

  // ============================================================================
  // Settings Panel
  // ============================================================================

  function renderSettings(): void {
    const container = root.querySelector('#settings-content');
    if (!container) return;

    const voices = canSpeak() ? window.speechSynthesis.getVoices() : [];
    const langVoices = voices.filter(v => v.lang === speakState.recognitionLang || v.lang.startsWith(speakState.recognitionLang.split('-')[0]));
    const otherVoices = voices.filter(v => !langVoices.includes(v));

    container.innerHTML = `
      <div class="grid gap-4 sm:grid-cols-2">
        <!-- TTS Rate -->
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Speech Rate</label>
          <select id="tts-rate" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
            ${TTS_RATES.map(r => `<option value="${r}" ${speakState.ttsRate === r ? 'selected' : ''}>${r}×</option>`).join('')}
          </select>
        </div>

        <!-- TTS Voice -->
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Voice (${voices.length} available)</label>
          <select id="tts-voice" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
            ${langVoices.length ? '<optgroup label="Matching your language">' : ''}
            ${langVoices.map(v => `<option value="${esc(v.voiceURI)}" ${speakState.ttsVoice?.voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}
            ${langVoices.length ? '</optgroup>' : ''}
            ${otherVoices.length ? '<optgroup label="Other voices">' : ''}
            ${otherVoices.map(v => `<option value="${esc(v.voiceURI)}" ${speakState.ttsVoice?.voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}
            ${otherVoices.length ? '</optgroup>' : ''}
          </select>
        </div>

        <!-- Recognition Language -->
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Recognition Language</label>
          <select id="recognition-lang" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
            <option value="en-US" ${speakState.recognitionLang === 'en-US' ? 'selected' : ''}>English (US)</option>
            <option value="en-GB" ${speakState.recognitionLang === 'en-GB' ? 'selected' : ''}>English (UK)</option>
            <option value="es-ES" ${speakState.recognitionLang === 'es-ES' ? 'selected' : ''}>Spanish (Spain)</option>
            <option value="es-MX" ${speakState.recognitionLang === 'es-MX' ? 'selected' : ''}>Spanish (Mexico)</option>
            <option value="fr-FR" ${speakState.recognitionLang === 'fr-FR' ? 'selected' : ''}>French</option>
            <option value="de-DE" ${speakState.recognitionLang === 'de-DE' ? 'selected' : ''}>German</option>
            <option value="it-IT" ${speakState.recognitionLang === 'it-IT' ? 'selected' : ''}>Italian</option>
            <option value="pt-BR" ${speakState.recognitionLang === 'pt-BR' ? 'selected' : ''}>Portuguese (Brazil)</option>
            <option value="ja-JP" ${speakState.recognitionLang === 'ja-JP' ? 'selected' : ''}>Japanese</option>
            <option value="ko-KR" ${speakState.recognitionLang === 'ko-KR' ? 'selected' : ''}>Korean</option>
            <option value="zh-CN" ${speakState.recognitionLang === 'zh-CN' ? 'selected' : ''}>Chinese (Mandarin)</option>
            <option value="zh-TW" ${speakState.recognitionLang === 'zh-TW' ? 'selected' : ''}>Chinese (Taiwan)</option>
            <option value="ru-RU" ${speakState.recognitionLang === 'ru-RU' ? 'selected' : ''}>Russian</option>
            <option value="ar-SA" ${speakState.recognitionLang === 'ar-SA' ? 'selected' : ''}>Arabic</option>
            <option value="hi-IN" ${speakState.recognitionLang === 'hi-IN' ? 'selected' : ''}>Hindi</option>
          </select>
        </div>

        <!-- Dictation Max Replays -->
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Max Replays (Dictation)</label>
          <select id="dictation-replays" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
            ${[1, 2, 3, 4, 5, 10].map(n => `<option value="${n}" ${speakState.dictationMaxReplays === n ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>

        <!-- Shadowing Settings -->
        <fieldset class="sm:col-span-2 border border-[var(--color-border)] rounded-xl p-4 space-y-3">
          <legend class="font-medium text-[var(--color-text)]">Shadowing Defaults</legend>
          <div class="grid gap-3 sm:grid-cols-3">
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Rate</label>
              <select id="shadow-rate" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
                ${SHADOWING_RATES.map(r => `<option value="${r}" ${speakState.shadowingSettings.rate === r ? 'selected' : ''}>${r}×</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Repetitions</label>
              <select id="shadow-repeats" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
                ${SHADOWING_REPEATS.map(n => `<option value="${n}" ${speakState.shadowingSettings.repeatCount === n ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Pause (ms)</label>
              <input type="number" id="shadow-pause" value="${speakState.shadowingSettings.pauseMs}" min="500" max="5000" step="100" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
            </div>
          </div>
          <label class="flex items-center gap-2 text-sm text-[var(--color-text)]">
            <input type="checkbox" id="shadow-auto" ${speakState.shadowingSettings.autoAdvance ? 'checked' : ''} class="accent-[var(--color-accent)]" />
            Auto-advance after recording
          </label>
        </fieldset>

        <!-- Free Speaking Duration -->
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Free Speak Duration</label>
          <div class="flex gap-2">
            ${FREE_DURATIONS.map(d => `
              <button type="button" data-duration="${d}" class="btn-sm flex-1 ${speakState.freeDurationSec === d ? 'btn-primary' : 'btn-secondary'}">${d}s</button>
            `).join('')}
          </div>
        </div>

        <!-- Capability Status -->
        <div class="sm:col-span-2 p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] text-sm">
          <div class="font-medium text-[var(--color-text)] mb-2">Browser Capabilities</div>
          <div class="grid gap-1 sm:grid-cols-2 text-[var(--color-muted)]">
            <div><i data-lucide="${canSpeak() ? 'check-circle' : 'x-circle'}" class="w-4 h-4 inline ${canSpeak() ? 'text-emerald-500' : 'text-rose-500'} mr-1"></i>Speech Synthesis: ${canSpeak() ? 'Available' : 'Unavailable'}</div>
            <div><i data-lucide="${canListen() ? 'check-circle' : 'x-circle'}" class="w-4 h-4 inline ${canListen() ? 'text-emerald-500' : 'text-rose-500'} mr-1"></i>Speech Recognition: ${canListen() ? 'Available' : 'Unavailable'}</div>
            <div><i data-lucide="check-circle" class="w-4 h-4 inline text-emerald-500 mr-1"></i>MediaRecorder: Available</div>
            <div><i data-lucide="mic" class="w-4 h-4 inline text-[var(--color-accent)] mr-1"></i>Microphone: ${speakState.micPermissionDenied ? 'Denied (click to retry)' : 'Not requested yet'}</div>
          </div>
        </div>
      </div>
    `;

    icons();

    // Settings handlers
    container.querySelector('#tts-rate')?.addEventListener('change', (e) => {
      speakState.ttsRate = parseFloat((e.target as HTMLSelectElement).value);
      progress.moduleSet('speak_ttsRate', speakState.ttsRate);
    });

    container.querySelector('#tts-voice')?.addEventListener('change', (e) => {
      const uri = (e.target as HTMLSelectElement).value;
      const voices = window.speechSynthesis.getVoices();
      speakState.ttsVoice = voices.find(v => v.voiceURI === uri) || null;
      if (speakState.ttsVoice) progress.moduleSet('speak_ttsVoiceURI', speakState.ttsVoice.voiceURI);
    });

    container.querySelector('#recognition-lang')?.addEventListener('change', (e) => {
      speakState.recognitionLang = (e.target as HTMLSelectElement).value;
      progress.moduleSet('speak_recognitionLang', speakState.recognitionLang);
      loadVoices();
      safeRender(renderSettings);
    });

    container.querySelector('#dictation-replays')?.addEventListener('change', (e) => {
      speakState.dictationMaxReplays = parseInt((e.target as HTMLSelectElement).value);
    });

    container.querySelector('#shadow-rate')?.addEventListener('change', (e) => {
      speakState.shadowingSettings.rate = parseFloat((e.target as HTMLSelectElement).value);
    });
    container.querySelector('#shadow-repeats')?.addEventListener('change', (e) => {
      speakState.shadowingSettings.repeatCount = parseInt((e.target as HTMLSelectElement).value);
    });
    container.querySelector('#shadow-pause')?.addEventListener('change', (e) => {
      speakState.shadowingSettings.pauseMs = parseInt((e.target as HTMLInputElement).value);
    });
    container.querySelector('#shadow-auto')?.addEventListener('change', (e) => {
      speakState.shadowingSettings.autoAdvance = (e.target as HTMLInputElement).checked;
    });

    container.querySelectorAll<HTMLElement>('[data-duration]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        speakState.freeDurationSec = parseInt((e.currentTarget as HTMLElement).dataset.duration!) as 30 | 60 | 120;
        safeRender(renderSettings);
      });
    });

    // Mic permission retry
    container.querySelector('div:has(i[data-lucide="mic"])')?.addEventListener('click', async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(t => t.stop());
        speakState.micPermissionDenied = false;
        safeRender(renderSettings);
      } catch {
        speakState.micPermissionDenied = true;
      }
    });
  }

  // ============================================================================
  // Mode Panel Rendering
  // ============================================================================

  function renderModePanel(): void {
    const panel = root.querySelector<HTMLElement>('#mode-panel');
    if (!panel || !speakState.currentSet) return;

    switch (speakState.currentMode) {
      case 'pronounce': renderPronounceMode(panel); break;
      case 'dictation': renderDictationMode(panel); break;
      case 'listening': renderListeningMode(panel); break;
      case 'shadowing': renderShadowingMode(panel); break;
      case 'free': renderFreeMode(panel); break;
    }
  }

  // ============================================================================
  // PRONOUNCE MODE
  // ============================================================================

  function renderPronounceMode(panel: HTMLElement): void {
    const itemId = speakState.queue[speakState.currentItemIndex] || speakState.currentSet!.items[0].id;
    const currentItem = speakState.currentSet!.items.find(i => i.id === itemId) || speakState.currentSet!.items[0];
    const canListenNow = canListen();
    const isRecording = speakState.pronounceRecording;

    panel.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm text-[var(--color-muted)]">Item ${speakState.currentItemIndex + 1} of ${speakState.queue.length || speakState.currentSet!.items.length}</p>
            <p class="font-semibold text-[var(--color-text)]">${esc(currentItem.prompt)}</p>
          </div>
          <div class="flex gap-2">
            <button id="prev-item" class="btn-secondary btn-sm" ${speakState.currentItemIndex === 0 ? 'disabled' : ''} data-lucide="chevron-left">Previous</button>
            <button id="next-item" class="btn-secondary btn-sm" ${speakState.currentItemIndex >= (speakState.queue.length || speakState.currentSet!.items.length) - 1 ? 'disabled' : ''} data-lucide="chevron-right">Next</button>
          </div>
        </div>

        <!-- Model Audio -->
        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-3">
          <div class="flex items-center justify-between">
            <span class="font-medium text-[var(--color-text)]">Model Pronunciation</span>
            <div class="flex items-center gap-2">
              <button id="play-normal" class="btn-secondary btn-sm" data-lucide="play">Normal</button>
              <button id="play-slow" class="btn-secondary btn-sm" data-lucide="play">Slow (0.7×)</button>
            </div>
          </div>
          <div class="text-lg font-mono text-[var(--color-text)] font-medium">${esc(currentItem.prompt)}</div>
          ${currentItem.answer ? `<div class="text-sm text-[var(--color-muted)]">Meaning: ${esc(currentItem.answer)}</div>` : ''}
        </div>

        <!-- Recording / Result -->
        ${speakState.pronounceResult ? renderPronounceResult() : `
          <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4" role="status" aria-live="polite">
            <div class="flex items-center justify-between">
              <span class="font-medium text-[var(--color-text)]">Your Turn</span>
              ${!canListenNow ? '<span class="badge badge-warning">Recognition unavailable — using record & compare</span>' : ''}
            </div>

            ${!canListenNow ? `
              <div class="space-y-3">
                <p class="text-sm text-[var(--color-muted)]">Record yourself, then play back to compare with the model.</p>
                <div class="flex gap-2" id="recorder-controls">
                  <button id="start-record" class="btn-primary flex-1" data-lucide="mic" ${isRecording ? 'data-recording="true"' : ''}>
                    ${isRecording ? '<span class="animate-pulse">● Recording...</span>' : 'Start Recording'}
                  </button>
                  <button id="play-user" class="btn-secondary" data-lucide="volume-2" disabled>Play My Recording</button>
                </div>
                <div id="self-rate" class="hidden space-y-2">
                  <p class="text-sm text-[var(--color-text)]">How did you do?</p>
                  <div class="flex gap-2">
                    <button id="rate-good" class="btn-success flex-1 btn-sm" data-lucide="check">Good</button>
                    <button id="rate-needs-work" class="btn-secondary flex-1 btn-sm" data-lucide="rotate-ccw">Needs Work</button>
                  </div>
                </div>
              </div>
            ` : `
              <div class="space-y-3">
                <p class="text-sm text-[var(--color-muted)]">Press the button and speak the phrase clearly.</p>
                <button id="start-listen" class="btn-primary w-full py-3 text-lg" data-lucide="mic" ${isRecording ? 'data-recording="true"' : ''}>
                  ${isRecording ? '<span class="animate-pulse">● Listening...</span>' : 'Start Speaking'}
                </button>
                ${speakState.pronounceTranscript ? `<p class="text-sm text-[var(--color-muted)]">Heard: "${esc(speakState.pronounceTranscript)}"</p>` : ''}
              </div>
            `}
          </div>
        `}

        <!-- Instructions -->
        <details class="border border-[var(--color-border)] rounded-xl p-4">
          <summary class="cursor-pointer font-medium text-[var(--color-text)] flex items-center gap-2">
            <i data-lucide="help-circle" class="w-5 h-5"></i>How this works
          </summary>
          <div class="mt-3 text-sm text-[var(--color-muted)] space-y-2">
            <p>1. Listen to the model pronunciation at normal or slow speed.</p>
            <p>2. Press <strong>Start Speaking</strong> and say the phrase out loud.</p>
            <p>3. You'll get a per-word score: <span class="text-emerald-600">✓ Correct</span>, <span class="text-amber-600">~ Close</span>, <span class="text-rose-600">✗ Missed</span>.</p>
            <p>4. Practice until you're satisfied, then move to the next item.</p>
            ${!canListenNow ? '<p class="text-amber-600">⚠ Speech recognition not available in this browser. You can record and self-assess instead.</p>' : ''}
          </div>
        </details>
      </div>
    `;

    icons();

    // Event handlers
    panel.querySelector('#play-normal')?.addEventListener('click', () => playTTS(currentItem.prompt, 1.0));
    panel.querySelector('#play-slow')?.addEventListener('click', () => playTTS(currentItem.prompt, 0.7));

    if (canListenNow) {
      panel.querySelector('#start-listen')?.addEventListener('click', () => startPronounceRecognition(currentItem));
    } else {
      panel.querySelector('#start-record')?.addEventListener('click', () => toggleMediaRecorder());
      panel.querySelector('#play-user')?.addEventListener('click', () => playUserRecording());
      panel.querySelector('#rate-good')?.addEventListener('click', () => handleSelfRate(true, currentItem));
      panel.querySelector('#rate-needs-work')?.addEventListener('click', () => handleSelfRate(false, currentItem));
    }

    panel.querySelector('#prev-item')?.addEventListener('click', () => navigateItem(-1));
    panel.querySelector('#next-item')?.addEventListener('click', () => navigateItem(1));
  }

  function renderPronounceResult(): string {
    const result = speakState.pronounceResult!;
    const scoreColor = result.score >= 85 ? 'text-emerald-600' : result.score >= 70 ? 'text-amber-600' : 'text-rose-600';

    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4" role="status" aria-live="polite">
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-[var(--color-text)]">Your Score</span>
            <div class="text-4xl font-bold ${scoreColor}">${result.score}%</div>
          </div>
          ${progressBar(result.score, `Pronunciation score ${result.score}%`)}
        </div>

        <div class="space-y-2">
          <p class="text-sm font-medium text-[var(--color-text)]">Word-by-word:</p>
          <div class="flex flex-wrap gap-1.5" style="font-size: 0.95rem; line-height: 2;">
            ${result.alignments.map(a => {
              const cls = a.status === 'ok' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
                : a.status === 'near' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
                : a.status === 'missed' ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300 line-through'
                : 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300 underline';
              const label = a.status === 'ok' ? '✓' : a.status === 'near' ? '~' : a.status === 'missed' ? '✗' : '+';
              return `<span class="px-2 py-0.5 rounded ${cls}" title="${a.status}">${label} ${esc(a.expected || a.transcript)}</span>`;
            }).join('')}
          </div>
        </div>

        <p class="text-sm text-[var(--color-muted)]">${getScoreFeedback(result.score)}</p>

        <div class="flex gap-2 pt-2">
          <button id="try-again" class="btn-secondary flex-1" data-lucide="rotate-ccw">Try Again</button>
          <button id="next-pronounce" class="btn-primary flex-1" data-lucide="chevron-right">Next</button>
        </div>
      </div>
    `;
  }

  async function startPronounceRecognition(item: StudySet['items'][0]): Promise<void> {
    if (speakState.pronounceRecording) return;
    speakState.pronounceRecording = true;
    safeRender(renderModePanel);

    try {
      const { promise } = listen(speakState.recognitionLang);
      const result = await promise;
      speakState.pronounceTranscript = result.transcript;
      speakState.pronounceAlternatives = result.alternatives;
      speakState.pronounceRecording = false;

      // Score it
      speakState.pronounceResult = scorePronunciation({
        expected: item.prompt,
        transcript: result.transcript,
        alternatives: result.alternatives,
        confidence: result.confidence,
        lang: speakState.recognitionLang,
      });

      // Award XP & mastery
      const correct = speakState.pronounceResult.score >= 70;
      await mastery.record(speakState.currentSet!.id, item.id, { correct, easy: speakState.pronounceResult.score >= 90 });
      progress.award(correct ? 5 : 2, 'speak');
      progress.answered(correct);
      progress.minutes(0.5);

      safeRender(renderModePanel);
    } catch (err) {
      speakState.pronounceRecording = false;
      const msg = err instanceof Error ? err.message : 'Recognition failed';
      if (msg === 'not-allowed') {
        speakState.micPermissionDenied = true;
        toastError('Microphone access denied. Please allow microphone access in your browser settings.');
      } else if (msg === 'no-speech') {
        toastInfo('No speech detected. Try again and speak clearly.');
      } else {
        toastError(`Recognition error: ${msg}`);
      }
      safeRender(renderModePanel);
    }
  }

  function toggleMediaRecorder(): void {
    if (speakState.mediaRecorder && speakState.mediaRecorder.state === 'recording') {
      speakState.mediaRecorder.stop();
      return;
    }

    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        speakState.micPermissionDenied = false;
        speakState.recordedChunks = [];
        speakState.mediaRecorder = new MediaRecorder(stream);
        speakState.mediaRecorder.ondataavailable = e => speakState.recordedChunks.push(e.data);
        speakState.mediaRecorder.onstop = () => {
          const blob = new Blob(speakState.recordedChunks, { type: 'audio/webm' });
          speakState.recordedChunks = [];
          stream.getTracks().forEach(t => t.stop());
          safeRender(renderModePanel);
          // Enable play button and self-rate
          const playBtn = root.querySelector('#play-user') as HTMLButtonElement;
          const selfRate = root.querySelector('#self-rate') as HTMLElement;
          if (playBtn) playBtn.disabled = false;
          if (selfRate) selfRate.classList.remove('hidden');
          // Store blob for playback
          (playBtn as any).blob = blob;
        };
        speakState.mediaRecorder.start();
        safeRender(renderModePanel);
      })
      .catch(() => {
        speakState.micPermissionDenied = true;
        toastError('Microphone access denied. Please allow microphone access.');
        safeRender(renderModePanel);
      });
  }

  function playUserRecording(): void {
    const playBtn = root.querySelector('#play-user') as HTMLButtonElement;
    const blob = (playBtn as any).blob as Blob;
    if (blob) {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.play().catch(() => toastError('Could not play recording'));
      audio.onended = () => URL.revokeObjectURL(url);
    }
  }

  function handleSelfRate(good: boolean, item: StudySet['items'][0]): void {
    const correct = good;
    mastery.record(speakState.currentSet!.id, item.id, { correct });
    progress.award(correct ? 5 : 2, 'speak');
    progress.answered(correct);
    progress.minutes(0.5);
    sfx.play(correct ? 'correct' : 'wrong');
    toastSuccess(correct ? 'Great! Marked as correct.' : 'Keep practicing! Marked as needs work.');
    navigateItem(1);
  }

  function navigateItem(delta: number): void {
    const maxIndex = (speakState.queue.length || speakState.currentSet!.items.length) - 1;
    speakState.currentItemIndex = clamp(speakState.currentItemIndex + delta, 0, maxIndex);
    speakState.pronounceResult = null;
    speakState.pronounceTranscript = '';
    speakState.pronounceAlternatives = [];
    safeRender(renderModePanel);
  }

  // ============================================================================
  // DICTATION MODE
  // ============================================================================

  function renderDictationMode(panel: HTMLElement): void {
    const itemId = speakState.queue[speakState.currentItemIndex] || speakState.currentSet!.items[0].id;
    const item = speakState.currentSet!.items.find(i => i.id === itemId) || speakState.currentSet!.items[0];
    const hasResult = !!speakState.dictationResult;

    panel.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm text-[var(--color-muted)]">Item ${speakState.currentItemIndex + 1} of ${speakState.queue.length || speakState.currentSet!.items.length}</p>
          </div>
          <div class="flex gap-2">
            <button id="prev-item" class="btn-secondary btn-sm" ${speakState.currentItemIndex === 0 ? 'disabled' : ''} data-lucide="chevron-left">Previous</button>
            <button id="next-item" class="btn-secondary btn-sm" ${speakState.currentItemIndex >= (speakState.queue.length || speakState.currentSet!.items.length) - 1 ? 'disabled' : ''} data-lucide="chevron-right">Next</button>
          </div>
        </div>

        <!-- Audio Player -->
        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-3">
          <div class="flex items-center justify-between">
            <span class="font-medium text-[var(--color-text)]">Listen & Type</span>
            <span class="badge ${speakState.dictationReplayCount >= speakState.dictationMaxReplays ? 'badge-warning' : 'badge-success'}">Replays: ${speakState.dictationReplayCount}/${speakState.dictationMaxReplays}</span>
          </div>
          <div class="flex gap-2">
            <button id="play-dictation" class="btn-primary" data-lucide="volume-2" ${speakState.dictationReplayCount >= speakState.dictationMaxReplays ? 'disabled' : ''}>Play</button>
            <button id="play-dictation-slow" class="btn-secondary" data-lucide="volume-2" ${speakState.dictationReplayCount >= speakState.dictationMaxReplays ? 'disabled' : ''}>Slow (0.7×)</button>
          </div>
          <p class="text-sm text-[var(--color-muted)]">Type what you hear in the target language</p>
        </div>

        ${hasResult ? renderDictationResult(item) : `
          <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4">
            <label class="block text-sm font-medium text-[var(--color-text)]">Your transcription</label>
            <textarea id="dictation-input" rows="3" class="w-full p-3 rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" placeholder="Type what you heard...">${esc(speakState.dictationInput)}</textarea>
            <div class="flex gap-2">
              <button id="submit-dictation" class="btn-primary flex-1" data-lucide="check">Submit</button>
              <button id="skip-dictation" class="btn-secondary" data-lucide="skip-forward">Skip</button>
            </div>
            <p class="text-xs text-[var(--color-muted)]">Accent-insensitive grading. Alternatives like "color/colour" accepted.</p>
          </div>
        `}

        <details class="border border-[var(--color-border)] rounded-xl p-4">
          <summary class="cursor-pointer font-medium text-[var(--color-text)] flex items-center gap-2">
            <i data-lucide="help-circle" class="w-5 h-5"></i>How this works
          </summary>
          <div class="mt-3 text-sm text-[var(--color-muted)] space-y-2">
            <p>1. Listen to the phrase (max ${speakState.dictationMaxReplays} replays).</p>
            <p>2. Type exactly what you hear in the target language.</p>
            <p>3. Grading is character-level: <span class="text-emerald-600">correct</span>, <span class="text-amber-600 underline">close (typo)</span>, <span class="text-rose-600 line-through">missing</span>, <span class="text-rose-600 bg-rose-100 dark:bg-rose-900/30">extra</span>.</p>
            <p>4. Accents are ignored (café = cafe).</p>
          </div>
        </details>
      </div>
    `;

    icons();

    panel.querySelector('#play-dictation')?.addEventListener('click', () => {
      playTTS(item.prompt, 1.0);
      speakState.dictationReplayCount++;
      safeRender(renderModePanel);
    });
    panel.querySelector('#play-dictation-slow')?.addEventListener('click', () => {
      playTTS(item.prompt, 0.7);
      speakState.dictationReplayCount++;
      safeRender(renderModePanel);
    });

    if (!hasResult) {
      const input = panel.querySelector('#dictation-input') as HTMLTextAreaElement;
      input?.addEventListener('input', (e) => {
        speakState.dictationInput = (e.target as HTMLTextAreaElement).value;
      });
      panel.querySelector('#submit-dictation')?.addEventListener('click', () => submitDictation(item));
      panel.querySelector('#skip-dictation')?.addEventListener('click', () => navigateDictationItem(1));
    } else {
      panel.querySelector('#try-again-dictation')?.addEventListener('click', () => {
        speakState.dictationResult = null;
        speakState.dictationInput = '';
        speakState.dictationReplayCount = 0;
        safeRender(renderModePanel);
      });
      panel.querySelector('#next-dictation')?.addEventListener('click', () => navigateDictationItem(1));
    }

    panel.querySelector('#prev-item')?.addEventListener('click', () => navigateDictationItem(-1));
    panel.querySelector('#next-item')?.addEventListener('click', () => navigateDictationItem(1));
  }

  function renderDictationResult(item: StudySet['items'][0]): string {
    const result = speakState.dictationResult!;
    const scoreColor = result.score >= 85 ? 'text-emerald-600' : result.score >= 70 ? 'text-amber-600' : 'text-rose-600';

    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4" role="status" aria-live="polite">
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-[var(--color-text)]">Your Score</span>
            <div class="text-4xl font-bold ${scoreColor}">${result.score}%</div>
          </div>
          ${progressBar(result.score, `Dictation score ${result.score}%`)}
        </div>

        <div class="space-y-2">
          <p class="text-sm font-medium text-[var(--color-text)]">Expected:</p>
          <p class="font-mono text-lg">${esc(item.prompt)}</p>
          <p class="text-sm font-medium text-[var(--color-text)]">Your answer (character-level):</p>
          <div class="p-3 rounded-lg bg-[var(--color-bg)] border border-[var(--color-border)] text-lg font-mono" style="line-height: 2;">
            ${formatDiffHtml(result)}
          </div>
        </div>

        <p class="text-sm text-[var(--color-muted)]">${getDictationFeedback(result.score)}</p>

        <div class="flex gap-2 pt-2">
          <button id="try-again-dictation" class="btn-secondary flex-1" data-lucide="rotate-ccw">Try Again</button>
          <button id="next-dictation" class="btn-primary flex-1" data-lucide="chevron-right">Next</button>
        </div>
      </div>
    `;
  }

  function submitDictation(item: StudySet['items'][0]): void {
    const given = speakState.dictationInput.trim();
    if (!given) {
      toastInfo('Please type something first.');
      return;
    }

    speakState.dictationResult = gradeDictation(item.prompt, given, true);

    const correct = speakState.dictationResult.score >= 70;
    mastery.record(speakState.currentSet!.id, item.id, { correct, easy: speakState.dictationResult.score >= 90 });
    progress.award(correct ? 5 : 2, 'speak');
    progress.answered(correct);
    progress.minutes(0.5);
    sfx.play(correct ? 'correct' : 'wrong');

    safeRender(renderModePanel);
  }

  function navigateDictationItem(delta: number): void {
    const maxIndex = (speakState.queue.length || speakState.currentSet!.items.length) - 1;
    speakState.currentItemIndex = clamp(speakState.currentItemIndex + delta, 0, maxIndex);
    speakState.dictationResult = null;
    speakState.dictationInput = '';
    speakState.dictationReplayCount = 0;
    safeRender(renderModePanel);
  }

  // ============================================================================
  // LISTENING MODE
  // ============================================================================

  function renderListeningMode(panel: HTMLElement): void {
    const q = speakState.listeningQuestions[speakState.listeningCurrentIndex];
    if (!q) return;

    const isLast = speakState.listeningCurrentIndex >= speakState.listeningQuestions.length - 1;
    const hasAnswer = speakState.listeningAnswer !== null;
    const result = speakState.listeningResult;

    panel.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm text-[var(--color-muted)]">Question ${speakState.listeningCurrentIndex + 1} of ${speakState.listeningQuestions.length}</p>
            <p class="font-medium text-[var(--color-accent)]">${getModeLabel(speakState.listeningMode)}</p>
          </div>
          <div class="flex gap-2">
            <button id="prev-q" class="btn-secondary btn-sm" ${speakState.listeningCurrentIndex === 0 ? 'disabled' : ''} data-lucide="chevron-left">Previous</button>
            <button id="next-q" class="btn-secondary btn-sm" ${isLast ? 'disabled' : ''} data-lucide="chevron-right">Next</button>
          </div>
        </div>

        <!-- Audio Prompt -->
        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-3 text-center">
          <div class="flex items-center justify-center gap-2">
            <button id="play-listening" class="btn-primary" data-lucide="volume-2">Play Audio</button>
            <button id="play-listening-slow" class="btn-secondary" data-lucide="volume-2">Slow (0.7×)</button>
          </div>
          <p class="text-sm text-[var(--color-muted)]">${q.mode === 'spelling-bee' ? 'Type what you hear' : 'Choose the correct answer'}</p>
        </div>

        ${!hasAnswer ? `
          ${q.mode === 'spelling-bee' ? `
            <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4">
              <label class="block text-sm font-medium text-[var(--color-text)]">Type the phrase</label>
              <input id="listening-spelling" type="text" class="w-full p-3 rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] text-lg font-mono focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" placeholder="Type here..." autofocus />
              <button id="submit-listening" class="btn-primary w-full" data-lucide="check">Submit</button>
            </div>
          ` : `
            <div class="space-y-2" role="radiogroup" aria-label="Choose the correct answer">
              ${q.options!.map((opt, idx) => `
                <label class="card p-4 cursor-pointer hover:border-[var(--color-accent)] transition-colors flex items-center gap-3">
                  <input type="radio" name="listening-answer" value="${idx}" class="accent-[var(--color-accent)]" ${speakState.listeningAnswer === idx ? 'checked' : ''} />
                  <span class="text-[var(--color-text)]">${esc(opt)}</span>
                </label>
              `).join('')}
              <button id="submit-listening" class="btn-primary w-full mt-2" data-lucide="check" ${speakState.listeningAnswer === null ? 'disabled' : ''}>Submit Answer</button>
            </div>
          `}
        ` : renderListeningResult(q, result!)}
      </div>
    `;

    icons();

    panel.querySelector('#play-listening')?.addEventListener('click', () => playTTS(q.audioText, 1.0, q.audioLang));
    panel.querySelector('#play-listening-slow')?.addEventListener('click', () => playTTS(q.audioText, 0.7, q.audioLang));

    if (!hasAnswer) {
      if (q.mode === 'spelling-bee') {
        const input = panel.querySelector('#listening-spelling') as HTMLInputElement;
        input?.addEventListener('keypress', (e) => { if (e.key === 'Enter') submitListening(q); });
        panel.querySelector('#submit-listening')?.addEventListener('click', () => submitListening(q));
      } else {
        panel.querySelectorAll<HTMLElement>('input[name="listening-answer"]').forEach(radio => {
          radio.addEventListener('change', (e) => {
            speakState.listeningAnswer = parseInt((e.target as HTMLInputElement).value);
            const submitBtn = panel.querySelector('#submit-listening') as HTMLButtonElement;
            if (submitBtn) submitBtn.disabled = false;
          });
        });
        panel.querySelector('#submit-listening')?.addEventListener('click', () => submitListening(q));
      }
    } else {
      panel.querySelector('#next-listening')?.addEventListener('click', () => navigateListening(1));
      if (!isLast) panel.querySelector('#next-q')?.addEventListener('click', () => navigateListening(1));
    }

    panel.querySelector('#prev-q')?.addEventListener('click', () => navigateListening(-1));
    if (!isLast && hasAnswer) panel.querySelector('#next-q')?.addEventListener('click', () => navigateListening(1));
  }

  function renderListeningResult(q: ListeningQuestion, result: { correct: boolean; feedback: string }): string {
    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4" role="status" aria-live="polite">
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-[var(--color-text)]">${result.correct ? 'Correct!' : 'Incorrect'}</span>
            <div class="text-4xl font-bold ${result.correct ? 'text-emerald-600' : 'text-rose-600'} mt-1">${result.correct ? '✓' : '✗'}</div>
          </div>
        </div>
        <p class="text-sm text-[var(--color-muted)]">${esc(result.feedback)}</p>
        <p class="text-sm text-[var(--color-text)]">Correct answer: <strong>${esc(q.correctAnswer)}</strong></p>
        ${!result.correct && q.item.example ? `<p class="text-xs text-[var(--color-muted)]">Example: ${esc(q.item.example)}</p>` : ''}
        <div class="flex gap-2 pt-2">
          <button id="next-listening" class="btn-primary flex-1" data-lucide="chevron-right">Next</button>
        </div>
      </div>
    `;
  }

  function submitListening(q: ListeningQuestion): void {
    let answer: string | number;
    if (q.mode === 'spelling-bee') {
      const input = root.querySelector('#listening-spelling') as HTMLInputElement;
      answer = input?.value.trim() || '';
    } else {
      answer = speakState.listeningAnswer!;
    }

    const result = gradeListeningAnswer(q, answer);
    speakState.listeningResult = result;

    const correct = result.correct;
    mastery.record(speakState.currentSet!.id, q.item.id, { correct });
    progress.award(correct ? 5 : 2, 'speak');
    progress.answered(correct);
    progress.minutes(0.3);
    sfx.play(correct ? 'correct' : 'wrong');

    safeRender(renderModePanel);
  }

  function navigateListening(delta: number): void {
    const maxIndex = speakState.listeningQuestions.length - 1;
    speakState.listeningCurrentIndex = clamp(speakState.listeningCurrentIndex + delta, 0, maxIndex);
    speakState.listeningAnswer = null;
    speakState.listeningResult = null;
    safeRender(renderModePanel);
  }

  // ============================================================================
  // SHADOWING MODE
  // ============================================================================

  function renderShadowingMode(panel: HTMLElement): void {
    const itemId = speakState.queue[speakState.currentItemIndex] || speakState.currentSet!.items[0].id;
    const item = speakState.currentSet!.items.find(i => i.id === itemId) || speakState.currentSet!.items[0];
    const { shadowingPhase, shadowingSettings } = speakState;

    const loopDuration = calculateLoopDuration(item, shadowingSettings);

    panel.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm text-[var(--color-muted)]">Item ${speakState.currentItemIndex + 1} of ${speakState.queue.length || speakState.currentSet!.items.length}</p>
            <p class="font-semibold text-[var(--color-text)]">${esc(item.prompt)}</p>
          </div>
          <div class="flex gap-2">
            <button id="prev-item" class="btn-secondary btn-sm" ${speakState.currentItemIndex === 0 ? 'disabled' : ''} data-lucide="chevron-left">Previous</button>
            <button id="next-item" class="btn-secondary btn-sm" ${speakState.currentItemIndex >= (speakState.queue.length || speakState.currentSet!.items.length) - 1 ? 'disabled' : ''} data-lucide="chevron-right">Next</button>
          </div>
        </div>

        <!-- Settings Summary -->
        <div class="p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] flex flex-wrap gap-4 text-sm">
          <span><strong>Rate:</strong> ${shadowingSettings.rate}×</span>
          <span><strong>Repetitions:</strong> ${shadowingSettings.repeatCount}</span>
          <span><strong>Pause:</strong> ${shadowingSettings.pauseMs}ms</span>
          <span><strong>Est. loop time:</strong> ${formatDuration(loopDuration)}</span>
        </div>

        ${shadowingPhase === 'setup' ? renderShadowingSetup(loopDuration) : ''}
        ${shadowingPhase === 'looping' ? renderShadowingLooping(item, loopDuration) : ''}
        ${shadowingPhase === 'recording' ? renderShadowingRecording(item) : ''}
        ${shadowingPhase === 'result' ? renderShadowingResult() : ''}

        <details class="border border-[var(--color-border)] rounded-xl p-4">
          <summary class="cursor-pointer font-medium text-[var(--color-text)] flex items-center gap-2">
            <i data-lucide="help-circle" class="w-5 h-5"></i>How this works
          </summary>
          <div class="mt-3 text-sm text-[var(--color-muted)] space-y-2">
            <p>1. <strong>Listen</strong> — The phrase plays ${shadowingSettings.repeatCount} time(s) at ${shadowingSettings.rate}× speed.</p>
            <p>2. <strong>Speak</strong> — After the loop, record yourself saying the phrase.</p>
            <p>3. <strong>Compare</strong> — Play both recordings side by side. Match the rhythm, intonation, and timing.</p>
            <p>Tip: Start at 0.7× speed and work up to 1.0× as you improve.</p>
          </div>
        </details>
      </div>
    `;

    icons();

    panel.querySelector('#prev-item')?.addEventListener('click', () => navigateShadowingItem(-1));
    panel.querySelector('#next-item')?.addEventListener('click', () => navigateShadowingItem(1));

    if (shadowingPhase === 'setup') {
      panel.querySelector('#start-shadowing')?.addEventListener('click', () => startShadowingLoop(item));
    } else if (shadowingPhase === 'recording') {
      panel.querySelector('#start-record')?.addEventListener('click', () => toggleShadowingRecorder());
      panel.querySelector('#play-user')?.addEventListener('click', () => playUserRecording());
      panel.querySelector('#play-model')?.addEventListener('click', () => playTTS(item.prompt, shadowingSettings.rate));
      panel.querySelector('#done-shadowing')?.addEventListener('click', () => finishShadowing());
    } else if (shadowingPhase === 'result') {
      panel.querySelector('#try-again-shadow')?.addEventListener('click', () => restartShadowing());
      panel.querySelector('#next-shadow')?.addEventListener('click', () => navigateShadowingItem(1));
    }
  }

  function renderShadowingSetup(loopDuration: number): string {
    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4 text-center">
        <div class="w-20 h-20 mx-auto rounded-full bg-[var(--color-accent-soft)] flex items-center justify-center">
          <i data-lucide="repeat" class="w-10 h-10 text-[var(--color-accent)]"></i>
        </div>
        <h3 class="font-semibold text-[var(--color-text)]">Ready to Shadow?</h3>
        <p class="text-[var(--color-muted)]">The phrase will play <strong>${speakState.shadowingSettings.repeatCount} time(s)</strong> at <strong>${speakState.shadowingSettings.rate}× speed</strong> with <strong>${speakState.shadowingSettings.pauseMs}ms</strong> pauses.</p>
        <p class="text-sm text-[var(--color-muted)]">Total listening time: ~${formatDuration(loopDuration)}</p>
        <button id="start-shadowing" class="btn-primary w-full py-3 text-lg" data-lucide="play">Start Shadowing</button>
      </div>
    `;
  }

  function renderShadowingLooping(_item: StudySet['items'][0], _loopDuration: number): string {
    // Find current event in timeline
    // Simplified - just show progress
    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4 text-center" role="status" aria-live="polite">
        <div class="w-20 h-20 mx-auto rounded-full bg-[var(--color-accent-soft)] flex items-center justify-center animate-pulse">
          <i data-lucide="volume-2" class="w-10 h-10 text-[var(--color-accent)]"></i>
        </div>
        <h3 class="font-semibold text-[var(--color-text)]">Listening...</h3>
        <p class="text-[var(--color-muted)]">Listen carefully to the rhythm and intonation.</p>
        ${progressBar(50, 'Loop in progress')}
      </div>
    `;
  }

  function renderShadowingRecording(item: StudySet['items'][0]): string {
    const isRecording = speakState.mediaRecorder?.state === 'recording';
    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4" role="status" aria-live="polite">
        <div class="flex items-center justify-center gap-4">
          <div class="w-16 h-16 rounded-full ${isRecording ? 'bg-rose-100 dark:bg-rose-900/30 animate-pulse' : 'bg-[var(--color-accent-soft)]'} flex items-center justify-center">
            <i data-lucide="${isRecording ? 'mic' : 'mic-off'}" class="w-8 h-8 ${isRecording ? 'text-rose-600' : 'text-[var(--color-accent)]'}"></i>
          </div>
        </div>
        <h3 class="font-semibold text-[var(--color-text)] text-center">${isRecording ? 'Recording... Speak now!' : 'Your Turn to Speak'}</h3>
        <p class="text-[var(--color-muted)] text-center">${esc(item.prompt)}</p>

        <div class="flex gap-2">
          <button id="start-record" class="btn-primary flex-1" data-lucide="${isRecording ? 'square' : 'mic'}" ${speakState.micPermissionDenied ? 'disabled' : ''}>
            ${isRecording ? 'Stop Recording' : 'Start Recording'}
          </button>
          <button id="play-user" class="btn-secondary" data-lucide="volume-2" disabled>Play My Recording</button>
        </div>

        <div class="flex gap-2 pt-2">
          <button id="play-model" class="btn-secondary flex-1" data-lucide="volume-2">Play Model</button>
          <button id="done-shadowing" class="btn-primary flex-1" data-lucide="check" disabled>Done</button>
        </div>
      </div>
    `;
  }

  function renderShadowingResult(): string {
    // Placeholder - in real implementation would use scoring.ts
    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4 text-center" role="status" aria-live="polite">
        <div class="w-20 h-20 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
          <i data-lucide="check-circle" class="w-10 h-10 text-emerald-600"></i>
        </div>
        <h3 class="font-semibold text-[var(--color-text)]">Shadowing Complete!</h3>
        <p class="text-[var(--color-muted)]">Great job practicing. Compare your recording with the model.</p>
        <div class="flex gap-2">
          <button id="play-user" class="btn-secondary flex-1" data-lucide="volume-2">Play My Recording</button>
          <button id="play-model" class="btn-secondary flex-1" data-lucide="volume-2">Play Model</button>
        </div>
        <div class="flex gap-2 pt-2">
          <button id="try-again-shadow" class="btn-secondary flex-1" data-lucide="rotate-ccw">Try Again</button>
          <button id="next-shadow" class="btn-primary flex-1" data-lucide="chevron-right">Next</button>
        </div>
      </div>
    `;
  }

  function startShadowingLoop(item: StudySet['items'][0]): void {
    speakState.shadowingPhase = 'looping';
    speakState.shadowingTimeline = generateShadowingTimeline(item, speakState.shadowingSettings);

    // Play the loop sequence
    let eventIndex = 0;
    const playNext = () => {
      if (eventIndex >= speakState.shadowingTimeline.length) {
        speakState.shadowingPhase = 'recording';
        safeRender(renderModePanel);
        return;
      }

      const event = speakState.shadowingTimeline[eventIndex];
      const delay = eventIndex === 0 ? 0 : event.timeMs - speakState.shadowingTimeline[eventIndex - 1].timeMs;

      speakState.shadowingLoopTimer = window.setTimeout(() => {
        if (event.type === 'play') {
          playTTS(item.prompt, speakState.shadowingSettings.rate);
        }
        eventIndex++;
        playNext();
      }, delay);
    };

    playNext();
    safeRender(renderModePanel);
  }

  function toggleShadowingRecorder(): void {
    if (speakState.mediaRecorder?.state === 'recording') {
      speakState.mediaRecorder.stop();
      const doneBtn = root.querySelector('#done-shadowing') as HTMLButtonElement;
      const playBtn = root.querySelector('#play-user') as HTMLButtonElement;
      if (doneBtn) doneBtn.disabled = false;
      if (playBtn) playBtn.disabled = false;
      safeRender(renderModePanel);
      return;
    }

    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        speakState.micPermissionDenied = false;
        speakState.recordedChunks = [];
        speakState.mediaRecorder = new MediaRecorder(stream);
        speakState.mediaRecorder.ondataavailable = e => speakState.recordedChunks.push(e.data);
        speakState.mediaRecorder.onstop = () => {
          const blob = new Blob(speakState.recordedChunks, { type: 'audio/webm' });
          speakState.recordedChunks = [];
          stream.getTracks().forEach(t => t.stop());
          const playBtn = root.querySelector('#play-user') as HTMLButtonElement;
          const doneBtn = root.querySelector('#done-shadowing') as HTMLButtonElement;
          if (playBtn) { playBtn.disabled = false; (playBtn as any).blob = blob; }
          if (doneBtn) doneBtn.disabled = false;
          safeRender(renderModePanel);
        };
        speakState.mediaRecorder.start();
        speakState.shadowingRecordStart = Date.now();
        safeRender(renderModePanel);
      })
      .catch(() => {
        speakState.micPermissionDenied = true;
        toastError('Microphone access denied.');
        safeRender(renderModePanel);
      });
  }

  function finishShadowing(): void {
    speakState.shadowingPhase = 'result';
    progress.award(5, 'speak');
    progress.answered(true);
    progress.minutes(1);
    safeRender(renderModePanel);
  }

  function restartShadowing(): void {
    speakState.shadowingPhase = 'setup';
    safeRender(renderModePanel);
  }

  function navigateShadowingItem(delta: number): void {
    const maxIndex = (speakState.queue.length || speakState.currentSet!.items.length) - 1;
    speakState.currentItemIndex = clamp(speakState.currentItemIndex + delta, 0, maxIndex);
    speakState.shadowingPhase = 'setup';
    safeRender(renderModePanel);
  }

  // ============================================================================
  // FREE SPEAK MODE
  // ============================================================================

  function renderFreeMode(panel: HTMLElement): void {
    const { freePrompt, freeRecording, freeDurationSec, freeMetrics, freeAILoading, freeAIFeedback } = speakState;
    if (!freePrompt) return;

    const timeLeft = freeRecording && speakState.freeStartTime
      ? Math.max(0, freeDurationSec * 1000 - (Date.now() - speakState.freeStartTime))
      : freeDurationSec * 1000;
    const mins = Math.floor(timeLeft / 60000);
    const secs = Math.floor((timeLeft % 60000) / 1000);

    panel.innerHTML = `
      <div class="card p-6 space-y-6">
        <!-- Prompt -->
        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)]">
          <div class="flex items-center gap-3 mb-3">
            <i data-lucide="message-square" class="w-6 h-6 text-[var(--color-accent)]"></i>
            <span class="badge badge-accent">${freePrompt.difficulty}</span>
            <span class="badge">${freePrompt.lang}</span>
          </div>
          <p class="text-lg text-[var(--color-text)]">${esc(freePrompt.text)}</p>
        </div>

        ${!freeRecording && !freeMetrics ? renderFreeSetup(freeDurationSec) : ''}
        ${freeRecording ? renderFreeRecording(mins, secs) : ''}
        ${freeMetrics ? renderFreeResult(freeMetrics, freeAILoading, freeAIFeedback) : ''}
      </div>
    `;

    icons();

    if (!freeRecording && !freeMetrics) {
      panel.querySelector('#start-free')?.addEventListener('click', () => startFreeSpeaking());
      panel.querySelector('#new-prompt')?.addEventListener('click', () => pickNewPrompt());
    } else if (freeRecording) {
      panel.querySelector('#stop-free')?.addEventListener('click', () => stopFreeSpeaking());
    } else if (freeMetrics) {
      panel.querySelector('#try-again-free')?.addEventListener('click', () => resetFreeSpeaking());
      panel.querySelector('#new-prompt-free')?.addEventListener('click', () => pickNewPrompt());
      panel.querySelector('#get-ai-feedback')?.addEventListener('click', () => getAIFeedback());
    }
  }

  function renderFreeSetup(durationSec: number): string {
    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4 text-center">
        <h3 class="font-semibold text-[var(--color-text)]">Ready to Speak?</h3>
        <p class="text-[var(--color-muted)]">You'll have <strong>${durationSec} seconds</strong> to speak freely on the topic.</p>
        <p class="text-sm text-[var(--color-muted)]">${canListen() ? 'Live transcript will appear as you speak.' : 'Speech recognition unavailable — metrics will be calculated from your recording.'}</p>
        <div class="flex gap-2">
          <button id="start-free" class="btn-primary flex-1 py-3 text-lg" data-lucide="mic">Start Speaking</button>
          <button id="new-prompt" class="btn-secondary" data-lucide="shuffle">New Prompt</button>
        </div>
      </div>
    `;
  }

  function renderFreeRecording(mins: number, secs: number): string {
    return `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-4" role="status" aria-live="polite">
        <div class="flex items-center justify-center gap-4">
          <div class="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-900/30 animate-pulse flex items-center justify-center">
            <i data-lucide="mic" class="w-8 h-8 text-rose-600"></i>
          </div>
        </div>
        <h3 class="font-semibold text-[var(--color-text)] text-center">Speak Now!</h3>
        <div class="text-center">
          <div class="text-4xl font-mono font-bold text-[var(--color-accent)]" id="free-timer">${mins}:${String(secs).padStart(2, '0')}</div>
        </div>
        ${speakState.freeTranscript ? `
          <div class="p-3 rounded-lg bg-[var(--color-bg)] border border-[var(--color-border)] max-h-40 overflow-y-auto text-sm text-[var(--color-text)]">
            ${esc(speakState.freeTranscript)}
          </div>
        ` : ''}
        <button id="stop-free" class="btn-danger w-full py-3 text-lg" data-lucide="square">Stop & Analyze</button>
      </div>
    `;
  }

  function renderFreeResult(metrics: SpeakingMetrics, aiLoading: boolean, aiFeedback: string | null): string {
    const grade = getSpeakingGrade(metrics);
    const gradeColors: Record<string, string> = { A: 'text-emerald-600', B: 'text-blue-600', C: 'text-amber-600', D: 'text-orange-600', F: 'text-rose-600' };

    return `
      <div class="space-y-6" role="status" aria-live="polite">
        <!-- Grade -->
        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] text-center">
          <div class="text-6xl font-bold ${gradeColors[grade]}">${grade}</div>
          <p class="text-[var(--color-muted)]">${generateSummary(metrics)}</p>
        </div>

        <!-- Metrics Grid -->
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div class="card p-4 text-center">
            <div class="text-3xl font-bold text-[var(--color-accent)]">${metrics.wpm}</div>
            <div class="text-xs text-[var(--color-muted)]">WPM</div>
          </div>
          <div class="card p-4 text-center">
            <div class="text-3xl font-bold ${metrics.fillerCount <= 3 ? 'text-emerald-600' : metrics.fillerCount <= 6 ? 'text-amber-600' : 'text-rose-600'}">${metrics.fillerCount}</div>
            <div class="text-xs text-[var(--color-muted)]">Fillers</div>
          </div>
          <div class="card p-4 text-center">
            <div class="text-3xl font-bold text-[var(--color-text)]">${Math.round(metrics.uniqueWordRatio * 100)}%</div>
            <div class="text-xs text-[var(--color-muted)]">Unique Words</div>
          </div>
          <div class="card p-4 text-center">
            <div class="text-3xl font-bold text-[var(--color-text)]">${metrics.totalWords}</div>
            <div class="text-xs text-[var(--color-muted)]">Total Words</div>
          </div>
        </div>

        ${metrics.fillersFound.length > 0 ? `
          <div class="card p-4">
            <div class="font-medium text-[var(--color-text)] mb-2 flex items-center gap-2">
              <i data-lucide="alert-circle" class="w-5 h-5 text-amber-600"></i> Fillers detected
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${metrics.fillersFound.map(f => `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 text-sm">${esc(f)}</span>`).join('')}
            </div>
          </div>
        ` : ''}

        <!-- AI Feedback -->
        <div class="card p-4">
          <div class="font-medium text-[var(--color-text)] mb-3 flex items-center gap-2">
            <i data-lucide="bot" class="w-5 h-5 text-[var(--color-accent)]"></i> AI Feedback
          </div>
          ${aiLoading ? `
            <div class="flex items-center justify-center py-4 text-[var(--color-muted)]">
              <i data-lucide="loader-2" class="w-6 h-6 animate-spin mr-2"></i>Analyzing your speech...
            </div>
          ` : aiFeedback ? `
            <div class="prose prose-sm dark:prose-invert max-w-none text-[var(--color-text)]">${esc(aiFeedback).replace(/\n/g, '<br>')}</div>
          ` : `
            <button id="get-ai-feedback" class="btn-primary w-full" data-lucide="bot">Get AI Feedback</button>
            <p class="text-xs text-[var(--color-muted)] text-center mt-2">Uses your AI provider (Ollama or Gemini). Falls back to metrics-only if unavailable.</p>
          `}
        </div>

        <div class="flex gap-2">
          <button id="try-again-free" class="btn-secondary flex-1" data-lucide="rotate-ccw">Try Again</button>
          <button id="new-prompt-free" class="btn-primary flex-1" data-lucide="shuffle">New Prompt</button>
        </div>
      </div>
    `;
  }

  function startFreeSpeaking(): void {
    speakState.freeRecording = true;
    speakState.freeStartTime = Date.now();
    speakState.freeTranscript = '';
    speakState.freeMetrics = null;
    speakState.freeAIFeedback = null;

    // Start timer
    speakState.freeTimer = window.setInterval(() => {
      if (!root.isConnected) return;
      const timeLeft = Math.max(0, speakState.freeDurationSec * 1000 - (Date.now() - (speakState.freeStartTime || 0)));
      const mins = Math.floor(timeLeft / 60000);
      const secs = Math.floor((timeLeft % 60000) / 1000);
      const timerEl = root.querySelector('#free-timer');
      if (timerEl) timerEl.textContent = `${mins}:${String(secs).padStart(2, '0')}`;

      if (timeLeft <= 0) {
        stopFreeSpeaking();
      }
    }, 500);

    // Start recognition if available
    if (canListen()) {
      const { promise } = listen(speakState.recognitionLang);
      promise.then(result => {
        speakState.freeTranscript = result.transcript;
        safeRender(renderModePanel);
      }).catch(() => {}); // Ignore errors, fallback to recording

      // Also start MediaRecorder as backup
      startFreeRecorder();
    } else {
      startFreeRecorder();
    }

    safeRender(renderModePanel);
  }

  function startFreeRecorder(): void {
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        speakState.micPermissionDenied = false;
        speakState.recordedChunks = [];
        speakState.mediaRecorder = new MediaRecorder(stream);
        speakState.mediaRecorder.ondataavailable = e => speakState.recordedChunks.push(e.data);
        speakState.mediaRecorder.onstop = () => {
          stream.getTracks().forEach(t => t.stop());
        };
        speakState.mediaRecorder.start();
      })
      .catch(() => {
        speakState.micPermissionDenied = true;
      });
  }

  function stopFreeSpeaking(): void {
    speakState.freeRecording = false;
    if (speakState.freeTimer) {
      clearInterval(speakState.freeTimer);
      speakState.freeTimer = null;
    }

    // Stop media recorder
    if (speakState.mediaRecorder && speakState.mediaRecorder.state !== 'inactive') {
      speakState.mediaRecorder.stop();
    }

    const durationMs = speakState.freeStartTime ? Date.now() - speakState.freeStartTime : 0;
    speakState.freeMetrics = computeMetrics(speakState.freeTranscript || '', durationMs, speakState.recognitionLang);

    // Award XP based on grade
    const grade = getSpeakingGrade(speakState.freeMetrics);
    const xp = grade === 'A' ? 15 : grade === 'B' ? 10 : grade === 'C' ? 5 : 3;
    progress.award(xp, 'speak');
    progress.answered(true);
    progress.minutes(durationMs / 60000);

    safeRender(renderModePanel);
  }

  function resetFreeSpeaking(): void {
    speakState.freeRecording = false;
    speakState.freeTranscript = '';
    speakState.freeMetrics = null;
    speakState.freeAIFeedback = null;
    speakState.freeAILoading = false;
    speakState.freeStartTime = null;
    safeRender(renderModePanel);
  }

  function pickNewPrompt(): void {
    const lang = speakState.currentSet?.answerLang || speakState.currentSet?.promptLang || 'en-US';
    speakState.freePrompt = getRandomPrompt(lang) ?? getRandomPrompt('en-US') ?? null;
    resetFreeSpeaking();
  }

  async function getAIFeedback(): Promise<void> {
    if (!speakState.freeMetrics || !speakState.freePrompt) return;

    speakState.freeAILoading = true;
    safeRender(renderModePanel);

    try {
      const prompt = `A learner spoke for ${speakState.freeMetrics.durationSec} seconds on this topic: "${speakState.freePrompt.text}"

Their transcript: "${speakState.freeTranscript || '(no transcript available)'}"

Metrics:
- Words per minute: ${speakState.freeMetrics.wpm}
- Total words: ${speakState.freeMetrics.totalWords}
- Filler words: ${speakState.freeMetrics.fillerCount} (${speakState.freeMetrics.fillersFound.join(', ') || 'none'})
- Unique word ratio: ${Math.round(speakState.freeMetrics.uniqueWordRatio * 100)}%
- Grade: ${getSpeakingGrade(speakState.freeMetrics)}

Give brief, encouraging feedback (2-3 sentences) on fluency, vocabulary, and filler usage. Suggest one specific thing to improve.`;

      const feedback = await ai.ask(prompt, { temperature: 0.7, maxTokens: 300 });
      speakState.freeAIFeedback = feedback;
    } catch (err) {
      if (err instanceof AIUnavailableError) {
        speakState.freeAIFeedback = 'AI feedback unavailable. Your metrics summary: ' + generateSummary(speakState.freeMetrics);
      } else {
        speakState.freeAIFeedback = 'Could not get AI feedback. ' + generateSummary(speakState.freeMetrics);
      }
    } finally {
      speakState.freeAILoading = false;
      safeRender(renderModePanel);
    }
  }

  // ============================================================================
  // Shared Helpers
  // ============================================================================

  function playTTS(text: string, rate: number = 1.0, lang?: string): void {
    const targetLang = lang || speakState.recognitionLang;
    speak(text, targetLang, rate * speakState.ttsRate).catch(() => {});
  }

  // ============================================================================
  // Cleanup on Unmount
  // ============================================================================

  // The feature root is built before it is attached to the page, and render() bails out
  // while detached. So: do the first render when the root is first seen connected, and only
  // clean up once it has been connected and then removed.
  function initialRender(): void {
    if (setId) {
      library.get(setId).then(set => {
        if (set) {
          speakState.currentSet = set;
          speakState.recognitionLang = set.answerLang || set.promptLang || 'en-US';
          progress.moduleSet('speak_recognitionLang', speakState.recognitionLang);
          loadVoices();
          switchMode('pronounce');
        } else {
          safeRender(render);
        }
      });
    } else {
      safeRender(render);
    }
  }

  let wasConnected = false;
  const observer = new MutationObserver(() => {
    if (root.isConnected) {
      if (!wasConnected) {
        wasConnected = true;
        initialRender();
      }
      return;
    }
    if (!wasConnected) return;
    cleanup();
    observer.disconnect();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return root;
}