# Old Study Hub → New Study Hub Feature Audit

**Source (read-only):** `C:\Users\david\Desktop\Study Hub\study-hub-new\.reference\`
- `index.html` (28 tabs/sections)
- `app.js` (~10K lines)
- `subject-labs.js` (450 lines)
- `mobile.js` (406 lines)

**Target (new app):** `C:\Users\david\Desktop\Study Hub\study-hub\src\`

---

## Tab-by-Tab Audit

| Old Feature (Tab) | Where in New App (File) | Status | Decision |
|---|---|---|---|
| **Dashboard** | `src/features/today/index.ts` | ✅ Covered | Today tab = daily focus |
| **Planner** | `src/features/plan/index.ts` | ✅ Covered | Goals & tasks |
| **Sessions** | `src/features/coach/sessions.ts` | ✅ Covered | Session logging |
| **Flashcards** | `src/features/learn/index.ts` (cards panel) | ✅ Covered | Flashcards + decks |
| **Quizzes** (AI Quiz Generator, Quiz Arena, Quiz Attempts) | `src/features/learn/index.ts` (quiz panel) | ✅ Covered | Quiz generator from question bank |
| **Question Banks** | `src/features/qbank/index.ts` | ✅ Covered | Curated banks + custom + progress + study map |
| **Recalls** (AI Recall Prompt Generator, Blurting Challenge, Recall History) | `src/features/learn/index.ts` (recall panel) | ✅ Covered | Blurting + keyword scoring + history |
| **Notes** (Note-Taking Method: Cornell/Outline/Boxing/Mapping/Charting/Sentence, Smart Notes, Camera, Note Library) | `src/features/notes/index.ts` | ⚠️ Partial | Note styles exist; camera/Ocr & boxing/mapping UIs missing |
| **Assignments** | `src/features/coursework/index.ts` | ✅ Covered | Assignments + grade forecast |
| **Coach** | `src/features/coach/index.ts` | ✅ Covered | Essay feedback, guides, reflections, sessions |
| **Smart AI (Content Generator)** | `src/features/ai-lab/index.ts` (Feynman, Generators) | ✅ Covered | Mind map, concept model, Wikimedia, film storyboard |
| **AI Tutor** (Study Preferences, Peer Tutoring Method, Session History, Sample Lesson) | `src/features/learn/index.ts` (tutor panel) + `src/features/coach/index.ts` | ✅ Covered | AI tutor with preferences; sample lesson logic exists |
| **AI Lessons** (Interactive AI Lessons, Try Sample Lesson) | — | ❌ Missing | **PORT** → new `src/features/lessons/` as a new tab |
| **AI Voice** (Live Conversation) | `src/features/ai-lab/index.ts` (Voice panel) | ✅ Covered | Voice mode with speech recognition |
| **Warm Up** | `src/features/warmup/index.ts` | ✅ Covered | Brain games, focus check |
| **Study Guide** | `src/features/coach/index.ts` (guideView) | ✅ Covered | AI study guide generator |
| **Study Room** | — | ❌ Missing | Skip — not self-contained, requires server |
| **Generators** (Mind Map, Film, Image, Concept Model) | `src/features/ai-lab/index.ts` (Generators panel) | ✅ Covered | All four generators present |
| **Calculator** | `src/features/lab/index.ts` (physics sims) | ⚠️ Partial | Sci calculator only in old Math tab; no standalone calculator |
| **Tutorial** | `src/features/onboarding/index.ts` | ✅ Covered | Onboarding flow |
| **Autism Support** (Spectrum level, Script Training, Adaptive AI Tutor) | — | ❌ Missing | **PORT** → `src/features/calm/` as additive module |
| **Subjects** (Math, Science, Tech, Languages, Social Studies, English, Health) | `src/features/lab/index.ts` + `src/features/code/index.ts` + `src/features/speak/index.ts` + `src/features/learn/index.ts` | ⚠️ Partial | Covered piecewise across features; no unified "Subjects" tab |
| **Resources** | `src/features/social/index.ts` | ✅ Covered | Links to docs, tips, API status |
| **Study Map** | `src/features/qbank/index.ts` (map view) | ✅ Covered | Places for exams, libraries |
| **Calendar** | `src/features/workspace/index.ts` (calendar) | ✅ Covered | Calendar in Workspace |
| **Social** (Community, Collaboration, Find Study Mates, More Apps, Contact & Feedback) | `src/features/social/index.ts` + `src/features/groups/index.ts` | ✅ Covered | Groups + social + feedback |
| **Analytics** (Study Minutes, Task Status Distribution, Subject Mastery, Activity Heatmap, Grade Analysis, Exam Predictions) | `src/features/analytics/index.ts` | ✅ Covered | All charts present |
| **Settings** (Profile, Theme, Language, Shortcuts, Cloud Sync, Backup, AI Provider) | `src/features/settings/index.ts` | ✅ Covered | Comprehensive settings |
| **Downloads** | `src/features/export/index.ts` | ✅ Covered | Backup export |

---

## Mobile.js Feature Audit

| Mobile Feature | Where in New App | Status | Decision |
|---|---|---|---|
| Bottom nav / swipe navigation | PWA manifest + service worker | ⚠️ Partial | Vite PWA handles offline; bottom nav not ported |
| Camera capture (photo notes) | `src/features/notes/index.ts` | ❌ Missing | **PORT** → `src/features/scan/` (lazy-loaded Tesseract) |
| Tesseract.js OCR (image → text) | — | ❌ Missing | **PORT** → `src/features/scan/` with lazy load |
| Haptic feedback | `src/ui/kit.ts` (`hapticFeedback()`) | ✅ Covered | Re-exported in kit |
| Native notifications | Service worker | ⚠️ Partial | PWA handles; no local scheduling |
| Speech recognition (voice input) | `src/ui/kit.ts` (`listen()`) + `src/features/ai-lab/index.ts` | ✅ Covered | Web Speech API wrapper |
| Keyboard avoidance | CSS `:focus-visible` | ✅ Covered | Native browser + CSS |

---

## Subject-Labs.js Feature Audit

| Lab Feature | Where in New App | Status | Decision |
|---|---|---|---|
| Physics: Projectile, Pendulum, Spring, Circuits, Gas, Inclined Plane | `src/features/lab/index.ts` (physics.ts) | ✅ Covered | All simulations ported |
| Chemistry: Periodic Table, pH Scale | `src/features/lab/index.ts` | ✅ Covered | Present |
| Biology: Cell Explorer | `src/features/lab/index.ts` | ✅ Covered | Present |
| Code Playground | `src/features/code/index.ts` (playground.ts) | ✅ Covered | Monaco-style editor |
| CS Topics (AI, Web, Data, Cyber, Python, JS, Careers) | `src/features/code/index.ts` | ⚠️ Partial | Content exists in qbank; no dedicated CS tutor panel |
| Mini Terminal | `src/features/code/index.ts` (sandbox.ts) | ✅ Covered | REPL |
| Book Library (Gutenberg, multilingual) | — | ❌ Missing | Skip — large static data; not core |
| Literary Analysis | — | ❌ Missing | Skip — covered by AI Tutor / Coach Essay |
| Primary Source Analysis | — | ❌ Missing | Skip — covered by Coach / AI Tutor |
| Health Topics | — | ❌ Missing | Skip — not core study feature |

---

## Summary Counts

| Status | Count |
|---|---|
| ✅ Covered | 20 |
| ⚠️ Partial | 7 |
| ❌ Missing (to port) | 4 |
| ⏭️ Skip (not worth porting) | 6 |

---

## Genuine Gaps to Port (Priority Order)

1. **Interactive AI Lessons** — New tab `lessons` with 5-step adaptive lessons (AI + deterministic offline fallback). Uses `src/core/ai.ts`.
2. **Autism-Friendly / Sensory-Calm Mode** — Additive module applying body class + CSS, persists via `db.misc` (`calm-v1`). Reuses existing `reducedMotion`, `highContrast`, `dyslexiaFont`, `readingTint`; only adds what's truly new (spectrum level, script training, speech rate).
3. **OCR Scan-to-Notes** — Camera/image upload → text via Tesseract.js (lazy-loaded, ~31 MB wasm). Mounted as button in Notes via new component. Language data on-demand.
4. **Scientific Calculator** — Standalone calculator component (missing from new app; only in old Math tab).

---

## Items Skipped (with reasons)

| Item | Reason |
|---|---|
| Study Room | Requires real-time server / WebRTC; not offline-first |
| Book Library (Gutenberg) | Large static dataset; not core; AI can summarize |
| Literary Analysis | Covered by AI Tutor + Coach Essay Helper |
| Primary Source Analysis | Covered by Coach / AI Tutor |
| Health Topics | Out of scope for study app |
| CS Topics panel | Curated content in qbank; AI can teach on demand |
| Bottom nav (mobile) | PWA install gives app-like experience; not needed in SPA |
| Native notifications | PWA + service worker covers; local scheduling complex |

---

## Lead Wiring Instructions (exact lines to add)

### 1. `src/main.ts` — add route + feature loader

```ts
// In FEATURES record (~line 48):
lessons: async () => (await import('./features/lessons/index.js')).lessonsFeature(),

// In TABS array (core/config.ts):
{ id: 'lessons', label: 'Lessons', icon: 'graduation-cap', order: 8, group: 'study', blurb: 'Interactive AI lessons with adaptive steps' },
```

### 2. `src/core/config.ts` — add TabId type (auto from TABS)

```ts
// Already handled by type inference from TABS const
```

### 3. `src/features/settings/index.ts` — NO CHANGES NEEDED
Calm mode is settings-independent (additive body class). No new setting required.

### 4. `src/main.ts` — init calm mode on startup (after state ready)

```ts
// After router setup (~line 130):
import { initCalmMode } from './features/calm/index.js';
await initCalmMode(); // restores body class from db
```

### 5. `src/features/notes/index.ts` — mount scan button (lead will import)

```ts
// Lead adds: import { scanButton } from './features/scan/index.js';
// Then insert scanButton() into notes toolbar
```

---

## New Files to Create

| Path | Exports |
|---|---|
| `src/features/lessons/index.ts` | `lessonsFeature(): HTMLElement` |
| `src/features/calm/index.ts` | `applyCalmMode(on: boolean)`, `calmModeToggle(): HTMLElement`, `initCalmMode(): Promise<void>` |
| `src/features/scan/index.ts` | `scanButton(): HTMLElement` (mounts camera/OCR UI) |
| `tests/unit/lessons-*.test.ts` | Unit tests for lesson logic |
| `tests/unit/calm-*.test.ts` | Unit tests for calm mode persistence |