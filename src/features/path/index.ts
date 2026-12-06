/**
 * Paths feature — guided skill paths with lessons, exercises, and personalized practice.
 * Inspired by Duolingo, Khan Academy, Brilliant, Mathspace, MyiMaths.
 */
import { db } from '../../core/db.js';
import { ai, AIUnavailableError } from '../../core/ai.js';
import { progress } from '../../core/progress.js';
import { esc, uid, todayKey, DAY_MS, gradeTyped } from '../../core/util.js';
import { pageHeader, emptyState, progressBar, openDialog, toastSuccess, toastError, toastInfo, icons, SetPicker, sfx, speak } from '../../ui/kit.js';
import type { Course, Lesson, Exercise, ExerciseKind, Response, Verdict } from './types.js';
import { gradeExercise, buildMistakeReplay } from './grading.js';
import { renderExercise, renderLessonSummary } from './views.js';
import { buildPathFromSet, getRecommendations } from './builder.js';
import { createRng, GENERATORS, STEPS_GENERATORS, genPredictLinear, genPredictDots, genPredictDice, genPredictPie, genLinearEquation } from './generators.js';

// ---------- Bundled courses ----------
import algebraCourse from '../../data/path-algebra.js';
import fractionsCourse from '../../data/path-fractions.js';
import probabilityCourse from '../../data/path-probability.js';
import spanishCourse from '../../data/path-spanish.js';

const BUNDLED_COURSES: Course[] = [algebraCourse, fractionsCourse, probabilityCourse, spanishCourse];

// ---------- Types ----------
interface PathProgress {
  courseId: string;
  completedLessons: string[]; // lesson IDs
  bestScores: Record<string, { correct: number; total: number; xp: number; timestamp: number }>;
  lastPracticed: number;
  currentLesson?: string; // lesson ID in progress
  streak: number;
  xp: number;
}

interface LessonState {
  course: Course;
  unit: Course['units'][0];
  lesson: Lesson;
  exerciseIndex: number;
  responses: Response[];
  verdicts: Verdict[];
  mistakes: Exercise[];
  startTime: number;
  inMistakeReplay: boolean;
  replayExercises: Exercise[];
  replayIndex: number;
}

type ViewMode = 'map' | 'lesson' | 'practice' | 'builder' | 'ai-generate';

// ---------- Persistence ----------
const PROGRESS_KEY = 'studyhub_path_progress_v1';

async function loadProgress(): Promise<Map<string, PathProgress>> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) return new Map(JSON.parse(raw));
  } catch {}
  return new Map();
}

async function saveProgress(map: Map<string, PathProgress>): Promise<void> {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify([...map.entries()]));
  } catch {}
}

async function getCourseProgress(courseId: string): Promise<PathProgress> {
  const map = await loadProgress();
  return map.get(courseId) ?? {
    courseId,
    completedLessons: [] as string[],
    bestScores: {} as Record<string, { correct: number; total: number; xp: number; timestamp: number }>,
    lastPracticed: 0,
    streak: 0,
    xp: 0,
  };
}

async function setCourseProgress(prog: PathProgress): Promise<void> {
  const map = await loadProgress();
  map.set(prog.courseId, prog);
  await saveProgress(map);
}

// ---------- Exercise kind display ----------
const KIND_LABELS: Record<ExerciseKind, string> = {
  mcq: 'Multiple Choice',
  numeric: 'Numeric Input',
  typed: 'Type Answer',
  arrange: 'Arrange',
  match: 'Match Pairs',
  blank: 'Fill Blank',
  predict: 'Predict & Reveal',
  steps: 'Worked Steps',
};

// ---------- Main feature ----------
export function pathFeature(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'h-full flex flex-col';
  root.id = 'path-feature';

  // State
  let currentView: ViewMode = 'map';
  let lessonState: LessonState | null = null;
  let practiceGenerator: { skill: string; difficulty: 1 | 2 | 3; streak: number } | null = null;
  let abortController = new AbortController();

  // Initial render
  render();

  return root;

  // ---------- Render ----------
  function render(): void {
    root.innerHTML = `
      <div class="flex-1 overflow-y-auto">
        <div id="path-header"></div>
        <div id="path-content" class="p-4 sm:p-6 space-y-6"></div>
      </div>
      <div id="path-footer" class="border-t border-[var(--color-border)] p-4 hidden"></div>
    `;

    const headerEl = root.querySelector('#path-header') as HTMLElement;
    const contentEl = root.querySelector('#path-content') as HTMLElement;
    const footerEl = root.querySelector('#path-footer') as HTMLElement;

    // Header
    headerEl.innerHTML = pageHeader(
      'Paths',
      'Guided skill paths with bite-size lessons, instant feedback, and personalized review',
      `<select id="view-switch" class="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]">
        <option value="map" ${currentView === 'map' ? 'selected' : ''}>🗺️ Path Map</option>
        <option value="practice" ${currentView === 'practice' ? 'selected' : ''}>🎯 Practice Generator</option>
        <option value="builder" ${currentView === 'builder' ? 'selected' : ''}>🔨 Path from Set</option>
        <option value="ai-generate" ${currentView === 'ai-generate' ? 'selected' : ''}>✨ AI Generate Path</option>
      </select>`
    );

    // View switcher
    const switchEl = headerEl.querySelector('#view-switch') as HTMLSelectElement;
    switchEl?.addEventListener('change', (e) => {
      currentView = (e.target as HTMLSelectElement).value as ViewMode;
      lessonState = null;
      practiceGenerator = null;
      render();
    });

    // Render current view
    switch (currentView) {
      case 'map': renderMapView(contentEl); break;
      case 'lesson': renderLessonView(contentEl, footerEl); break;
      case 'practice': renderPracticeView(contentEl); break;
      case 'builder': renderBuilderView(contentEl); break;
      case 'ai-generate': renderAIGenerateView(contentEl); break;
    }

    icons();
  }

  // ========================================================================
  // MAP VIEW — vertical winding skill tree
  // ========================================================================
  async function renderMapView(contentEl: HTMLElement): Promise<void> {
    // Load all courses (bundled + custom)
    const customCourses = await loadCustomCourses();
    const allCourses = [...BUNDLED_COURSES, ...customCourses];

    // Load progress for all
    const progressMap = await loadProgress();

    // Recommended next card
    const recommendations = await getRecommendations();
    const topRec = recommendations[0];

    let html = '';

    if (topRec) {
      const recCourse = allCourses.find(c => c.id === topRec.courseId || `set:${c.id}` === topRec.courseId);
      if (recCourse) {
        const prog = progressMap.get(recCourse.id) ?? { completedLessons: [], streak: 0, xp: 0 };
        const totalLessons = recCourse.units.flatMap(u => u.lessons).length;
        const done = prog.completedLessons.length;
        html += `
          <div class="card p-4 border-l-4 border-[var(--color-accent)] bg-[var(--color-accent-soft)]/30 animate-slide-up">
            <div class="flex items-start gap-3">
              <div class="w-10 h-10 rounded-xl bg-[var(--color-accent)] flex items-center justify-center shrink-0"><i data-lucide="star" class="w-5 h-5 text-white"></i></div>
              <div class="flex-1 min-w-0">
                <div class="font-semibold text-[var(--color-text)]">Recommended: ${esc(recCourse.title)}</div>
                <div class="text-sm text-[var(--color-muted)]">${esc(topRec.reason)}</div>
                <div class="flex items-center gap-2 mt-2">
                  ${progressBar(Math.round((done / totalLessons) * 100), `${done}/${totalLessons} lessons`)}
                </div>
              </div>
              <button class="btn-primary btn-sm start-rec" data-course="${esc(recCourse.id)}">Continue</button>
            </div>
          </div>
        `;
      }
    }

    // Course cards
    html += '<div class="space-y-4">';
    for (const course of allCourses) {
      const prog: Pick<PathProgress, 'completedLessons' | 'streak' | 'xp' | 'lastPracticed'> = progressMap.get(course.id) ?? { completedLessons: [], streak: 0, xp: 0, lastPracticed: 0 };
      const allLessons = course.units.flatMap(u => u.lessons);
      const totalLessons = allLessons.length;
      const doneLessons = prog.completedLessons.length;
      const pct = totalLessons ? Math.round((doneLessons / totalLessons) * 100) : 0;

      // Determine next available lesson
      let nextLesson: Lesson | null = null;
      let nextUnit: Course['units'][0] | null = null;
      for (const unit of course.units) {
        for (const lesson of unit.lessons) {
          if (!prog.completedLessons.includes(lesson.id)) {
            nextLesson = lesson;
            nextUnit = unit;
            break;
          }
        }
        if (nextLesson) break;
      }

      // Check if needs review (decay: >7 days since last practice)
      const daysSince = prog.lastPracticed ? (Date.now() - prog.lastPracticed) / DAY_MS : 999;
      const needsReview = prog.lastPracticed > 0 && daysSince > 7 && doneLessons > 0;

      const status = doneLessons === totalLessons ? 'done' : needsReview ? 'needs-review' : 'in-progress';
      const statusBadge = status === 'done' ? '<span class="badge badge-success">Complete</span>' :
                          status === 'needs-review' ? '<span class="badge badge-warning">Needs Review</span>' :
                          '<span class="badge badge-accent">In Progress</span>';

      html += `
        <div class="course-card card p-4 hover:border-[var(--color-accent)] transition-colors" data-course="${esc(course.id)}">
          <div class="flex items-start gap-4">
            <div class="w-14 h-14 rounded-2xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0"><i data-lucide="${course.icon}" class="w-7 h-7 text-[var(--color-accent)]"></i></div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-semibold text-[var(--color-text)] truncate">${esc(course.title)}</h3>
                ${statusBadge}
              </div>
              <p class="text-sm text-[var(--color-muted)] mt-0.5">${esc(course.subtitle)}</p>
              <div class="flex items-center gap-3 mt-3 text-sm">
                <span class="text-[var(--color-muted)]">${doneLessons}/${totalLessons} lessons</span>
                <span class="text-[var(--color-muted)]">${prog.xp} XP</span>
                ${prog.streak > 0 ? `<span class="badge badge-accent">${prog.streak} day streak</span>` : ''}
              </div>
              ${progressBar(pct, `${pct}% complete`)}
              ${nextLesson ? `
                <button class="btn-primary btn-sm w-full mt-3 start-lesson" data-course="${esc(course.id)}" data-unit="${esc(nextUnit!.id)}" data-lesson="${esc(nextLesson.id)}">
                  ${doneLessons === 0 ? 'Start Course' : `Continue: ${esc(nextLesson.title)}`}
                </button>
              ` : '<span class="text-sm text-[var(--color-muted)] block mt-3 text-center">All lessons completed!</span>'}
            </div>
          </div>
        </div>
      `;
    }
    html += '</div>';

    contentEl.innerHTML = html;
    icons();

    // Event listeners
    contentEl.querySelectorAll<HTMLElement>('.start-rec, .start-lesson').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const target = e.currentTarget as HTMLElement;
        const courseId = target.dataset.course!;
        const unitId = target.dataset.unit;
        const lessonId = target.dataset.lesson;
        startLesson(courseId, unitId, lessonId);
      });
    });

    contentEl.querySelectorAll<HTMLElement>('.course-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        const courseId = (e.currentTarget as HTMLElement).dataset.course!;
        showCourseDetail(courseId);
      });
    });
  }

  // ---------- Course detail modal ----------
  async function showCourseDetail(courseId: string): Promise<void> {
    const customCourses = await loadCustomCourses();
    const allCourses = [...BUNDLED_COURSES, ...customCourses];
    const course = allCourses.find(c => c.id === courseId);
    if (!course) return;

    const prog = await getCourseProgress(courseId);

    const dlg = openDialog(course.title, { wide: true });
    dlg.body.innerHTML = `
      <div class="space-y-4 max-h-[70vh] overflow-y-auto">
        <p class="text-[var(--color-muted)]">${esc(course.subtitle)}</p>
        ${course.units.map(unit => `
          <div class="border-t border-[var(--color-border)] pt-4">
            <h4 class="font-medium text-[var(--color-text)] mb-2 flex items-center gap-2"><i data-lucide="folder" class="w-4 h-4 text-[var(--color-muted)]"></i>${esc(unit.title)}</h4>
            <div class="space-y-2">
              ${unit.lessons.map(lesson => {
                const done = prog.completedLessons.includes(lesson.id);
                const score = prog.bestScores[lesson.id];
                return `
                  <div class="flex items-center justify-between p-3 rounded-lg bg-[var(--color-panel)] ${done ? 'opacity-60' : ''}">
                    <div class="flex items-center gap-3">
                      <div class="w-8 h-8 rounded-lg ${done ? 'bg-emerald-500' : 'bg-[var(--color-border)]'} flex items-center justify-center shrink-0">
                        ${done ? '<i data-lucide="check" class="w-4 h-4 text-white"></i>' : `<i data-lucide="${lesson.icon || 'book-open'}" class="w-4 h-4 text-[var(--color-muted)]"></i>`}
                      </div>
                      <div>
                        <div class="font-medium text-[var(--color-text)]">${esc(lesson.title)}</div>
                        <div class="text-xs text-[var(--color-muted)]">${lesson.exercises.length} exercises</div>
                      </div>
                    </div>
                    <div class="flex items-center gap-2">
                      ${score ? `<span class="badge badge-accent">${score.correct}/${score.total}</span>` : ''}
                      ${!done ? `<button class="btn-primary btn-sm start-lesson" data-course="${esc(course.id)}" data-unit="${esc(unit.id)}" data-lesson="${esc(lesson.id)}">Start</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `;
    icons();

    dlg.body.querySelectorAll<HTMLElement>('.start-lesson').forEach(btn => {
      btn.addEventListener('click', () => {
        dlg.close();
        const el = btn as HTMLElement;
        const courseId = el.dataset.course!;
        const unitId = el.dataset.unit!;
        const lessonId = el.dataset.lesson!;
        startLesson(courseId, unitId, lessonId);
      });
    });
  }

  // ---------- Start lesson ----------
  async function startLesson(courseId: string, unitId?: string, lessonId?: string): Promise<void> {
    const customCourses = await loadCustomCourses();
    const allCourses = [...BUNDLED_COURSES, ...customCourses];
    const course = allCourses.find(c => c.id === courseId);
    if (!course) return;

    let unit = course.units.find(u => u.id === unitId);
    let lesson: Lesson | undefined;

    if (unit && lessonId) {
      lesson = unit.lessons.find(l => l.id === lessonId);
    }
    if (!lesson) {
      // Find first incomplete
      const prog = await getCourseProgress(courseId);
      for (const u of course.units) {
        for (const l of u.lessons) {
          if (!prog.completedLessons.includes(l.id)) {
            unit = u;
            lesson = l;
            break;
          }
        }
        if (lesson) break;
      }
    }
    if (!unit || !lesson) return;

    lessonState = {
      course,
      unit,
      lesson,
      exerciseIndex: 0,
      responses: [],
      verdicts: [],
      mistakes: [],
      startTime: Date.now(),
      inMistakeReplay: false,
      replayExercises: [],
      replayIndex: 0,
    };

    currentView = 'lesson';
    render();
  }

  // ========================================================================
  // LESSON VIEW — exercise player with progress bar, check/continue
  // ========================================================================
  function renderLessonView(contentEl: HTMLElement, footerEl: HTMLElement): void {
    if (!lessonState) {
      currentView = 'map';
      render();
      return;
    }

    const { lesson, exerciseIndex, responses, verdicts, inMistakeReplay, replayExercises, replayIndex } = lessonState;
    const exercises = inMistakeReplay ? replayExercises : lesson.exercises;
    const currentIdx = inMistakeReplay ? replayIndex : exerciseIndex;
    const ex = exercises[currentIdx];
    const isLast = currentIdx === exercises.length - 1;
    const response = responses[currentIdx];
    const verdict = verdicts[currentIdx];
    const answered = !!response;
    const progressPct = Math.round(((currentIdx + (answered ? 1 : 0)) / exercises.length) * 100);

    // Header with progress
    contentEl.innerHTML = `
      <div class="lesson-header card p-4 mb-4">
        <div class="flex items-center justify-between mb-3">
          <div>
            <div class="text-sm text-[var(--color-muted)]">${esc(lessonState.unit.title)} / ${esc(lesson.title)}</div>
            <div class="font-semibold text-[var(--color-text)]">${esc(lesson.blurb)}</div>
          </div>
          <div class="text-right text-sm text-[var(--color-muted)]">
            Exercise ${currentIdx + 1} of ${exercises.length}
            ${inMistakeReplay ? ' <span class="badge badge-warning">Replay</span>' : ''}
          </div>
        </div>
        ${progressBar(progressPct, '')}
      </div>
      <div id="exercise-container" class="animate-fade-in">${renderExercise(ex, response, verdict)}</div>
      ${answered ? `
        <div class="lesson-actions card p-4 mt-4 flex gap-2 justify-end">
          ${!isLast ? `<button class="btn-primary next-exercise"><i data-lucide="arrow-right" class="w-4 h-4 mr-1"></i>Continue</button>` : `
            <button class="btn-primary finish-lesson"><i data-lucide="check-circle" class="w-4 h-4 mr-1"></i>Finish Lesson</button>
          `}
        </div>
      ` : ''}
    `;

    // Footer with hints/skip
    footerEl.classList.remove('hidden');
    footerEl.innerHTML = `
      <div class="flex items-center justify-between">
        <div class="flex gap-2">
          <button class="btn-ghost btn-sm hint-btn" ${answered ? 'disabled' : ''}><i data-lucide="lightbulb" class="w-4 h-4 mr-1"></i>Hint</button>
          <button class="btn-ghost btn-sm skip-btn" ${answered ? 'disabled' : ''}><i data-lucide="skip-forward" class="w-4 h-4 mr-1"></i>Skip</button>
        </div>
        <div class="text-xs text-[var(--color-muted)]">
          ${KIND_LABELS[ex.kind]} · ${ex.skill ? `Skill: ${ex.skill}` : ''}
        </div>
      </div>
    `;

    icons();
    attachExerciseListeners(ex, answered);
  }

  function attachExerciseListeners(ex: Exercise, answered: boolean): void {
    const container = root.querySelector<HTMLElement>('#exercise-container')!;

    // Hint button
    container.querySelector('.hint-btn')?.addEventListener('click', () => {
      if (ex.hint) {
        toastInfo(ex.hint);
      } else {
        toastInfo('No hint available for this exercise.');
      }
    });

    // Skip button
    container.querySelector('.skip-btn')?.addEventListener('click', () => {
      handleResponse(ex, { kind: 'skip' });
    });

    // Next/Finish buttons
    container.querySelector('.next-exercise')?.addEventListener('click', () => nextExercise());
    container.querySelector('.finish-lesson')?.addEventListener('click', () => finishLesson());

    // Exercise-specific interactions
    if (answered) return; // Already graded, just show feedback

    switch (ex.kind) {
      case 'mcq': attachMcqListeners(ex, container); break;
      case 'numeric': attachNumericListeners(ex, container); break;
      case 'typed': attachTypedListeners(ex, container); break;
      case 'arrange': attachArrangeListeners(ex, container); break;
      case 'match': attachMatchListeners(ex, container); break;
      case 'blank': attachBlankListeners(ex, container); break;
      case 'predict': attachPredictListeners(ex, container); break;
      case 'steps': attachStepsListeners(ex, container); break;
    }

    // Speak buttons
    container.querySelectorAll<HTMLElement>('.speak-btn').forEach(btn => {
      const el = btn as HTMLElement;
      el.addEventListener('click', () => {
        const spec = JSON.parse(el.dataset.speak!) as { text: string; lang: string };
        speak(spec.text, spec.lang);
      });
    });
  }

  // ---------- MCQ ----------
  function attachMcqListeners(ex: Exercise, container: HTMLElement): void {
    const e = ex as Exercise & { kind: 'mcq' };
    container.querySelectorAll<HTMLElement>('.choice-btn').forEach(btn => {
      const el = btn as HTMLElement;
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.idx!);
        handleResponse(ex, { kind: 'mcq', index: idx });
      });
    });
    // Keyboard: 1-4
    const keyHandler = (ev: KeyboardEvent) => {
      if (ev.key >= '1' && ev.key <= '4') {
        const idx = parseInt(ev.key) - 1;
        if (idx < e.choices.length) handleResponse(ex, { kind: 'mcq', index: idx });
      }
    };
    document.addEventListener('keydown', keyHandler);
    container.dataset.keyHandler = 'true';
  }

  // ---------- Numeric ----------
  function attachNumericListeners(ex: Exercise, container: HTMLElement): void {
    const input = container.querySelector('.numeric-input') as HTMLInputElement;
    const submit = () => {
      handleResponse(ex, { kind: 'numeric', text: input.value });
    };
    input?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') submit();
    });
    input?.addEventListener('blur', submit);
    input?.focus();
  }

  // ---------- Typed ----------
  function attachTypedListeners(ex: Exercise, container: HTMLElement): void {
    const input = container.querySelector('.typed-input') as HTMLInputElement;
    const submit = () => {
      handleResponse(ex, { kind: 'typed', text: input.value });
    };
    input?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') submit();
    });
    input?.addEventListener('blur', submit);
    input?.focus();
  }

  // ---------- Arrange ----------
  function attachArrangeListeners(ex: Exercise, container: HTMLElement): void {
    const slots = Array.from(container.querySelectorAll<HTMLElement>('.arrange-slot')) as HTMLElement[];
    const tokens = Array.from(container.querySelectorAll<HTMLButtonElement>('.arrange-token'));
    let currentSlot = 0;

    tokens.forEach(tok => {
      tok.addEventListener('click', () => {
        if (currentSlot >= slots.length) return;
        const token = tok.dataset.token!;
        slots[currentSlot].innerHTML = `<span>${esc(token)}</span>`;
        slots[currentSlot].dataset.filled = 'true';
        currentSlot++;
        tok.disabled = true;
        tok.classList.add('opacity-50');
      });
    });

    slots.forEach((slot, i) => {
      slot.addEventListener('click', () => {
        if (!slot.dataset.filled) return;
        // Remove this token and shift later ones left
        for (let j = i; j < slots.length - 1; j++) {
          slots[j].innerHTML = slots[j + 1].innerHTML;
          slots[j].dataset.filled = slots[j + 1].dataset.filled;
        }
        slots[slots.length - 1].innerHTML = '<span class="slot-placeholder">?</span>';
        delete slots[slots.length - 1].dataset.filled;
        currentSlot = Math.max(0, currentSlot - 1);
        // Re-enable tokens
        tokens.forEach(tok => {
          tok.disabled = false;
          tok.classList.remove('opacity-50');
        });
      });
    });

    // Auto-submit when all filled
    const observer = new MutationObserver(() => {
      if (currentSlot === slots.length) {
        const tokens = Array.from(slots).map(s => s.textContent?.trim() || '');
        handleResponse(ex, { kind: 'arrange', tokens });
      }
    });
    slots.forEach(s => observer.observe(s, { childList: true, subtree: true }));
    container.dataset.observer = 'true';
  }

  // ---------- Match ----------
  function attachMatchListeners(ex: Exercise, container: HTMLElement): void {
    const e = ex as Exercise & { kind: 'match' };
    let selectedLeft: HTMLElement | null = null;
    let mistakes = 0;
    let matched = 0;
    const matchedPairs = new Set<number>();

    container.querySelectorAll<HTMLElement>('.match-left').forEach(btn => {
      const el = btn as HTMLElement;
      el.addEventListener('click', () => {
        if (matchedPairs.has(parseInt(el.dataset.idx!))) return;
        container.querySelectorAll<HTMLElement>('.match-left').forEach(b => b.classList.remove('selected'));
        el.classList.add('selected');
        selectedLeft = el;
      });
    });

    container.querySelectorAll<HTMLElement>('.match-right').forEach(btn => {
      const el = btn as HTMLElement;
      el.addEventListener('click', () => {
        if (!selectedLeft || matchedPairs.has(parseInt(selectedLeft.dataset.idx!))) return;
        const leftIdx = parseInt(selectedLeft.dataset.idx!);
        const rightIdx = parseInt(el.dataset.idx!);
        const correct = e.pairs[leftIdx].right === e.pairs[rightIdx].right;

        if (correct) {
          matchedPairs.add(leftIdx);
          selectedLeft.classList.add('matched', 'correct');
          btn.classList.add('matched', 'correct');
          matched++;
          sfx.play('correct');
        } else {
          mistakes++;
          selectedLeft.classList.add('wrong');
          btn.classList.add('wrong');
          sfx.play('wrong');
          const wrongLeft = selectedLeft;
          setTimeout(() => {
            wrongLeft.classList.remove('wrong', 'selected');
            btn.classList.remove('wrong');
            selectedLeft = null;
          }, 800);
        }

        if (matched === e.pairs.length) {
          handleResponse(ex, { kind: 'match', mistakes, matched });
        }
      });
    });
  }

  // ---------- Blank ----------
  function attachBlankListeners(ex: Exercise, container: HTMLElement): void {
    const e = ex as Exercise & { kind: 'blank' };

    if (e.options) {
      // Word bank mode
      container.querySelectorAll<HTMLElement>('.blank-option').forEach(btn => {
        const el = btn as HTMLElement;
        el.addEventListener('click', () => {
          const slot = container.querySelector<HTMLElement>('.blank-slot');
          if (slot) {
            slot.innerHTML = `<span class="blank-filled">${esc(el.dataset.option!)}</span>`;
            slot.dataset.filled = 'true';
            handleResponse(ex, { kind: 'blank', text: el.dataset.option! });
          }
        });
      });
    } else {
      // Typed input
      const input = container.querySelector('.blank-input') as HTMLInputElement;
      const submit = () => handleResponse(ex, { kind: 'blank', text: input.value });
      input?.addEventListener('keydown', ev => { if (ev.key === 'Enter') submit(); });
      input?.addEventListener('blur', submit);
      input?.focus();
    }
  }

  // ---------- Predict ----------
  function attachPredictListeners(ex: Exercise, container: HTMLElement): void {
    const e = ex as Exercise & { kind: 'predict' };
    const slider = container.querySelector('.predict-slider') as HTMLInputElement;
    const valueDisplay = container.querySelector('#predict-value')!;

    slider?.addEventListener('input', () => {
      valueDisplay.textContent = `${slider.value}${e.slider.unit ? ' ' + e.slider.unit : ''}`;
    });

    const submit = () => handleResponse(ex, { kind: 'predict', value: parseFloat(slider.value) });
    slider?.addEventListener('change', submit);
    slider?.addEventListener('keydown', ev => { if (ev.key === 'Enter') submit(); });
  }

  // ---------- Steps ----------
  function attachStepsListeners(ex: Exercise, container: HTMLElement): void {
    const e = ex as Exercise & { kind: 'steps' };
    const inputs = container.querySelectorAll<HTMLElement>('.step-input');
    let hintsUsed = 0;

    container.querySelector('.step-submit')?.addEventListener('click', () => {
      const values = Array.from(inputs).map(i => (i as HTMLInputElement).value);
      const wrongLines = e.steps.filter((s, i) => gradeTyped(s.line, values[i] ?? '') === 'wrong').length;
      handleResponse(ex, { kind: 'steps', wrongLines, revealed: false, hintsUsed, done: true });
    });

    container.querySelector('.step-hint-btn')?.addEventListener('click', () => {
      if (hintsUsed < e.steps.length) {
        hintsUsed++;
        // Re-render to show hint
        const lessonStateRef = lessonState!;
        lessonStateRef.verdicts[lessonStateRef.exerciseIndex] = { ok: false, message: `Hint ${hintsUsed} shown` };
        renderLessonView(container.parentElement! as HTMLElement, root.querySelector('#path-footer')! as HTMLElement);
      }
    });

    container.querySelector('.step-reveal')?.addEventListener('click', () => {
      // Re-render with revealed=true
      const lessonStateRef = lessonState!;
      lessonStateRef.verdicts[lessonStateRef.exerciseIndex] = { ok: false, message: 'Solution revealed' };
      renderLessonView(container.parentElement! as HTMLElement, root.querySelector('#path-footer')! as HTMLElement);
    });
  }

  // ---------- Handle response ----------
  function handleResponse(ex: Exercise, response: Response): void {
    if (!lessonState) return;

    const verdict = gradeExercise(ex, response);
    const idx = lessonState.inMistakeReplay ? lessonState.replayIndex : lessonState.exerciseIndex;

    lessonState.responses[idx] = response;
    lessonState.verdicts[idx] = verdict;

    if (!verdict.ok && !verdict.close) {
      lessonState.mistakes.push(ex);
      sfx.play('wrong');
    } else if (verdict.close) {
      sfx.play('tick');
    } else {
      sfx.play('correct');
      progress.award(2, 'path');
    }
    progress.answered(verdict.ok || !!verdict.close);

    // Re-render with feedback
    renderLessonView(root.querySelector('#path-content')! as HTMLElement, root.querySelector('#path-footer')! as HTMLElement);
  }

  // ---------- Next exercise ----------
  function nextExercise(): void {
    if (!lessonState) return;

    if (lessonState.inMistakeReplay) {
      lessonState.replayIndex++;
      if (lessonState.replayIndex >= lessonState.replayExercises.length) {
        // Replay done, back to map
        finishLesson(true);
        return;
      }
    } else {
      lessonState.exerciseIndex++;
    }
    render();
  }

  // ---------- Finish lesson ----------
  async function finishLesson(fromReplay = false): Promise<void> {
    if (!lessonState) return;

    const { lesson, verdicts, mistakes, startTime, course } = lessonState;
    const exercises = fromReplay ? lessonState.replayExercises : lesson.exercises;
    const correct = verdicts.filter(v => v?.ok).length;
    const total = exercises.length;

    // Calculate XP
    let xpEarned = correct * 5;
    if (correct === total) xpEarned += 10; // Perfect bonus
    if (mistakes.length === 0) xpEarned += 5; // No mistakes bonus

    progress.award(xpEarned, 'path');
    progress.minutes((Date.now() - startTime) / 60000);

    // Update progress
    const prog = await getCourseProgress(course.id);
    if (!prog.completedLessons.includes(lesson.id)) {
      prog.completedLessons.push(lesson.id);
    }
    prog.bestScores[lesson.id] = {
      correct,
      total,
      xp: xpEarned,
      timestamp: Date.now(),
    };
    prog.lastPracticed = Date.now();
    prog.xp += xpEarned;

    // Streak
    const today = todayKey();
    const lastDate = prog.lastPracticed ? todayKey(new Date(prog.lastPracticed)) : '';
    if (lastDate !== today) {
      const yesterday = todayKey(new Date(Date.now() - DAY_MS));
      prog.streak = lastDate === yesterday ? prog.streak + 1 : 1;
    }

    await setCourseProgress(prog);

    // Show summary
    showLessonSummary({
      xpEarned,
      streak: prog.streak,
      correct,
      total,
      mistakes,
      timeMs: Date.now() - startTime,
    });
  }

  function showLessonSummary(data: {
    xpEarned: number;
    streak: number;
    correct: number;
    total: number;
    mistakes: Exercise[];
    timeMs: number;
  }): void {
    const contentEl = root.querySelector('#path-content')!;
    const footerEl = root.querySelector('#path-footer')!;
    footerEl.classList.add('hidden');

    contentEl.innerHTML = renderLessonSummary(data);
    icons();

    // If there are mistakes, offer replay
    if (data.mistakes.length > 0) {
      const continueBtn = contentEl.querySelector('.summary-continue')!;
      continueBtn.textContent = 'Start Mistakes Replay';
      continueBtn.addEventListener('click', () => startMistakeReplay());
    } else {
      contentEl.querySelector('.summary-continue')!.addEventListener('click', () => {
        currentView = 'map';
        lessonState = null;
        render();
      });
    }
  }

  function startMistakeReplay(): void {
    if (!lessonState) return;

    // Build replay with extra practice
    const allExercises = lessonState.lesson.exercises;
    const replay = buildMistakeReplay(lessonState.mistakes, allExercises, 1);

    lessonState.inMistakeReplay = true;
    lessonState.replayExercises = replay.exercises;
    lessonState.replayIndex = 0;
    lessonState.mistakes = []; // Reset for replay round

    render();
  }

  // ========================================================================
  // PRACTICE GENERATOR — endless procedural problems
  // ========================================================================
  function renderPracticeView(contentEl: HTMLElement): void {
    if (!practiceGenerator) {
      // Skill picker
      contentEl.innerHTML = `
        <div class="card p-6 space-y-6">
          <h2 class="text-xl font-bold text-[var(--color-text)]">Practice Generator</h2>
          <p class="text-[var(--color-muted)]">Pick a skill and difficulty for endless problems with worked solutions.</p>
          <div class="grid gap-4 sm:grid-cols-2">
            <select id="practice-skill" class="px-4 py-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]">
              <option value="linear-equations">Linear Equations</option>
              <option value="fractions">Fraction Arithmetic</option>
              <option value="percentages">Percentages</option>
              <option value="ratios">Ratios</option>
              <option value="area-perimeter">Area & Perimeter</option>
              <option value="order-of-ops">Order of Operations</option>
              <option value="steps-linear">Worked Steps: Linear</option>
              <option value="steps-fraction">Worked Steps: Fractions</option>
              <option value="predict-line">Predict: Line (Brilliant-style)</option>
              <option value="predict-dots">Predict: Dots</option>
              <option value="predict-dice">Predict: Dice</option>
              <option value="predict-pie">Predict: Pie</option>
            </select>
            <select id="practice-difficulty" class="px-4 py-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]">
              <option value="1">Easy</option>
              <option value="2" selected>Medium</option>
              <option value="3">Hard</option>
            </select>
          </div>
          <button class="btn-primary w-full start-practice" data-lucide="play">Start Practice</button>
        </div>
      `;
      icons();

      contentEl.querySelector('.start-practice')?.addEventListener('click', () => {
        const skill = (contentEl.querySelector('#practice-skill') as HTMLSelectElement).value;
        const difficulty = parseInt((contentEl.querySelector('#practice-difficulty') as HTMLSelectElement).value) as 1 | 2 | 3;
        practiceGenerator = { skill, difficulty, streak: 0 };
        renderPracticeView(contentEl);
      });
      return;
    }

    // Generate exercise
    const rng = createRng(Date.now() + practiceGenerator.streak * 1000);
    let ex: Exercise;

    const gen = GENERATORS[practiceGenerator.skill];
    const stepsGen = STEPS_GENERATORS[practiceGenerator.skill];

    if (practiceGenerator.skill === 'predict-line') ex = genPredictLinear({ difficulty: practiceGenerator.difficulty, skill: practiceGenerator.skill, rng, visual: { kind: 'line', vary: 'slope' } });
    else if (practiceGenerator.skill === 'predict-dots') ex = genPredictDots({ difficulty: practiceGenerator.difficulty, skill: practiceGenerator.skill, rng, visual: { kind: 'dots', total: 20 } });
    else if (practiceGenerator.skill === 'predict-dice') ex = genPredictDice({ difficulty: practiceGenerator.difficulty, skill: practiceGenerator.skill, rng, visual: { kind: 'dice' } });
    else if (practiceGenerator.skill === 'predict-pie') ex = genPredictPie({ difficulty: practiceGenerator.difficulty, skill: practiceGenerator.skill, rng, visual: { kind: 'pie', total: 8 } });
    else if (stepsGen) ex = stepsGen({ difficulty: practiceGenerator.difficulty, skill: practiceGenerator.skill, rng, streak: practiceGenerator.streak });
    else if (gen) ex = gen({ difficulty: practiceGenerator.difficulty, skill: practiceGenerator.skill, rng, streak: practiceGenerator.streak });
    else ex = genLinearEquation({ difficulty: practiceGenerator.difficulty, skill: practiceGenerator.skill, rng });

    // Render
    contentEl.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="font-bold text-[var(--color-text)]">Practice: ${esc(practiceGenerator.skill.replace(/-/g, ' '))}</h2>
            <div class="text-sm text-[var(--color-muted)]">Difficulty: ${['Easy','Medium','Hard'][practiceGenerator.difficulty-1]} · Streak: ${practiceGenerator.streak}</div>
          </div>
          <button class="btn-secondary btn-sm change-skill"><i data-lucide="rotate-ccw" class="w-4 h-4 mr-1"></i>Change Skill</button>
        </div>
        <div id="practice-exercise">${renderExercise(ex)}</div>
        <div class="flex gap-2 justify-end">
          <button class="btn-primary next-practice"><i data-lucide="arrow-right" class="w-4 h-4 mr-1"></i>Next Problem</button>
        </div>
      </div>
    `;
    icons();
    attachExerciseListeners(ex, false);

    contentEl.querySelector('.next-practice')?.addEventListener('click', () => {
      practiceGenerator!.streak++;
      if (practiceGenerator!.streak % 5 === 0 && practiceGenerator!.difficulty < 3) practiceGenerator!.difficulty++;
      renderPracticeView(contentEl);
    });

    contentEl.querySelector('.change-skill')?.addEventListener('click', () => {
      practiceGenerator = null;
      renderPracticeView(contentEl);
    });
  }

  // ========================================================================
  // BUILDER VIEW — Path from Set
  // ========================================================================
  async function renderBuilderView(contentEl: HTMLElement): Promise<void> {
    contentEl.innerHTML = `
      <div class="card p-6 space-y-6">
        <h2 class="text-xl font-bold text-[var(--color-text)]">Build a Path from a Study Set</h2>
        <p class="text-[var(--color-muted)]">Turn any study set into a guided course with bite-size lessons, varied exercises, and review rounds.</p>
        <div id="set-picker"></div>
        <div id="builder-options" class="hidden space-y-4">
          <div class="grid gap-4 sm:grid-cols-3">
            ${Input({ label: 'Course Title', placeholder: 'My Custom Path', id: 'builder-title' })}
            ${Input({ label: 'Subject', placeholder: 'Math, Language, Science…', id: 'builder-subject' })}
            ${Select({ label: 'Icon', options: [
              { value: 'route', label: 'Route' },
              { value: 'book-open', label: 'Book' },
              { value: 'graduation-cap', label: 'Graduation' },
              { value: 'target', label: 'Target' },
              { value: 'zap', label: 'Zap' },
            ], id: 'builder-icon' })}
          </div>
          <button class="btn-primary w-full" id="build-path-btn"><i data-lucide="magic-wand" class="w-4 h-4 mr-1"></i>Generate Path</button>
        </div>
      </div>
    `;

    const picker = SetPicker({
      title: 'Choose a Study Set',
      minItems: 5,
      onPick: (set) => {
        contentEl.querySelector('#set-picker')!.innerHTML = `
          <div class="card p-4 border-l-4 border-[var(--color-accent)]">
            <div class="font-medium text-[var(--color-text)]">${esc(set.title)}</div>
            <div class="text-sm text-[var(--color-muted)]">${set.items.length} items · ${set.type}</div>
          </div>
        `;
        contentEl.querySelector('#builder-options')!.classList.remove('hidden');
        (contentEl.querySelector('#builder-title') as HTMLInputElement).value = `Path: ${set.title}`;
        (contentEl.querySelector('#builder-subject') as HTMLInputElement).value = set.subject || '';
      },
    });
    contentEl.querySelector('#set-picker')!.appendChild(picker);
    icons();

    contentEl.querySelector('#build-path-btn')?.addEventListener('click', async () => {
      const title = (contentEl.querySelector('#builder-title') as HTMLInputElement).value;
      const subject = (contentEl.querySelector('#builder-subject') as HTMLInputElement).value;
      const icon = (contentEl.querySelector('#builder-icon') as HTMLSelectElement).value;

      // Get the picked set ID from the picker (store it)
      const setId = (contentEl.querySelector('[data-set]') as HTMLElement)?.dataset.set;
      if (!setId) { toastError('Please pick a set first'); return; }

      const btn = contentEl.querySelector('#build-path-btn') as HTMLButtonElement;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader" class="w-4 h-4 mr-1 animate-spin"></i>Generating…';
      icons();

      try {
        const course = await buildPathFromSet(setId, { title, subject, icon });
        await saveCustomCourse(course);
        toastSuccess('Path created! Switch to the Map view to start.');
        practiceGenerator = null;
        currentView = 'map';
        render();
      } catch (err) {
        toastError(err instanceof Error ? err.message : 'Failed to generate path');
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="magic-wand" class="w-4 h-4 mr-1"></i>Generate Path';
        icons();
      }
    });
  }

  // ========================================================================
  // AI GENERATE VIEW
  // ========================================================================
  async function renderAIGenerateView(contentEl: HTMLElement): Promise<void> {
    contentEl.innerHTML = `
      <div class="card p-6 space-y-6">
        <h2 class="text-xl font-bold text-[var(--color-text)]">AI: Generate a Path</h2>
        <p class="text-[var(--color-muted)]">Describe what you want to learn. The AI will create a course structure with lessons and exercises.</p>
        <form id="ai-form" class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            ${Input({ label: 'Topic', placeholder: 'e.g., Quadratic Equations, Spanish Subjunctive, Photosynthesis', required: true, id: 'ai-topic' })}
            ${Select({ label: 'Subject', options: [
              { value: 'math', label: 'Math' },
              { value: 'language', label: 'Language' },
              { value: 'science', label: 'Science' },
              { value: 'history', label: 'History' },
              { value: 'code', label: 'Programming' },
            ], id: 'ai-subject' })}
          </div>
          ${Input({ label: 'Number of Lessons', type: 'number', value: '5', min: '3', max: '10', id: 'ai-lessons' })}
          <button type="submit" class="btn-primary w-full" id="ai-generate-btn"><i data-lucide="sparkles" class="w-4 h-4 mr-1"></i>Generate with AI</button>
        </form>
        <div id="ai-result" class="hidden"></div>
        <div class="border-t border-[var(--color-border)] pt-4">
          <p class="text-sm text-[var(--color-muted)]">Offline or AI not configured? <a href="#/library" class="text-[var(--color-accent)] hover:underline">Create a set manually in the Library</a>, then use <strong>Path from Set</strong> above.</p>
        </div>
      </div>
    `;
    icons();

    contentEl.querySelector('#ai-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const topic = (contentEl.querySelector('#ai-topic') as HTMLInputElement).value.trim();
      const subject = (contentEl.querySelector('#ai-subject') as HTMLSelectElement).value;
      const lessons = parseInt((contentEl.querySelector('#ai-lessons') as HTMLInputElement).value) || 5;

      if (!topic) { toastError('Enter a topic'); return; }

      const btn = contentEl.querySelector('#ai-generate-btn') as HTMLButtonElement;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader" class="w-4 h-4 mr-1 animate-spin"></i>Thinking…';
      icons();

      try {
        // Ask AI for course structure
        const prompt = `Create a ${lessons}-lesson course outline for "${topic}" (subject: ${subject}).
        Return JSON with: title, subtitle, units[title, blurb, lessons[title, blurb, exercises[type, prompt, answer, explanation?, hint?]]].
        Exercise types: mcq, numeric, typed, arrange, blank, predict, steps.
        For predict: include visual spec (line, dots, bar, rect, dice, pie).
        For steps: include steps[line, hint, why].
        Make it pedagogically sound with increasing difficulty.`;

        const result = await ai.json<{
          title: string;
          subtitle: string;
          units: Array<{
            title: string;
            blurb: string;
            lessons: Array<{
              title: string;
              blurb: string;
              exercises: Array<{
                kind: ExerciseKind;
                prompt: string;
                // type-specific fields
                choices?: string[];
                answer?: number;
                tolerance?: number;
                unit?: string;
                text?: string;
                options?: string[];
                slider?: { min: number; max: number; step: number; start: number; unit?: string };
                visual?: any;
                problem?: string;
                steps?: Array<{ line: string; hint: string; why: string }>;
                explanation?: string;
                hint?: string;
              }>;
            }>;
          }>;
        }>(prompt, { maxTokens: 4096, temperature: 0.5 });

        // Convert to Course
        const course: Course = {
          id: uid('course'),
          title: result.title,
          subtitle: result.subtitle,
          icon: 'sparkles',
          subject: subject.charAt(0).toUpperCase() + subject.slice(1),
          units: result.units.map(u => ({
            id: uid('unit'),
            title: u.title,
            blurb: u.blurb,
            lessons: u.lessons.map(l => ({
              id: uid('ls'),
              title: l.title,
              blurb: l.blurb,
              icon: 'book-open',
              exercises: l.exercises.map(ex => ({
                ...ex,
                id: uid('ex'),
                skill: 'ai-generated',
              })) as Exercise[],
            })),
          })),
          custom: true,
        };

        await saveCustomCourse(course);
        toastSuccess('AI path created! Check the Map view.');
        currentView = 'map';
        render();
      } catch (err) {
        if (err instanceof AIUnavailableError) {
          contentEl.querySelector('#ai-result')!.classList.remove('hidden');
          contentEl.querySelector('#ai-result')!.innerHTML = emptyState(
            'wifi-off',
            'AI Unavailable',
            'The AI service is not configured or you\'re offline. Try the manual Path from Set option instead, or configure AI in Settings.',
            '<a href="#/settings" class="btn-primary">Open Settings</a>'
          );
          icons();
        } else {
          toastError('Generation failed: ' + (err instanceof Error ? err.message : 'Unknown error'));
        }
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="sparkles" class="w-4 h-4 mr-1"></i>Generate with AI';
        icons();
      }
    });
  }

  // ========================================================================
  // Custom course persistence (IndexedDB 'paths' collection)
  // ========================================================================
  async function loadCustomCourses(): Promise<Course[]> {
    try {
      const entries = await db.entries<Course>('paths');
      return entries
        .filter(([k]) => k.startsWith('course:'))
        .map(([, v]) => v)
        .sort((a, b) => b.units[0]?.lessons[0]?.title.localeCompare(a.units[0]?.lessons[0]?.title) ?? 0);
    } catch {
      return [];
    }
  }

  async function saveCustomCourse(course: Course): Promise<void> {
    await db.put('paths', `course:${course.id}`, course);
  }

  // ---------- Cleanup ----------
  root.addEventListener('remove', () => {
    abortController.abort();
  });
}

// Helper components (inline to avoid extra imports)
function Input(opts: { label: string; placeholder?: string; required?: boolean; id: string; type?: string; value?: string; min?: string; max?: string }): string {
  return `
    <label class="flex flex-col gap-1.5">
      <span class="text-sm font-medium text-[var(--color-text)]">${esc(opts.label)}${opts.required ? ' *' : ''}</span>
      <input type="${opts.type ?? 'text'}" id="${opts.id}" class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" placeholder="${esc(opts.placeholder ?? '')}" ${opts.value ? `value="${esc(opts.value)}"` : ''} ${opts.min ? `min="${esc(opts.min)}"` : ''} ${opts.max ? `max="${esc(opts.max)}"` : ''} ${opts.required ? 'required' : ''} />
    </label>
  `;
}

function Select(opts: { label: string; options: Array<{ value: string; label: string }>; id: string }): string {
  return `
    <label class="flex flex-col gap-1.5">
      <span class="text-sm font-medium text-[var(--color-text)]">${esc(opts.label)}</span>
      <select id="${opts.id}" class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
        ${opts.options.map(o => `<option value="${o.value}">${esc(o.label)}</option>`).join('')}
      </select>
    </label>
  `;
}
