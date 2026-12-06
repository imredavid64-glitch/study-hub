# Study Hub — module guide

Each tab is a self-contained feature module in `src/features/<tab>/` exporting one
function, `<tab>Feature(): HTMLElement` (see `src/main.ts` FEATURES registry — already wired,
lazy-loaded). The foundation is shared; modules are inspired-by (never clones of) well-known
learning products, made *better* by sharing one content library, one mastery engine and one
XP/streak profile.

## Ground rules
- Vanilla TypeScript, no framework, **no new npm dependencies** (everything is browser APIs).
  Build UI with `innerHTML` template strings + Tailwind utility classes using the CSS variables:
  `--color-bg --color-panel --color-card --color-border --color-text --color-muted --color-accent
  --color-accent-soft --color-danger` (use e.g. `text-[var(--color-muted)]`). Existing component
  classes: `card`, `btn-primary`, `btn-secondary`, `btn-ghost`, `btn-danger`, `btn-sm`, `badge`,
  `badge-accent`, `badge-success`, `badge-warning`. Look at `src/features/learn/index.ts` for the style.
- **Escape every piece of user/imported content with `esc()` before putting it in `innerHTML`.**
- Icons: `<i data-lucide="name" class="w-4 h-4"></i>` then call `icons()` (from `ui/kit`) after
  injecting markup. Use real lucide icon names only (unknown names render nothing).
- Accessibility is a requirement: real `<button>`s, labels on inputs, `aria-live="polite"` for
  feedback/results, full keyboard play (Enter/Space/1-4/arrow keys where sensible), visible focus,
  don't rely on color alone, respect `prefers-reduced-motion` (kit `confetti` does).
- Responsive down to 360px wide. Works in light and dark (always use the CSS variables).
- Graceful degradation: **everything must work offline and without AI**. AI features are optional
  extras — catch `AIUnavailableError` and show a friendly message with a manual alternative.
- Persist with `db` (IndexedDB, big/structured data) or `progress.moduleGet/moduleSet` /
  `lsGet/lsSet` (small settings). Never call `localStorage` unguarded.
- Clean up: timers, intervals, listeners on `window/document`, object URLs, media streams,
  speech recognition. A module may be re-rendered often; don't leak. Use an `AbortController` or
  a `disconnect` check (`root.isConnected`) in intervals.
- Strict TS with `noUnusedLocals`/`noUnusedParameters`. `npx tsc --noEmit` must pass.
- Ownership: edit ONLY `src/features/<your-tab>/**`, `src/data/<your-tab>-*.ts`, and
  `tests/unit/<your-tab>*.test.ts`. Do **not** edit `src/core/**`, `src/ui/**`, `src/main.ts`,
  `config.ts`, other features, or package files. If you need a shared helper that's missing, write it
  inside your own folder. (Reading anything is fine.)
- Unit-test pure logic (scoring, generators, parsers, state machines) with vitest in
  `tests/unit/<your-tab>*.test.ts` (jsdom env, `globals: true`; see `tests/unit/foundation.test.ts`).
  Keep pure logic in separate files from DOM code so it is testable.
- Verify with `npx tsc --noEmit` and `npx vitest run tests/unit/<yours>`. Do NOT run `npm run build`,
  `vite`, or anything that writes `dist/` or binds ports — the lead verifies in the browser.
- Do not commit with git. Do not write docs outside your folder. Keep the code readable; match
  the surrounding style and comment density (comments explain *why*, sparingly).

## Foundation API (all under `src/`)
```ts
// core/util.ts
uid(prefix?) esc(s) shuffle(arr) sample(arr,n) clamp(n,min,max) levenshtein(a,b) normalizeAnswer(s)
gradeTyped(expected, given) -> 'correct'|'close'|'wrong'   // typo tolerant, accepts "a / b" alternatives
debounce(fn,ms) formatDuration(ms) todayKey(date?) DAY_MS lsGet(key,fallback) lsSet(key,value)

// core/db.ts — IndexedDB with in-memory fallback. Collections:
// 'sets'|'mastery'|'blobs'|'workspace'|'paths'|'code'|'misc'
db.get<T>(col,id) db.put(col,id,value) db.delete(col,id) db.all<T>(col) db.entries<T>(col) db.clear(col) db.onChange(fn)

// core/media.ts — images/files
media.save(blob,name,{maxDim?,quality?}) -> id    media.url(id) -> objectURL|null    media.remove(id)
media.hydrate(rootEl)   // fills every <img data-blob="id">    blobImg(id, cls, alt) -> '<img data-blob=…>' markup

// core/library.ts — the shared content model
type ContentType = 'vocab'|'language'|'facts'|'science'|'math'|'history'|'code'|'images'|'custom'
CONTENT_TYPES / contentInfo(type) -> {id,label,icon,promptLabel,answerLabel,blurb,mono?}
interface StudyItem { id; prompt; answer; hint?; example?; explanation?; imageId?; distractors?; tags? }
interface StudySet { id; title; description?; subject?; type; items; promptLang?; answerLang?; source; createdAt; updatedAt }
library.list/get/save/create/remove/addItems/duplicate/subscribe/ensureSeed     newItem({prompt,answer,...})
buildChoices(set,item,n=4) -> {options,correctIndex}     canMultipleChoice(set,min=3)

// core/importers.ts
parseText(text) parseJSON(text) fromDeck(deckId) fromImages(files) fromAI({topic,type,count,notes}) labelFromFilename
toCSV(set) toTSV(set) toJSON(set)            // all return {items, format, skipped} (or string for to*)

// core/mastery.ts — Leitner-style per-item mastery with session scheduling (also awards XP)
mastery.load(setId) -> Map<itemId, MasteryRecord>    mastery.record(setId,itemId,{correct,ms?,easy?})
mastery.summary(set, recs) -> {total,new,learning,reviewing,mastered,due,percent}
mastery.queue(set, recs, size, {maxNew?,includeFuture?}) -> itemId[]    mastery.stage(rec) mastery.reset(setId)

// core/progress.ts — shared XP/streak/activity (feeds Today & Analytics)
progress.award(xp, 'moduleName')  progress.answered(correct)  progress.minutes(m)
progress.today() progress.history(days) progress.streakDays()  progress.moduleGet(name,fallback) progress.moduleSet(name,value)
levelFromXp(xp) -> {level,into,needed}

// core/ai.ts — optional
ai.ask(prompt,{system?,maxTokens?,temperature?,signal?}) -> string     ai.json<T>(prompt) -> T
class AIUnavailableError

// core/state.ts  (existing app state)   state.getState() state.subscribe(fn) state.addXP(n) …
// core/router.ts: router.navigate('tab', {param:'x'}) ; router.getCurrentParams()   (hash: #/tab?x=1)

// ui/kit.ts
html(markup) icons() pageHeader(title,subtitle,rightHtml) emptyState(icon,title,body,actionHtml) progressBar(pct,label)
openDialog(title,{wide?,onClose?}) -> {el,body,close}    confirmDialog(msg,label) -> Promise<boolean>
toast/toastSuccess/toastError/toastInfo/toastWarning(msg)
sfx.play('correct'|'wrong'|'tick'|'win'|'pop'|'levelup')    confetti(count?)
speak(text,lang?,rate?) -> Promise    canSpeak()    listen(lang?) -> {promise,stop}    canListen()
SetPicker({title?,minItems?,onPick(set)}) -> HTMLElement    go(tab, params?)
```
The seven starter sets (ids `starter_*`) are seeded on first launch so modes are never empty.

## Reporting back
Final message: what you built (3–6 bullets, user-visible features), files created, anything you
had to defer or work around, and the `tsc` + vitest results. Be honest about gaps.
