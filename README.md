# Study Hub v2

Study Hub is a local-first study app that runs in the browser (and installs as a PWA). It combines planning, spaced-repetition flashcards, quizzes, notes, notebooks that chat with your own sources, mini-games, learning paths and analytics in one place. It is written in vanilla TypeScript (no UI framework), bundled with Vite, tested with Vitest and Playwright.

## Tabs

There are 24 tabs, defined in `src/core/config.ts` (`TABS`), shown grouped in the navigation:

| Group | Tabs |
| --- | --- |
| Home | Today, Plan, Coursework |
| Study | Learn, Library, Mastery, Arcade, Warm-up, Question Banks |
| Courses | Paths, Code Quest, Sim Lab, Video Lessons, Speak |
| Create | Notes, Notebooks, Workspace |
| Insights | Analytics, Coach, AI Lab (marked advanced) |
| Community | Social, Groups |
| System | Export, Settings |

Each tab lives in `src/features/<tab>/`, shared UI is in `src/ui`, and state/storage/AI clients are in `src/core`.

## Quick start

```bash
npm install
npm run dev        # Vite dev server (proxies /api to the optional local API on :3210)
npm run build      # tsc && vite build -> dist/
npm test           # Vitest unit tests (vitest run)
```

Optional local API (AI proxy, text-to-speech, URL import), used together with `npm run dev`:

```bash
npm run dev:api    # scripts/dev-api.cjs, port 3210 (override with DEV_API_PORT)
```

End-to-end tests (Playwright runs against `npm run preview` on port 4173, so build first):

```bash
npx playwright install
npm run build
npx playwright test --workers=1
```

Other scripts: `npm run typecheck`, `npm run lint`, `npm run format`, `npm run preview`.

## Keyboard shortcuts

Press `?` anywhere (outside a text field) to open the in-app list (`src/ui/shortcutsHelp.ts`).

| Where | Keys | Action |
| --- | --- | --- |
| Anywhere | `?` | Show shortcut help |
| Anywhere | `Ctrl/Cmd` + `K` | Command palette |
| Anywhere | `Ctrl/Cmd` + `1`-`9` | Jump to tabs 1-9 (Today ... Question Banks) |
| Anywhere | `Esc` | Close dialog or palette |
| Flashcard review (Learn, cards) | `R` / `Enter` / `Space` | Reveal answer |
| Flashcard review | `1` / `3` / `5` | Rate the card after revealing |
| Multiple choice (Mastery, Path) | `1`-`4` | Pick that answer |
| Video lessons | `Space` | Play / pause |
| Video lessons | `Left` / `Right` | Seek 5 seconds |
| Video lessons | `0`-`9` | Jump to 0%-90% |
| Whiteboard (Workspace) | `V` `P` `H` `E` | Select, pen, highlighter, eraser |
| Whiteboard | `R` `O` `L` `A` | Rectangle, ellipse, line, arrow |
| Whiteboard | `T` `S` `I` | Text, sticky note, image |
| Whiteboard | `Ctrl/Cmd` + `Z` (+ `Shift` to redo) | Undo |
| Whiteboard | `Delete` / `Backspace`, `Esc` | Delete selection, deselect |
| Pages editor (Workspace) | `/` | Block menu (start of a line) |
| Pages editor | `[[` | Link to another page |
| Pages editor | `Ctrl/Cmd` + `B` / `I` / `E` / `K` | Bold, italic, code, link |
| Pages editor | `Tab` / `Shift+Tab` | Indent / outdent block |
| Pages editor | `Ctrl/Cmd` + `Shift` + `Up/Down` | Move block |
| Notes board (Workspace) | `Alt` + `Up/Down` | Move the focused note |
| Notebook chat | `Enter` / `Shift+Enter` | Send / new line |

Single-key shortcuts are ignored while typing in a field.

## Data storage and privacy

- Local-first: app state is kept in the browser. Small state (settings, goals, tasks, sessions, notes, decks, flashcards, user model) is in `localStorage` (keys prefixed `studyhub_`, see `STORAGE_KEYS` in `src/core/config.ts`). Larger data (study sets, mastery, images/blobs, workspace pages, paths, code, notebooks with their sources, chunks, chats and embeddings) is in IndexedDB database `studyhub-v2` (`src/core/db.ts`). If IndexedDB is unavailable it falls back to in-memory storage for that session only.
- Backup/restore: the Export tab and `src/core/backup.ts` bundle both stores into one JSON file (`studyhub-backup` format). Notebook embeddings are excluded by default because they can be rebuilt.
- There is no user account and no cloud database in the client code. Social and Groups data is stored locally. Arcade "Classroom" multiplayer uses `BroadcastChannel`, so it only works between tabs of the same browser profile on one device.
- Network requests the app can make (all optional, found in `src/`):
  - AI: with the default `gemini` provider, requests go to `/api/gemini` on the same origin (a serverless function in `api/gemini.js` that needs `GEMINI_API_KEY` on the server). With the `local` provider they go to an Ollama server (default `http://localhost:11434`, configurable in Settings). Features are designed to work without AI.
  - Notebooks: URL import uses `/api/fetch-url`; optional spoken audio uses `/api/tts` if the server configures it; an optional self-hosted Open Notebook adapter talks to a base URL you configure.
  - Question Banks: online trivia fetches from `https://opentdb.com`.
- API calls under `/api/` are never cached by the service worker (`NetworkOnly`).

## Known limitations

- Supabase cloud sync is not implemented. There is no Supabase client code under `src/`; data does not sync across devices. Use Export/backup to move data.
- Live Google Classroom API fetch is not implemented (it would need a Google sign-in). Coursework can import a Google Classroom JSON export file (`parseClassroomExport`, "Import Classroom" button) or assignments can be added by hand.
- Arcade multiplayer is same-browser only (no signaling server).
