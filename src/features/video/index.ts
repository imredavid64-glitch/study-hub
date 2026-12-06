/** Video Lessons feature — interactive video with questions, crops, notes, AI suggestions. */
import { media } from '../../core/media.js';
import { progress } from '../../core/progress.js';
import { AIUnavailableError } from '../../core/ai.js';
import { esc, uid, formatDuration, debounce } from '../../core/util.js';
import { html, icons, pageHeader, emptyState, openDialog, confirmDialog, toastSuccess, toastError, toastInfo, sfx, confetti } from '../../ui/kit.js';
import {
  createPlayer,
  type Player,
  type PlayerSource,
  resetYtApiState,
} from './player.js';
import {
  listLessons,
  getLesson,
  saveLesson,
  deleteLesson,
  duplicateLesson,
  listAttempts,
  saveAttempt,
  exportLesson,
  importLesson,
  youtubeThumbnail,
  extractYouTubeId,
} from './storage.js';
import {
  parseTimestamp,
  formatTimestamp,
  parseTranscript,
  transcriptToText,
  activeCueIndex,
} from './time.js';
import {
  nextQuestion,
  gradeResponse,
  clampCrop,
  computeScore,
  enforceNoSkip,
} from './engine.js';
import {
  suggestQuestionsFromTranscript,
  suggestQuestionsLocal,
  type SuggestedQuestion,
} from './ai.js';
import type {
  Lesson,
  VideoQuestion,
  LearnerNote,
  Attempt,
  VideoSettings,
  Response,
} from './types.js';
import { DEFAULT_SETTINGS, RATES } from './types.js';

// ============================================================ Types & State

type Mode = 'library' | 'author' | 'watch' | 'results';

interface EditorState {
  mode: 'author' | 'watch' | 'results';
  lesson: Lesson;
  player: Player | null;
  playerContainer: HTMLElement | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  answered: Set<string>;
  answers: Array<{ qid: string; response: Response; correct: boolean; close: boolean; earned: number; at: number }>;
  rewatches: number;
  watchedSegments: Array<{ start: number; end: number }>;
  lastTime: number;
  settings: VideoSettings;
  showCaptions: boolean;
  showTranscript: boolean;
  activeCueIdx: number;
  attemptId: string;
  startedAt: number;
  focusGuardActive: boolean;
  cleanup: () => void;
}

// ============================================================ Helpers

/** The player needs a stored blob for local lessons; an imported lesson has none until the learner re-attaches their file. */
function toPlayerSource(source: Lesson['source']): PlayerSource | null {
  if (source.kind === 'youtube') return { kind: 'youtube', videoId: source.videoId };
  return source.blobId ? { kind: 'local', blobId: source.blobId, mime: source.mime, name: source.name } : null;
}

function lessonCard(lesson: Lesson, lastAttempt: Attempt | undefined): string {
  const thumb = lesson.source.kind === 'youtube'
    ? `<img src="${youtubeThumbnail(lesson.source.videoId)}" alt="" class="w-full h-40 object-cover" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex'"><div class="w-full h-40 hidden items-center justify-center bg-[var(--color-panel)]"><i data-lucide="film" class="w-10 h-10 text-[var(--color-muted)]"></i></div>`
    : `<div class="w-full h-40 flex items-center justify-center bg-[var(--color-panel)]"><i data-lucide="video" class="w-10 h-10 text-[var(--color-muted)]"></i></div>`;
  const dur = lesson.duration ? formatDuration(lesson.duration * 1000) : '—';
  const qCount = lesson.questions.length;
  const scoreHtml = lastAttempt
    ? `<span class="badge ${lastAttempt.percent >= 70 ? 'badge-success' : lastAttempt.percent >= 40 ? 'badge-warning' : 'badge-danger'}">${lastAttempt.percent}%</span>`
    : '<span class="badge badge-ghost">—</span>';
  return `
    <article class="card flex flex-col overflow-hidden" data-id="${esc(lesson.id)}">
      <div class="relative">${thumb}</div>
      <div class="p-4 flex-1 flex flex-col">
        <h3 class="font-semibold text-[var(--color-text)] truncate">${esc(lesson.title)}</h3>
        ${lesson.description ? `<p class="text-sm text-[var(--color-muted)] mt-1 line-clamp-2">${esc(lesson.description)}</p>` : ''}
        <div class="mt-auto flex items-center justify-between text-xs text-[var(--color-muted)] pt-2 border-t border-[var(--color-border)]">
          <span><i data-lucide="clock" class="w-3 h-3 inline"></i> ${esc(dur)}</span>
          <span><i data-lucide="help-circle" class="w-3 h-3 inline"></i> ${qCount} Q</span>
          <span>${scoreHtml}</span>
        </div>
      </div>
      <div class="p-3 border-t border-[var(--color-border)] flex gap-1">
        <button data-play class="btn-primary btn-sm flex-1" title="Watch"><i data-lucide="play" class="w-4 h-4"></i></button>
        <button data-edit class="btn-secondary btn-sm" title="Edit"><i data-lucide="pencil" class="w-4 h-4"></i></button>
        <button data-dupe class="btn-secondary btn-sm" title="Duplicate"><i data-lucide="copy" class="w-4 h-4"></i></button>
        <button data-export class="btn-secondary btn-sm" title="Export JSON"><i data-lucide="download" class="w-4 h-4"></i></button>
        <button data-delete class="btn-danger btn-sm" title="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>
    </article>
  `;
}

function youtubeIdInput(value = ''): string {
  return `
    <div class="space-y-2">
      <label class="block text-sm font-medium text-[var(--color-text)]">YouTube URL or Video ID</label>
      <input type="text" value="${esc(value)}" placeholder="https://youtu.be/abc123 or abc123" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" data-yt-input>
      <p class="text-xs text-[var(--color-muted)]">We load the YouTube IFrame API lazily. If offline or blocked, you'll see a clear message with an option to use a local file instead.</p>
    </div>
  `;
}

function localFileInput(blobId?: string, name?: string): string {
  return `
    <div class="space-y-2">
      <label class="block text-sm font-medium text-[var(--color-text)]">Local video/audio file</label>
      <input type="file" accept="video/*,audio/*" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" data-local-file>
      ${blobId ? `<p class="text-xs text-emerald-500"><i data-lucide="check-circle" class="w-3 h-3 inline"></i> Attached: ${esc(name ?? 'file')}</p>` : '<p class="text-xs text-[var(--color-muted)]">Stored in IndexedDB. Works offline.</p>'}
    </div>
  `;
}

function questionEditor(question: VideoQuestion, index: number): string {
  const kind = question.kind;
  const at = formatTimestamp(question.at);
  let inner = '';
  if (kind === 'mcq') {
    const opts = question.options ?? ['', '', ''];
    const correct = question.correct ?? [];
    inner = opts.map((opt, i) => `
      <div class="flex items-center gap-2">
        <input type="checkbox" ${correct.includes(i) ? 'checked' : ''} class="w-4 h-4 accent-[var(--color-accent)]" data-mcq-correct="${i}">
        <input type="text" value="${esc(opt)}" placeholder="Option ${i + 1}" class="flex-1 px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" data-mcq-opt="${i}">
        <button type="button" class="btn-ghost btn-sm text-[var(--color-danger)]" data-mcq-del="${i}" title="Remove option"><i data-lucide="x" class="w-3 h-3"></i></button>
      </div>
    `).join('');
    inner += `<button type="button" class="btn-ghost btn-sm mt-2" data-mcq-add><i data-lucide="plus" class="w-3 h-3 mr-1"></i>Add option (max 5)</button>`;
  } else if (kind === 'short') {
    const answers = (question.answers ?? ['']).join('; ');
    inner = `
      <textarea placeholder="Accepted answers, separated by semicolons (e.g., 'Paris; Paris, France')" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" rows="2" data-short-answers>${esc(answers)}</textarea>
      <p class="text-xs text-[var(--color-muted)]">Graded with typo tolerance. "a / b" in expected accepts alternatives.</p>
    `;
  } else if (kind === 'tf') {
    inner = `
      <div class="flex gap-4">
        <label class="flex items-center gap-2 cursor-pointer"><input type="radio" name="tf-${question.id}" ${question.truth ? 'checked' : ''} value="true" class="w-4 h-4 accent-[var(--color-accent)]"><span>True</span></label>
        <label class="flex items-center gap-2 cursor-pointer"><input type="radio" name="tf-${question.id}" ${!question.truth ? 'checked' : ''} value="false" class="w-4 h-4 accent-[var(--color-accent)]"><span>False</span></label>
      </div>
    `;
  } else if (kind === 'note') {
    inner = `
      <textarea placeholder="Explanation shown when video pauses here" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" rows="3" data-note-text>${esc(question.explanation ?? '')}</textarea>
      <p class="text-xs text-[var(--color-muted)]">Note cards pause playback but are not graded. Points = 0.</p>
    `;
  }
  return `
    <div class="card p-4 space-y-3" data-q-index="${index}" data-q-id="${esc(question.id)}">
      <div class="flex items-start justify-between gap-2">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2">
            <span class="badge badge-accent">${kind.toUpperCase()}</span>
            <input type="time" value="${at}" class="w-24 px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" data-q-time step="1">
            <span class="text-xs text-[var(--color-muted)]">Points: </span>
            <input type="number" value="${question.points}" min="0" max="100" class="w-16 px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" data-q-points>
          </div>
          <textarea placeholder="Question prompt" class="w-full mt-2 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" rows="2" data-q-prompt>${esc(question.prompt)}</textarea>
        </div>
        <div class="flex flex-col gap-1 shrink-0">
          <button type="button" class="btn-ghost btn-sm" data-q-up title="Move up"><i data-lucide="chevron-up" class="w-4 h-4"></i></button>
          <button type="button" class="btn-ghost btn-sm" data-q-down title="Move down"><i data-lucide="chevron-down" class="w-4 h-4"></i></button>
          <button type="button" class="btn-danger btn-sm" data-q-del title="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </div>
      </div>
      <div class="border-t border-[var(--color-border)] pt-3">${inner}</div>
      <div class="border-t border-[var(--color-border)] pt-3">
        <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Explanation (shown after answer)</label>
        <textarea class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" rows="2" data-q-explanation>${esc(question.explanation ?? '')}</textarea>
      </div>
    </div>
  `;
}

function watchOverlay(question: VideoQuestion): string {
  const kind = question.kind;
  let inner = '';
  if (kind === 'mcq') {
    const opts = question.options ?? [];
    inner = opts.map((opt, i) => `
      <button type="button" class="w-full text-left p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] transition-colors flex items-center gap-3" data-mcq-choice="${i}">
        <span class="w-8 h-8 rounded-full border border-[var(--color-border)] flex items-center justify-center font-medium text-[var(--color-text)]">${String.fromCharCode(65 + i)}</span>
        <span class="flex-1 text-[var(--color-text)]">${esc(opt)}</span>
      </button>
    `).join('');
  } else if (kind === 'short') {
    inner = `
      <input type="text" placeholder="Your answer..." class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-lg" data-short-input autofocus>
      <p class="text-xs text-[var(--color-muted)] mt-1">Press Enter to submit</p>
    `;
  } else if (kind === 'tf') {
    inner = `
      <div class="flex gap-4">
        <button type="button" class="flex-1 btn-primary" data-tf-true><i data-lucide="check" class="w-5 h-5 mr-2"></i>True</button>
        <button type="button" class="flex-1 btn-secondary" data-tf-false><i data-lucide="x" class="w-5 h-5 mr-2"></i>False</button>
      </div>
    `;
  } else if (kind === 'note') {
    inner = `
      <div class="prose text-[var(--color-text)]">${esc(question.explanation ?? '')}</div>
      <button type="button" class="btn-primary mt-4 w-full" data-note-continue><i data-lucide="play" class="w-4 h-4 mr-2"></i>Continue</button>
    `;
  }
  return `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" data-overlay role="dialog" aria-modal="true" aria-label="Question">
      <div class="card w-full max-w-lg max-h-[85vh] overflow-y-auto animate-slide-up">
        <div class="p-5 border-b border-[var(--color-border)] flex items-center justify-between">
          <h3 class="font-semibold text-[var(--color-text)]">${esc(kind === 'note' ? 'Note' : 'Question')}</h3>
          <span class="badge badge-accent">${kind.toUpperCase()}</span>
        </div>
        <div class="p-5 space-y-4">
          <p class="text-lg text-[var(--color-text)]">${esc(question.prompt)}</p>
          ${inner}
        </div>
      </div>
    </div>
  `;
}

function feedbackOverlay(question: VideoQuestion, result: { correct: boolean; close: boolean; earned: number; explanation?: string }): string {
  const icon = result.correct ? 'check-circle' : result.close ? 'alert-circle' : 'x-circle';
  const color = result.correct ? 'text-emerald-500' : result.close ? 'text-amber-500' : 'text-red-500';
  const label = result.correct ? 'Correct!' : result.close ? 'Close!' : 'Incorrect';
  const rewatch = result.correct || question.kind === 'note' ? '' : `
    <button type="button" class="btn-secondary" data-rewatch><i data-lucide="rotate-ccw" class="w-4 h-4 mr-2"></i>Rewatch segment</button>
  `;
  return `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" data-feedback role="dialog" aria-modal="true" aria-label="Feedback">
      <div class="card w-full max-w-lg animate-pop">
        <div class="p-5 text-center">
          <i data-lucide="${icon}" class="w-16 h-16 mx-auto mb-3 ${color}"></i>
          <h3 class="font-semibold text-xl ${color}">${label}</h3>
          ${result.close ? '<p class="text-sm text-amber-500 mt-1">Right idea, minor typo.</p>' : ''}
          ${result.earned > 0 ? `<p class="text-sm text-[var(--color-muted)] mt-1">+${result.earned} XP</p>` : ''}
          ${result.explanation ? `<div class="mt-4 p-3 rounded-lg bg-[var(--color-panel)] text-sm text-[var(--color-text)]">${esc(result.explanation)}</div>` : ''}
          <div class="mt-4 flex gap-2 justify-center">${rewatch}<button type="button" class="btn-primary" data-continue><i data-lucide="play" class="w-4 h-4 mr-2"></i>Continue</button></div>
        </div>
      </div>
    </div>
  `;
}

function resultsScreen(attempt: Attempt, lesson: Lesson): string {
  const { score, maxScore: maxS, percent } = computeScore(attempt.answers, attempt.questions);
  return `
    <div class="space-y-6 animate-fade-in">
      ${pageHeader('Results', `${lesson.title} — ${percent}% (${score}/${maxS} pts)`)}
      <div class="grid gap-4 sm:grid-cols-3">
        <div class="card p-5 text-center"><div class="text-3xl font-bold ${percent >= 70 ? 'text-emerald-500' : percent >= 40 ? 'text-amber-500' : 'text-red-500'}">${percent}%</div><div class="text-[var(--color-muted)]">Score</div></div>
        <div class="card p-5 text-center"><div class="text-3xl font-bold text-[var(--color-text)]">${formatDuration(attempt.watchedSec * 1000)}</div><div class="text-[var(--color-muted)]">Time watched</div></div>
        <div class="card p-5 text-center"><div class="text-3xl font-bold text-[var(--color-text)]">${attempt.rewatches}</div><div class="text-[var(--color-muted)]">Rewatches</div></div>
      </div>
      <div class="card p-5">
        <h3 class="font-semibold text-[var(--color-text)] mb-3">Question Review</h3>
        <div class="space-y-3" data-review>
          ${attempt.questions.map(q => {
            const ans = attempt.answers.find(a => a.qid === q.id);
            const correct = ans?.correct ?? false;
            const close = ans?.close ?? false;
            const earned = ans?.earned ?? 0;
            return `
              <div class="flex items-start gap-3 p-3 rounded-lg ${correct ? 'bg-emerald-500/10 border border-emerald-500/20' : close ? 'bg-amber-500/10 border border-amber-500/20' : 'bg-red-500/10 border border-red-500/20'}">
                <i data-lucide="${correct ? 'check-circle' : close ? 'alert-circle' : 'x-circle'}" class="w-5 h-5 shrink-0 ${correct ? 'text-emerald-500' : close ? 'text-amber-500' : 'text-red-500'} mt-0.5"></i>
                <div class="flex-1 min-w-0">
                  <p class="font-medium text-[var(--color-text)]">${esc(q.prompt)}</p>
                  <p class="text-sm text-[var(--color-muted)]">${formatTimestamp(q.at)} · ${q.kind.toUpperCase()} · ${earned}/${q.points} pts</p>
                  ${q.explanation ? `<p class="text-sm text-[var(--color-text)] mt-1">${esc(q.explanation)}</p>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
      <div class="flex gap-2 justify-center">
        <button class="btn-primary" data-retry><i data-lucide="rotate-ccw" class="w-4 h-4 mr-2"></i>Try Again</button>
        <button class="btn-secondary" data-library><i data-lucide="library" class="w-4 h-4 mr-2"></i>Back to Library</button>
      </div>
    </div>
  `;
}

// ============================================================ Main Feature

export function videoFeature(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'h-full flex flex-col';
  root.id = 'video-feature';

  // Root state
  let currentMode: Mode = 'library';
  let editor: EditorState | null = null;
  let libraryAbort = new AbortController();
  let searchQuery = '';

  // ---- Render entry ----
  function render(): void {
    root.innerHTML = `
      <div id="video-header" class="flex-shrink-0">${pageHeader('Video Lessons', 'Interactive lessons with questions, notes, and AI suggestions')}</div>
      <div id="video-body" class="flex-1 overflow-auto"></div>
    `;
    const body = root.querySelector('#video-body') as HTMLDivElement;
    switch (currentMode) {
      case 'library': renderLibrary(body); break;
      case 'author': renderAuthor(body); break;
      case 'watch': renderWatch(body); break;
      case 'results': renderResults(body); break;
    }
    icons();
  }

  // ---- LIBRARY MODE ----
  function renderLibrary(body: HTMLElement): void {
    libraryAbort.abort();
    libraryAbort = new AbortController();

    async function loadAndRender() {
      const [lessons, attempts] = await Promise.all([listLessons(), listAttempts()]);
      const lastByLesson = new Map<string, Attempt>();
      for (const a of attempts) if (!lastByLesson.has(a.lessonId)) lastByLesson.set(a.lessonId, a);

      const filtered = lessons.filter(l =>
        l.title.toLowerCase().includes(searchQuery.toLowerCase())
      );

      body.innerHTML = `
        <div class="p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex-1 min-w-[200px]">
              <input type="search" value="${esc(searchQuery)}" placeholder="Search lessons..." class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" data-search>
            </div>
            <div class="flex gap-2">
              <button class="btn-primary" data-new-youtube><i data-lucide="youtube" class="w-4 h-4 mr-2"></i>New YouTube Lesson</button>
              <button class="btn-primary" data-new-local><i data-lucide="upload" class="w-4 h-4 mr-2"></i>New Local Lesson</button>
              <button class="btn-secondary" data-import><i data-lucide="upload-cloud" class="w-4 h-4 mr-2"></i>Import JSON</button>
            </div>
          </div>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-grid>
            ${filtered.length
              ? filtered.map(l => lessonCard(l, lastByLesson.get(l.id))).join('')
              : emptyState('film', 'No lessons yet', 'Create your first interactive video lesson', '<button class="btn-primary" data-new-youtube><i data-lucide="youtube" class="w-4 h-4 mr-2"></i>New YouTube Lesson</button>')
            }
          </div>
        </div>
      `;
      icons();

      // Search
      const searchInput = body.querySelector('[data-search]') as HTMLInputElement;
      searchInput?.addEventListener('input', debounce((e: Event) => {
        searchQuery = (e.target as HTMLInputElement).value;
        renderLibrary(body);
      }, 150));

      // Buttons
      body.querySelector('[data-new-youtube]')?.addEventListener('click', () => startAuthor({ kind: 'youtube', videoId: '' }));
      body.querySelector('[data-new-local]')?.addEventListener('click', () => startAuthor({ kind: 'local', blobId: '', name: '' }));
      body.querySelector('[data-import]')?.addEventListener('click', handleImport);

      // Card actions
      body.querySelectorAll<HTMLElement>('[data-id]').forEach(card => {
        const id = card.getAttribute('data-id')!;
        card.querySelector('[data-play]')?.addEventListener('click', () => startWatch(id));
        card.querySelector('[data-edit]')?.addEventListener('click', () => startAuthor(id));
        card.querySelector('[data-dupe]')?.addEventListener('click', async () => {
          const copy = await duplicateLesson(id);
          if (copy) { toastSuccess('Lesson duplicated'); renderLibrary(body); }
        });
        card.querySelector('[data-export]')?.addEventListener('click', async () => {
          const lesson = await getLesson(id);
          if (lesson) downloadJSON(exportLesson(lesson), `${lesson.title}.json`);
        });
        card.querySelector('[data-delete]')?.addEventListener('click', async () => {
          if (await confirmDialog(`Delete "${card.querySelector('h3')?.textContent}"?`)) {
            await deleteLesson(id);
            toastSuccess('Lesson deleted');
            renderLibrary(body);
          }
        });
      });
    }

    loadAndRender();
  }

  // ---- AUTHOR MODE ----
  async function startAuthor(input: { kind: 'youtube'; videoId: string } | { kind: 'local'; blobId: string; name: string } | string): Promise<void> {
    currentMode = 'author';
    let lesson: Lesson;
    if (typeof input === 'string') {
      const existing = await getLesson(input);
      if (!existing) { toastError('Lesson not found'); currentMode = 'library'; render(); return; }
      lesson = existing;
    } else {
      lesson = {
        id: `video_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title: '',
        description: '',
        source: input.kind === 'youtube' ? { kind: 'youtube', videoId: input.videoId } : { kind: 'local', blobId: input.blobId, name: input.name },
        crop: undefined,
        noSkipping: false,
        questions: [],
        transcript: [],
        notes: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    }
    editor = {
      mode: 'author',
      lesson,
      player: null,
      playerContainer: null,
      isPlaying: false,
      currentTime: 0,
      duration: lesson.duration ?? NaN,
      answered: new Set(),
      answers: [],
      rewatches: 0,
      watchedSegments: [],
      lastTime: 0,
      settings: { ...DEFAULT_SETTINGS, ...progress.moduleGet<VideoSettings>('video', DEFAULT_SETTINGS) },
      showCaptions: true,
      showTranscript: true,
      activeCueIdx: -1,
      attemptId: '',
      startedAt: Date.now(),
      focusGuardActive: false,
      cleanup: () => {},
    };
    render();
  }

  function renderAuthor(body: HTMLElement): void {
    const lesson = editor?.lesson;
    if (!lesson) return;

    body.innerHTML = `
      <div class="p-5 space-y-6 max-w-4xl mx-auto">
        ${pageHeader(lesson.id.startsWith('video_') ? 'New Lesson' : 'Edit Lesson', '')}

        <!-- Source -->
        <section class="card p-5 space-y-4" data-source>
          <h3 class="font-semibold text-[var(--color-text)]">Video Source</h3>
          ${lesson.source.kind === 'youtube'
            ? youtubeIdInput(lesson.source.videoId)
            : localFileInput(lesson.source.blobId, lesson.source.name)}
          <div class="flex gap-2">
            <button type="button" class="btn-secondary btn-sm" data-switch-youtube ${lesson.source.kind === 'youtube' ? 'disabled' : ''}><i data-lucide="youtube" class="w-4 h-4 mr-1"></i>Switch to YouTube</button>
            <button type="button" class="btn-secondary btn-sm" data-switch-local ${lesson.source.kind === 'local' ? 'disabled' : ''}><i data-lucide="upload" class="w-4 h-4 mr-1"></i>Switch to Local File</button>
          </div>
        </section>

        <!-- Basics -->
        <section class="card p-5 space-y-4">
          <h3 class="font-semibold text-[var(--color-text)]">Basics</h3>
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Title</label>
              <input type="text" value="${esc(lesson.title)}" placeholder="Lesson title" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" data-title>
            </div>
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Description</label>
              <textarea placeholder="Optional description" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" rows="2" data-desc>${esc(lesson.description ?? '')}</textarea>
            </div>
          </div>
          <div class="flex items-center gap-4">
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" ${lesson.noSkipping ? 'checked' : ''} class="w-4 h-4 accent-[var(--color-accent)]" data-no-skip>
              <span class="text-sm text-[var(--color-text)]">No skipping (require answering before continuing)</span>
            </label>
          </div>
        </section>

        <!-- Crop -->
        <section class="card p-5 space-y-4" data-crop>
          <h3 class="font-semibold text-[var(--color-text)]">Crop (optional)</h3>
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Start (seconds)</label>
              <input type="number" value="${lesson.crop?.start ?? 0}" min="0" step="0.1" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" data-crop-start>
            </div>
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1">End (seconds)</label>
              <input type="number" value="${lesson.crop?.end ?? (lesson.duration ?? 0)}" min="0" step="0.1" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]" data-crop-end>
            </div>
          </div>
          <p class="text-xs text-[var(--color-muted)]">Leave empty or 0 to use full video. Duration will be detected when you load the video in the timeline below.</p>
        </section>

        <!-- Timeline / Questions -->
        <section class="card p-5 space-y-4" data-timeline>
          <div class="flex items-center justify-between">
            <h3 class="font-semibold text-[var(--color-text)]">Questions & Notes</h3>
            <div class="flex gap-2">
              <button type="button" class="btn-primary btn-sm" data-add-mcq><i data-lucide="list" class="w-4 h-4 mr-1"></i>Add Multiple Choice</button>
              <button type="button" class="btn-secondary btn-sm" data-add-short><i data-lucide="type" class="w-4 h-4 mr-1"></i>Add Short Answer</button>
              <button type="button" class="btn-secondary btn-sm" data-add-tf><i data-lucide="square-check-big" class="w-4 h-4 mr-1"></i>Add True/False</button>
              <button type="button" class="btn-secondary btn-sm" data-add-note><i data-lucide="sticky-note" class="w-4 h-4 mr-1"></i>Add Note Card</button>
            </div>
          </div>
          <div class="space-y-3" data-questions>
            ${lesson.questions.length
              ? lesson.questions.map((q, i) => questionEditor(q, i)).join('')
              : '<p class="text-center text-[var(--color-muted)] py-8">No questions yet. Add some above.</p>'}
          </div>
        </section>

        <!-- Transcript -->
        <section class="card p-5 space-y-4" data-transcript>
          <div class="flex items-center justify-between">
            <h3 class="font-semibold text-[var(--color-text)]">Transcript / Captions</h3>
            <div class="flex gap-2">
              <button type="button" class="btn-secondary btn-sm" data-paste-transcript><i data-lucide="clipboard" class="w-4 h-4 mr-1"></i>Paste Transcript</button>
              <button type="button" class="btn-primary btn-sm" data-ai-suggest><i data-lucide="sparkles" class="w-4 h-4 mr-1"></i>Suggest Questions with AI</button>
            </div>
          </div>
          <textarea placeholder="Paste transcript with timestamps (e.g., '0:00 Hello\n1:30 World')" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] font-mono text-sm" rows="6" data-transcript-text>${transcriptToText(lesson.transcript)}</textarea>
          <p class="text-xs text-[var(--color-muted)]">Format: <code>mm:ss text</code> or timestamp on its own line followed by text. YouTube transcript copy-paste works.</p>
        </section>

        <!-- Actions -->
        <div class="flex gap-3 justify-end pt-4 border-t border-[var(--color-border)]">
          <button class="btn-secondary" data-cancel><i data-lucide="x" class="w-4 h-4 mr-1"></i>Cancel</button>
          <button class="btn-primary" data-save><i data-lucide="save" class="w-4 h-4 mr-1"></i>Save Lesson</button>
          <button class="btn-primary" data-preview><i data-lucide="play" class="w-4 h-4 mr-1"></i>Preview</button>
        </div>
      </div>
    `;
    icons();
    bindAuthorEvents(body, lesson);
  }

  function bindAuthorEvents(body: HTMLElement, lesson: Lesson): void {
    // Source switching
    body.querySelector('[data-switch-youtube]')?.addEventListener('click', () => {
      lesson.source = { kind: 'youtube', videoId: '' };
      renderAuthor(body);
    });
    body.querySelector('[data-switch-local]')?.addEventListener('click', () => {
      lesson.source = { kind: 'local', blobId: '', name: '' };
      renderAuthor(body);
    });

    // Basics
    body.querySelector('[data-title]')?.addEventListener('input', (e) => { lesson.title = (e.target as HTMLInputElement).value; });
    body.querySelector('[data-desc]')?.addEventListener('input', (e) => { lesson.description = (e.target as HTMLTextAreaElement).value; });
    body.querySelector('[data-no-skip]')?.addEventListener('change', (e) => { lesson.noSkipping = (e.target as HTMLInputElement).checked; });

    // Crop
    body.querySelector('[data-crop-start]')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value) || 0;
      lesson.crop = { ...(lesson.crop ?? { start: 0, end: lesson.duration ?? 0 }), start: v };
    });
    body.querySelector('[data-crop-end]')?.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value) || 0;
      lesson.crop = { ...(lesson.crop ?? { start: 0, end: lesson.duration ?? 0 }), end: v };
    });

    // Questions container
    const qContainer = body.querySelector('[data-questions]') as HTMLDivElement;

    // Add question buttons
    body.querySelector('[data-add-mcq]')?.addEventListener('click', () => addQuestion(lesson, 'mcq', qContainer));
    body.querySelector('[data-add-short]')?.addEventListener('click', () => addQuestion(lesson, 'short', qContainer));
    body.querySelector('[data-add-tf]')?.addEventListener('click', () => addQuestion(lesson, 'tf', qContainer));
    body.querySelector('[data-add-note]')?.addEventListener('click', () => addQuestion(lesson, 'note', qContainer));

    // Existing question events (delegated)
    qContainer.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      const card = target.closest('[data-q-index]') as HTMLElement;
      if (!card) return;
      const idx = parseInt(card.dataset.qIndex!, 10);
      const q = lesson.questions[idx];
      if (target.matches('[data-q-prompt]')) q.prompt = target.value;
      else if (target.matches('[data-q-time]')) {
        const parsed = parseTimestamp(target.value);
        if (parsed !== null) q.at = parsed;
      } else if (target.matches('[data-q-points]')) q.points = parseInt(target.value, 10) || 0;
      else if (target.matches('[data-q-explanation]')) q.explanation = target.value;
      else if (target.matches('[data-mcq-opt]')) {
        const i = parseInt(target.dataset.mcqOpt!, 10);
        if (q.options) q.options[i] = target.value;
      } else if (target.matches('[data-short-answers]')) {
        q.answers = target.value.split(';').map(s => s.trim()).filter(Boolean);
      } else if (target.matches('[data-note-text]')) q.explanation = target.value;
      else if (target.matches('input[name^="tf-"]')) q.truth = target.value === 'true';
      else if (target.matches('[data-mcq-correct]')) {
        const i = parseInt(target.dataset.mcqCorrect!, 10);
        if (!q.correct) q.correct = [];
        if (target.checked) { if (!q.correct.includes(i)) q.correct.push(i); }
        else q.correct = q.correct.filter(c => c !== i);
      }
    });

    qContainer.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const card = target.closest('[data-q-index]') as HTMLElement;
      if (!card) return;
      const idx = parseInt(card.dataset.qIndex!, 10);
      if (target.matches('[data-mcq-add]')) {
        const q = lesson.questions[idx];
        if ((q.options?.length ?? 0) < 5) {
          q.options = [...(q.options ?? []), ''];
          renderAuthor(body);
        }
      } else if (target.matches('[data-mcq-del]')) {
        const i = parseInt(target.dataset.mcqDel!, 10);
        const q = lesson.questions[idx];
        if (q.options) { q.options.splice(i, 1); if (q.correct) q.correct = q.correct.map(c => c > i ? c - 1 : c).filter(c => c !== i); renderAuthor(body); }
      } else if (target.matches('[data-q-up]') && idx > 0) {
        [lesson.questions[idx - 1], lesson.questions[idx]] = [lesson.questions[idx], lesson.questions[idx - 1]];
        renderAuthor(body);
      } else if (target.matches('[data-q-down]') && idx < lesson.questions.length - 1) {
        [lesson.questions[idx + 1], lesson.questions[idx]] = [lesson.questions[idx], lesson.questions[idx + 1]];
        renderAuthor(body);
      } else if (target.matches('[data-q-del]')) {
        lesson.questions.splice(idx, 1);
        renderAuthor(body);
      }
    });

    // Transcript
    body.querySelector('[data-transcript-text]')?.addEventListener('input', (e) => {
      lesson.transcript = parseTranscript((e.target as HTMLTextAreaElement).value);
    });
    body.querySelector('[data-paste-transcript]')?.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        const ta = body.querySelector('[data-transcript-text]') as HTMLTextAreaElement;
        ta.value = text;
        ta.dispatchEvent(new Event('input'));
      } catch { toastError('Could not read clipboard'); }
    });
    body.querySelector('[data-ai-suggest]')?.addEventListener('click', async () => {
      if (!lesson.transcript.length) { toastError('Add a transcript first'); return; }
      const btn = body.querySelector('[data-ai-suggest]') as HTMLButtonElement;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader" class="w-4 h-4 animate-spin mr-1"></i>Thinking...';
      icons();
      try {
        const result = await suggestQuestionsFromTranscript(lesson.transcript, { count: 5 });
        if (!result.questions.length) { toastInfo('No suggestions generated'); return; }
        // Show review dialog
        const d = openDialog('Review AI Suggestions', { wide: true });
        d.body.innerHTML = result.questions.map((sq, i) => `
          <div class="card p-4 mb-3 space-y-2" data-sq="${i}">
            <div class="flex items-center gap-2">
              <input type="checkbox" checked class="w-4 h-4 accent-[var(--color-accent)]">
              <span class="badge badge-accent">${sq.kind.toUpperCase()}</span>
              <span class="text-xs text-[var(--color-muted)]">${formatTimestamp(sq.at)}</span>
              <span class="font-medium text-[var(--color-text)] flex-1">${esc(sq.prompt)}</span>
            </div>
            <input type="hidden" value='${JSON.stringify(sq)}'>
          </div>
        `).join('');
        d.body.insertAdjacentHTML('beforeend', '<div class="flex justify-end gap-2"><button class="btn-secondary" data-cancel>Cancel</button><button class="btn-primary" data-add>Add Selected</button></div>');
        icons();
        d.body.querySelector('[data-add]')?.addEventListener('click', () => {
          d.body.querySelectorAll<HTMLElement>('[data-sq] input[type="checkbox"]:checked').forEach(cb => {
            const sq = JSON.parse((cb.closest('[data-sq]')?.querySelector('input[type="hidden"]') as HTMLInputElement).value);
            addQuestionFromSuggestion(lesson, sq);
          });
          d.close();
          renderAuthor(body);
        });
        d.body.querySelector('[data-cancel]')?.addEventListener('click', () => d.close());
      } catch (e) {
        if (e instanceof AIUnavailableError) {
          // Local fallback
          const local = suggestQuestionsLocal(lesson.transcript, 5);
          for (const sq of local) addQuestionFromSuggestion(lesson, sq);
          renderAuthor(body);
          toastInfo('AI unavailable — added local suggestions');
        } else {
          toastError('Failed to generate suggestions');
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="sparkles" class="w-4 h-4 mr-1"></i>Suggest Questions with AI';
        icons();
      }
    });

    // Source file input
    const localFileInputEl = body.querySelector('[data-local-file]') as HTMLInputElement;
    localFileInputEl?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const id = await media.save(file, file.name, { maxDim: 999999, quality: 1 }); // no downscale
      lesson.source = { kind: 'local', blobId: id, name: file.name, mime: file.type };
      renderAuthor(body);
      toastSuccess('File saved');
    });

    // YouTube input
    body.querySelector('[data-yt-input]')?.addEventListener('input', (e) => {
      const val = (e.target as HTMLInputElement).value;
      const id = extractYouTubeId(val);
      if (id && lesson.source.kind === 'youtube') lesson.source.videoId = id;
    });

    // Actions
    body.querySelector('[data-cancel]')?.addEventListener('click', () => { currentMode = 'library'; render(); });
    body.querySelector('[data-save]')?.addEventListener('click', async () => {
      if (!lesson.title.trim()) { toastError('Title required'); return; }
      if (lesson.source.kind === 'youtube' && !lesson.source.videoId) { toastError('YouTube video ID required'); return; }
      if (lesson.source.kind === 'local' && !lesson.source.blobId) { toastError('Local file required'); return; }
      // Validate crop
      if (lesson.crop) lesson.crop = clampCrop(lesson.crop, lesson.duration ?? 0) ?? undefined;
      await saveLesson(lesson);
      toastSuccess('Lesson saved');
      currentMode = 'library';
      render();
    });
    body.querySelector('[data-preview]')?.addEventListener('click', () => startWatch(lesson.id));
  }

  function addQuestion(lesson: Lesson, kind: VideoQuestion['kind'], container: HTMLElement): void {
    const at = editor?.currentTime ?? (lesson.questions.length ? lesson.questions[lesson.questions.length - 1].at + 30 : 0);
    const base: VideoQuestion = {
      id: uid('q'),
      kind,
      at,
      prompt: '',
      points: kind === 'note' ? 0 : 5,
      explanation: '',
    };
    if (kind === 'mcq') { base.options = ['', '', '']; base.correct = [0]; }
    else if (kind === 'short') { base.answers = ['']; }
    else if (kind === 'tf') { base.truth = true; }
    lesson.questions.push(base);
    renderAuthor(container.closest('[data-timeline]')?.querySelector('[data-questions]') as HTMLElement ?? container);
  }

  function addQuestionFromSuggestion(lesson: Lesson, sq: SuggestedQuestion): void {
    const q: VideoQuestion = {
      id: uid('q'),
      kind: sq.kind,
      at: sq.at,
      prompt: sq.prompt,
      points: sq.points,
      explanation: sq.explanation ?? '',
    };
    if (sq.kind === 'mcq') { q.options = sq.options; q.correct = sq.correct; }
    else if (sq.kind === 'short') { q.answers = sq.answers; }
    else if (sq.kind === 'tf') { q.truth = sq.truth; }
    lesson.questions.push(q);
  }

  // ---- WATCH MODE ----
  async function startWatch(lessonId: string): Promise<void> {
    const lesson = await getLesson(lessonId);
    if (!lesson) { toastError('Lesson not found'); return; }
    currentMode = 'watch';
    render();
  }

  function renderWatch(body: HTMLElement): void {
    const lesson = editor?.lesson;
    if (!lesson) return;

    body.innerHTML = `
      <div class="h-full flex flex-col">
        <!-- Player area -->
        <div class="relative bg-black flex-shrink-0" data-player-wrap style="aspect-ratio: 16/9; min-height: 200px;">
          <div id="player-container" class="w-full h-full"></div>
          <div class="absolute inset-0 flex items-center justify-center" data-loading>
            <div class="flex flex-col items-center gap-3 text-white">
              <i data-lucide="loader" class="w-10 h-10 animate-spin"></i>
              <span>Loading video...</span>
            </div>
          </div>
          <div class="absolute inset-0 hidden" data-error>
            <div class="flex flex-col items-center justify-center h-full p-4 text-white bg-black/80">
              <i data-lucide="alert-triangle" class="w-12 h-12 mb-3 text-amber-400"></i>
              <p class="text-center mb-4" data-error-msg></p>
              <div class="flex gap-2">
                <button class="btn-primary" data-retry-load><i data-lucide="refresh-cw" class="w-4 h-4 mr-1"></i>Retry</button>
                ${lesson.source.kind === 'youtube' ? '<button class="btn-secondary" data-use-local>Use local file instead</button>' : ''}
              </div>
            </div>
          </div>
        </div>

        <!-- Captions bar -->
        <div class="px-4 py-2 bg-[var(--color-panel)] border-b border-[var(--color-border)]" data-captions-wrap>
          <p class="text-center text-[var(--color-text)] max-w-3xl mx-auto" data-captions></p>
        </div>

        <!-- Controls -->
        <div class="p-3 bg-[var(--color-panel)] border-b border-[var(--color-border)] flex flex-col sm:flex-row items-center justify-between gap-3" data-controls>
          <div class="flex items-center gap-3 flex-1">
            <button class="btn-secondary btn-sm" data-play-pause><i data-lucide="play" class="w-5 h-5" data-play-icon></i></button>
            <button class="btn-secondary btn-sm" data-seek-back title="Rewind 5s (←)"><i data-lucide="skip-back" class="w-5 h-5"></i></button>
            <div class="flex-1 flex items-center gap-2">
              <span class="text-sm text-[var(--color-muted)] w-10 text-right" data-time-current>0:00</span>
              <input type="range" min="0" max="100" value="0" class="flex-1 h-2 accent-[var(--color-accent)]" data-seek>
              <span class="text-sm text-[var(--color-muted)] w-10" data-time-total>0:00</span>
            </div>
            <button class="btn-secondary btn-sm" data-seek-fwd title="Forward 5s (→)"><i data-lucide="skip-forward" class="w-5 h-5"></i></button>
          </div>
          <div class="flex items-center gap-3">
            <select class="px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" data-rate>
              ${RATES.map(r => `<option value="${r}" ${r === 1 ? 'selected' : ''}>${r}×</option>`).join('')}
            </select>
            <button class="btn-secondary btn-sm" data-captions-toggle title="Toggle captions"><i data-lucide="cc" class="w-4 h-4"></i></button>
            <button class="btn-secondary btn-sm" data-transcript-toggle title="Toggle transcript"><i data-lucide="list" class="w-4 h-4"></i></button>
            <button class="btn-secondary btn-sm" data-notes-toggle title="My notes"><i data-lucide="pen-square" class="w-4 h-4"></i></button>
          </div>
        </div>

        <!-- Transcript / Notes sidebar (mobile: bottom sheet) -->
        <div class="hidden sm:block border-t border-[var(--color-border)]" data-sidebar>
          <div class="flex flex-1 overflow-hidden" style="height: 240px;">
            <div class="w-1/2 border-r border-[var(--color-border)] overflow-y-auto p-3" data-transcript-panel>
              <h4 class="font-medium text-[var(--color-text)] mb-2">Transcript</h4>
              <div class="space-y-1" data-transcript-list>${renderTranscriptList(lesson, 0)}</div>
            </div>
            <div class="w-1/2 overflow-y-auto p-3" data-notes-panel>
              <div class="flex items-center justify-between mb-2">
                <h4 class="font-medium text-[var(--color-text)]">My Notes</h4>
                <button class="btn-primary btn-sm" data-add-note-here><i data-lucide="plus" class="w-3 h-3 mr-1"></i>Add Note</button>
              </div>
              <div class="space-y-2" data-notes-list>${renderNotesList(lesson)}</div>
            </div>
          </div>
        </div>

        <!-- Mobile bottom sheets -->
        <div class="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--color-bg)] border-t border-[var(--color-border)] max-h-[60vh] overflow-hidden" data-mobile-sheets>
          <div class="flex border-b border-[var(--color-border)]">
            <button class="flex-1 py-2 text-sm font-medium text-[var(--color-muted)]" data-sheet-tab="transcript"><i data-lucide="list" class="w-4 h-4 inline mr-1"></i>Transcript</button>
            <button class="flex-1 py-2 text-sm font-medium text-[var(--color-text)]" data-sheet-tab="notes"><i data-lucide="pen-square" class="w-4 h-4 inline mr-1"></i>Notes</button>
          </div>
          <div class="p-3 overflow-y-auto" data-sheet-content></div>
        </div>
      </div>
    `;
    icons();
    initWatch(lesson, body);
  }

  function renderTranscriptList(lesson: Lesson, currentTime: number): string {
    return lesson.transcript.map((c, i) => `
      <button type="button" class="w-full text-left p-2 rounded ${i === activeCueIndex(lesson.transcript, currentTime) ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-medium' : 'hover:bg-[var(--color-panel)]'} transition-colors" data-seek-cue="${c.t}">
        <span class="text-xs text-[var(--color-muted)]">${formatTimestamp(c.t)}</span>
        <span class="block text-sm">${esc(c.text)}</span>
      </button>
    `).join('') || '<p class="text-[var(--color-muted)] text-sm">No transcript</p>';
  }

  function renderNotesList(lesson: Lesson): string {
    return lesson.notes.map(n => `
      <div class="card p-3 space-y-1" data-note-id="${esc(n.id)}">
        <div class="flex items-start justify-between gap-2">
          <span class="text-xs text-[var(--color-muted)]">${formatTimestamp(n.t)}</span>
          <button class="btn-ghost btn-sm text-[var(--color-danger)]" data-note-del><i data-lucide="trash-2" class="w-3 h-3"></i></button>
        </div>
        <textarea class="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm" rows="2" data-note-text>${esc(n.text)}</textarea>
      </div>
    `).join('') || '<p class="text-[var(--color-muted)] text-sm text-center py-4">No notes yet</p>';
  }

  function initWatch(lesson: Lesson, body: HTMLElement): void {
    const playerContainer = body.querySelector('#player-container') as HTMLElement;
    const loadingEl = body.querySelector('[data-loading]') as HTMLElement;
    const errorEl = body.querySelector('[data-error]') as HTMLElement;
    const errorMsg = body.querySelector('[data-error-msg]') as HTMLElement;

    // Player
    const player = createPlayer(lesson.source.kind, playerContainer);
    let currentTime = 0;
    let duration = lesson.duration ?? NaN;
    let isPlaying = false;
    let answered = new Set<string>();
    const answers: Array<{ qid: string; response: Response; correct: boolean; close: boolean; earned: number; at: number }> = [];
    let rewatches = 0;
    const watchedSegments: Array<{ start: number; end: number }> = [];
    let lastTime = 0;
    let showCaptions = true;
    let showTranscript = true;
    let showNotes = false;
    const startedAt = Date.now();
    const attemptId = uid('attempt');
    let focusGuardActive = true;

    // Settings from progress
    const savedSettings = progress.moduleGet<VideoSettings>('video', DEFAULT_SETTINGS);
    const settings = { ...DEFAULT_SETTINGS, ...savedSettings };
    showCaptions = settings.captions;
    player.setRate(settings.rate);
    (body.querySelector('[data-rate]') as HTMLSelectElement).value = String(settings.rate);

    // Focus guard
    function onVisibilityChange() {
      if (settings.focusGuard && document.hidden && isPlaying) {
        player.pause();
        isPlaying = false;
        updatePlayIcon();
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Player events
    player.on({
      onReady: async () => {
        loadingEl.classList.add('hidden');
        duration = player.duration() || (lesson.duration ?? NaN);
        if (!lesson.duration && Number.isFinite(duration)) {
          lesson.duration = duration;
          await saveLesson(lesson);
        }
        updateTimeDisplay();
        updateSeekMax();
        renderTranscript();
        // Apply crop start
        if (lesson.crop?.start) player.seek(lesson.crop.start);
      },
      onTime: (t: number) => {
        currentTime = t;
        updateTimeDisplay();
        updateSeek();
        renderTranscript();
        checkQuestions(t);
      },
      onEnded: () => {
        isPlaying = false;
        updatePlayIcon();
        finishAttempt();
      },
      onError: (msg: string) => {
        loadingEl.classList.add('hidden');
        errorEl.classList.remove('hidden');
        errorMsg.textContent = msg;
      },
    });

    // Load source
    function loadLessonSource(): void {
      const src = toPlayerSource(lesson.source);
      if (src) {
        player.load(src);
      } else {
        loadingEl.classList.add('hidden');
        errorEl.classList.remove('hidden');
        errorMsg.textContent = 'Local video not found in storage';
      }
    }
    loadLessonSource();

    // UI updates
    function updatePlayIcon() {
      const icon = body.querySelector('[data-play-icon]') as HTMLElement;
      icon.dataset.lucide = isPlaying ? 'pause' : 'play';
      icons();
    }
    function updateTimeDisplay() {
      (body.querySelector('[data-time-current]') as HTMLElement).textContent = formatTimestamp(currentTime);
      (body.querySelector('[data-time-total]') as HTMLElement).textContent = formatTimestamp(duration);
    }
    function updateSeek() {
      const seek = body.querySelector('[data-seek]') as HTMLInputElement;
      if (Number.isFinite(duration) && duration > 0) {
        seek.value = String((currentTime / duration) * 100);
      }
    }
    function updateSeekMax() {
      const seek = body.querySelector('[data-seek]') as HTMLInputElement;
      seek.max = '100';
    }
    function renderTranscript() {
      const list = body.querySelector('[data-transcript-list]') as HTMLElement;
      if (list) list.innerHTML = renderTranscriptList(lesson, currentTime);
      // Captions
      const captionsEl = body.querySelector('[data-captions]') as HTMLElement;
      if (showCaptions && lesson.transcript.length) {
        const idx = activeCueIndex(lesson.transcript, currentTime);
        if (idx >= 0) captionsEl.textContent = lesson.transcript[idx].text;
        else captionsEl.textContent = '';
      } else {
        captionsEl.textContent = '';
      }
    }

    // Question checking
    function checkQuestions(t: number) {
      // Skip guard
      if (lesson.noSkipping) {
        const seekBack = enforceNoSkip(lesson, t, answered);
        if (seekBack !== null && seekBack > t + 0.5) {
          player.seek(seekBack);
          return;
        }
      }
      // Next question
      const q = nextQuestion(lesson, t, answered);
      if (q && q.at <= t + 0.5 && !answered.has(q.id)) {
        showQuestion(q);
      }
    }

    function showQuestion(q: VideoQuestion) {
      player.pause();
      isPlaying = false;
      updatePlayIcon();
      answered.add(q.id);

      const overlay = html(watchOverlay(q));
      body.appendChild(overlay);
      icons();

      // Bind answer handlers
      const handleAnswer = (response: Response) => {
        const result = gradeResponse(q, response);
        answers.push({ qid: q.id, response, correct: result.correct, close: result.close, earned: result.earned, at: currentTime });
        progress.answered(result.correct);
        if (result.correct) sfx.play('correct'); else if (result.close) sfx.play('tick'); else sfx.play('wrong');

        // Feedback
        const feedback = html(feedbackOverlay(q, { correct: result.correct, close: result.close, earned: result.earned, explanation: q.explanation }));
        overlay.replaceWith(feedback);
          icons();

        feedback.querySelector('[data-continue]')?.addEventListener('click', () => {
          feedback.remove();
          if (!player.destroy) player.play(); // resume
          isPlaying = true;
          updatePlayIcon();
        });
        feedback.querySelector('[data-rewatch]')?.addEventListener('click', () => {
          rewatches++;
          const start = Math.max(0, q.at - 10);
          player.seek(start);
          feedback.remove();
          player.play();
          isPlaying = true;
          updatePlayIcon();
        });
      };

      // MCQ
      overlay.querySelectorAll<HTMLElement>('[data-mcq-choice]').forEach(btn => {
        btn.addEventListener('click', () => handleAnswer({ choice: [parseInt(btn.getAttribute('data-mcq-choice')!, 10)] }));
      });
      // Short
      const shortInput = overlay.querySelector('[data-short-input]') as HTMLInputElement;
      shortInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleAnswer({ text: shortInput.value });
      });
      // TF
      overlay.querySelector('[data-tf-true]')?.addEventListener('click', () => handleAnswer({ truth: true }));
      overlay.querySelector('[data-tf-false]')?.addEventListener('click', () => handleAnswer({ truth: false }));
      // Note
      overlay.querySelector('[data-note-continue]')?.addEventListener('click', () => handleAnswer({ ack: true }));
    }

    // Controls
    body.querySelector('[data-play-pause]')?.addEventListener('click', () => {
      if (isPlaying) { player.pause(); isPlaying = false; }
      else { player.play(); isPlaying = true; }
      updatePlayIcon();
    });
    body.querySelector('[data-seek-back]')?.addEventListener('click', () => player.seek(Math.max(0, currentTime - 5)));
    body.querySelector('[data-seek-fwd]')?.addEventListener('click', () => player.seek(Math.min(duration, currentTime + 5)));
    body.querySelector('[data-seek]')?.addEventListener('input', (e) => {
      const pct = parseFloat((e.target as HTMLInputElement).value);
      if (Number.isFinite(duration)) player.seek((pct / 100) * duration);
    });
    body.querySelector('[data-rate]')?.addEventListener('change', (e) => {
      const r = parseFloat((e.target as HTMLSelectElement).value);
      player.setRate(r);
      settings.rate = r;
      progress.moduleSet('video', settings);
    });
    body.querySelector('[data-captions-toggle]')?.addEventListener('click', () => {
      showCaptions = !showCaptions;
      settings.captions = showCaptions;
      progress.moduleSet('video', settings);
      renderTranscript();
      (body.querySelector('[data-captions-toggle]') as HTMLElement).classList.toggle('btn-primary', showCaptions);
      (body.querySelector('[data-captions-toggle]') as HTMLElement).classList.toggle('btn-secondary', !showCaptions);
    });
    body.querySelector('[data-transcript-toggle]')?.addEventListener('click', () => {
      showTranscript = !showTranscript;
      const panel = body.querySelector('[data-transcript-panel]') as HTMLElement;
      panel.style.display = showTranscript ? '' : 'none';
      const notesPanel = body.querySelector('[data-notes-panel]') as HTMLElement;
      if (!showTranscript) notesPanel.style.width = '100%';
      else notesPanel.style.width = '50%';
    });
    body.querySelector('[data-notes-toggle]')?.addEventListener('click', () => {
      showNotes = !showNotes;
      const sheets = body.querySelector('[data-mobile-sheets]') as HTMLElement;
      if (showNotes) openNotesSheet(body, lesson);
      else sheets.classList.add('hidden');
    });

    // Transcript seek
    body.querySelector('[data-transcript-list]')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('[data-seek-cue]');
      if (btn) player.seek(parseFloat(btn.getAttribute('data-seek-cue')!));
    });

    // Notes
    function openNotesSheet(body: HTMLElement, lesson: Lesson) {
      const sheets = body.querySelector('[data-mobile-sheets]') as HTMLElement;
      const content = body.querySelector('[data-sheet-content]') as HTMLElement;
      sheets.classList.remove('hidden');
      content.innerHTML = renderNotesList(lesson);
      icons();
      bindNotesEvents(content, lesson);
    }
    body.querySelector('[data-add-note-here]')?.addEventListener('click', () => {
      const note: LearnerNote = { id: uid('n'), t: currentTime, text: '' };
      lesson.notes.push(note);
      const list = body.querySelector('[data-notes-list]') as HTMLElement;
      list.innerHTML = renderNotesList(lesson);
      icons();
      bindNotesEvents(list, lesson);
    });
    function bindNotesEvents(container: HTMLElement, lesson: Lesson) {
      container.querySelectorAll<HTMLElement>('[data-note-text]').forEach(ta => {
        ta.addEventListener('input', (e) => {
          const id = (e.target as HTMLElement).closest('[data-note-id]')?.getAttribute('data-note-id');
          const note = lesson.notes.find(n => n.id === id);
          if (note) note.text = (e.target as HTMLTextAreaElement).value;
        });
      });
      container.querySelectorAll<HTMLElement>('[data-note-del]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const id = (e.target as HTMLElement).closest('[data-note-id]')?.getAttribute('data-note-id');
          lesson.notes = lesson.notes.filter(n => n.id !== id);
          container.innerHTML = renderNotesList(lesson);
          icons();
          bindNotesEvents(container, lesson);
        });
      });
    }
    bindNotesEvents(body.querySelector('[data-notes-list]') as HTMLElement, lesson);

    // Mobile sheets tabs
    body.querySelectorAll<HTMLElement>('[data-sheet-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-sheet-tab');
        body.querySelectorAll<HTMLElement>('[data-sheet-tab]').forEach(b => {
          b.classList.toggle('text-[var(--color-text)]', b === btn);
          b.classList.toggle('text-[var(--color-muted)]', b !== btn);
        });
        const content = body.querySelector('[data-sheet-content]') as HTMLElement;
        if (tab === 'transcript') {
          content.innerHTML = `<h4 class="font-medium mb-2">Transcript</h4><div class="space-y-1">${renderTranscriptList(lesson, currentTime)}</div>`;
          icons();
          content.querySelectorAll<HTMLElement>('[data-seek-cue]').forEach(b => b.addEventListener('click', () => player.seek(parseFloat(b.getAttribute('data-seek-cue')!))));
        } else {
          content.innerHTML = renderNotesList(lesson);
          icons();
          bindNotesEvents(content, lesson);
        }
      });
    });

    // Transcript seek buttons
    body.querySelectorAll<HTMLElement>('[data-seek-cue]').forEach(btn => {
      btn.addEventListener('click', () => player.seek(parseFloat(btn.getAttribute('data-seek-cue')!)));
    });

    // Keyboard shortcuts
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === ' ') { e.preventDefault(); body.querySelector<HTMLElement>('[data-play-pause]')?.click(); }
      else if (e.key === 'ArrowLeft') player.seek(Math.max(0, currentTime - 5));
      else if (e.key === 'ArrowRight') player.seek(Math.min(duration, currentTime + 5));
      else if (e.key >= '0' && e.key <= '9') {
        const pct = parseInt(e.key) * 10;
        if (Number.isFinite(duration)) player.seek((pct / 100) * duration);
      }
    }
    document.addEventListener('keydown', onKey);

    // Retry load
    body.querySelector('[data-retry-load]')?.addEventListener('click', () => {
      errorEl.classList.add('hidden');
      loadingEl.classList.remove('hidden');
      loadLessonSource();
    });
    body.querySelector('[data-use-local]')?.addEventListener('click', async () => {
      // Switch to local file picker
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'video/*,audio/*';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (file) {
          const id = await media.save(file, file.name, { maxDim: 999999, quality: 1 });
          lesson.source = { kind: 'local', blobId: id, name: file.name, mime: file.type };
          await saveLesson(lesson);
          errorEl.classList.add('hidden');
          loadingEl.classList.remove('hidden');
          player.destroy();
          // for simplicity, just reload the watch view
          renderWatch(body);
        }
      };
      input.click();
    });

    // Cleanup
    function cleanup() {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('keydown', onKey);
      player.destroy();
    }

    // Store editor state
    editor = {
      mode: 'watch',
      lesson,
      player,
      playerContainer,
      isPlaying,
      currentTime,
      duration,
      answered,
      answers,
      rewatches,
      watchedSegments,
      lastTime,
      settings,
      showCaptions,
      showTranscript,
      activeCueIdx: -1,
      attemptId,
      startedAt,
      focusGuardActive,
      cleanup,
    };

    // Finish attempt
    async function finishAttempt() {
      cleanup();
      const attempt: Attempt = {
        id: attemptId,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        startedAt,
        finishedAt: Date.now(),
        score: 0,
        maxScore: 0,
        percent: 0,
        watchedSec: Math.round(currentTime),
        rewatches,
        xp: 0,
        answers: answers.map(a => ({ ...a })),
        questions: [...lesson.questions],
      };
      const scored = computeScore(attempt.answers, attempt.questions);
      attempt.score = scored.score;
      attempt.maxScore = scored.maxScore;
      attempt.percent = scored.percent;
      // XP: base 10 per correct answer, bonus for percentage
      attempt.xp = attempt.answers.filter(a => a.correct).length * 10 + Math.round(attempt.percent / 10) * 5;
      if (attempt.xp > 0) {
        progress.award(attempt.xp, 'video');
        confetti(30);
      }
      progress.minutes(attempt.watchedSec / 60);
      await saveAttempt(attempt);
      showResults();
    }
  }

  function showResults(): void {
    currentMode = 'results';
    render();
  }

  // ---- RESULTS MODE ----
  function renderResults(body: HTMLElement): void {
    const lesson = editor?.lesson;
    // Show the latest attempt for this lesson
    (async () => {
      const attempts = await listAttempts(lesson?.id);
      const latest = attempts[0];
      if (!latest) { currentMode = 'library'; render(); return; }
      body.innerHTML = resultsScreen(latest, lesson!);
      icons();
      body.querySelector('[data-retry]')?.addEventListener('click', () => startWatch(lesson!.id));
      body.querySelector('[data-library]')?.addEventListener('click', () => { currentMode = 'library'; render(); });
    })();
  }

  // ---- Import handler ----
  async function handleImport(): Promise<void> {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = await file.text();
      try {
        const lesson = importLesson(text);
        await saveLesson(lesson);
        toastSuccess('Lesson imported');
        render();
      } catch { toastError('Invalid lesson file'); }
    };
    input.click();
  }

  // ---- Helpers ----
  function downloadJSON(json: string, filename: string): void {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Initial render
  render();

  // Cleanup on unmount
  // (root isn't attached yet when this runs, so only clean up after it has been seen connected.
  // observe() throws if no option is enabled, and root's own removal is only visible from above.)
  let wasConnected = false;
  const observer = new MutationObserver(() => {
    if (root.isConnected) { wasConnected = true; return; }
    if (!wasConnected) return;
    observer.disconnect();
    editor?.cleanup?.();
    resetYtApiState();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return root;
}