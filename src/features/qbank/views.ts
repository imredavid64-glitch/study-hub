/**
 * Panel renderers for the Question Banks tab: Browse, Online, My Banks, Progress.
 * Each takes a host element and a Ctx; state lives in index.ts.
 */
import { esc, debounce, uid } from '../../core/util.js';
import { icons, emptyState, progressBar, openDialog, confirmDialog, toastSuccess, toastError, toastInfo } from '../../ui/kit.js';
import {
  bankStats,
  bankToCSV,
  bankToJSON,
  distinct,
  filterBanks,
  fromQuizQuestions,
  makeCustomBank,
  normalizeQuestion,
  onlineBank,
  parseImport,
  searchQuestions,
  weakQuestions,
  ONLINE_SUBJECTS,
  type Bank,
  type ProgressMap,
  type Question,
} from './banks.js';
import type { PracticeSource } from './practice.js';

export interface Ctx {
  curated: Bank[];
  custom: Bank[];
  progress: ProgressMap;
  practice(src: PracticeSource): void;
  saveCustom(): Promise<void>;
  saveProgress(): Promise<void>;
  /** Re-render the active panel (after state changed). */
  rerender(): void;
}

const INPUT = 'w-full p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]';

function allBanks(ctx: Ctx): Bank[] {
  return [...ctx.curated, ...ctx.custom];
}

/** Practise a bank (or a subset); finished sessions are saved against the bank id. */
export function startBank(ctx: Ctx, bank: Bank, questions: Question[] = bank.questions, suffix = ''): void {
  ctx.practice({ title: bank.name + suffix, icon: bank.icon, questions, record: true, bankId: bank.id });
}

// ============================================================== browse
export function renderBrowse(host: HTMLElement, ctx: Ctx): void {
  const banks = allBanks(ctx);
  if (!banks.length) {
    host.innerHTML = emptyState('library', 'No banks yet', 'Create your own bank in the My banks tab.');
    icons();
    return;
  }
  const exams = distinct(banks.map(b => b.exam));
  const subjects = distinct(banks.map(b => b.subject));
  host.innerHTML = `
    <div class="space-y-4">
      <div class="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <input type="search" data-q class="${INPUT}" placeholder="Search banks and questions" aria-label="Search banks and questions">
        <select data-exam class="${INPUT}" aria-label="Exam"><option value="">All exams</option>${exams.map(e => `<option value="${esc(e)}">${esc(e)}</option>`).join('')}</select>
        <select data-subject class="${INPUT}" aria-label="Subject"><option value="">All subjects</option>${subjects.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select>
      </div>
      <p class="text-xs text-[var(--color-muted)]" data-count></p>
      <div data-list class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"></div>
      <div data-hits></div>
    </div>`;
  const q = host.querySelector<HTMLInputElement>('[data-q]')!;
  const exam = host.querySelector<HTMLSelectElement>('[data-exam]')!;
  const subject = host.querySelector<HTMLSelectElement>('[data-subject]')!;
  const list = host.querySelector<HTMLElement>('[data-list]')!;
  const hits = host.querySelector<HTMLElement>('[data-hits]')!;
  const count = host.querySelector<HTMLElement>('[data-count]')!;

  const draw = (): void => {
    const matched = filterBanks(banks, { query: q.value, exam: exam.value, subject: subject.value });
    const total = matched.reduce((n, b) => n + b.questions.length, 0);
    count.textContent = `${matched.length} bank${matched.length === 1 ? '' : 's'} - ${total} questions`;
    list.innerHTML = matched.length
      ? matched.map(b => bankCard(b, ctx)).join('')
      : `<div class="sm:col-span-2 lg:col-span-3">${emptyState('search', 'No banks match', 'Try a different word or clear the filters.')}</div>`;
    const qHits = q.value.trim().length >= 3 ? searchQuestions(banks,q.value, 12) : [];
    hits.innerHTML = qHits.length
      ? `<div class="card p-4 space-y-2"><h3 class="font-medium text-[var(--color-text)]">Matching questions</h3><ul class="space-y-2 text-sm">
          ${qHits.map(h => `<li class="min-w-0"><span class="badge badge-sm">${esc(h.bank.name)}</span> <span class="text-[var(--color-text)] break-words">${esc(h.question.q)}</span> <span class="text-[var(--color-muted)] break-words">- ${esc(h.question.a)}</span></li>`).join('')}
        </ul></div>`
      : '';
    icons();
    list.querySelectorAll<HTMLElement>('[data-practice]').forEach(b =>
      b.addEventListener('click', () => {
        const bank = banks.find(x => x.id === b.dataset.practice);
        if (bank) startBank(ctx, bank);
      }),
    );
    list.querySelectorAll<HTMLElement>('[data-weak]').forEach(b =>
      b.addEventListener('click', () => {
        const bank = banks.find(x => x.id === b.dataset.weak);
        if (!bank) return;
        const weak = weakQuestions(bank, ctx.progress[bank.id]);
        if (weak.length) startBank(ctx, bank, weak, ' - missed');
      }),
    );
  };
  q.addEventListener('input', debounce(draw, 150));
  exam.addEventListener('change', draw);
  subject.addEventListener('change', draw);
  draw();
}

function bankCard(b: Bank, ctx: Ctx): string {
  const stats = bankStats(b, ctx.progress[b.id]);
  const prog = ctx.progress[b.id];
  return `
    <div class="card p-4 flex flex-col gap-3">
      <div class="flex items-start gap-3">
        <div class="text-2xl shrink-0" aria-hidden="true">${esc(b.icon)}</div>
        <div class="min-w-0">
          <h3 class="font-semibold text-[var(--color-text)] break-words">${esc(b.name)}</h3>
          <div class="flex flex-wrap gap-1 mt-1"><span class="badge badge-sm">${esc(b.exam)}</span><span class="badge badge-sm">${esc(b.subject)}</span>${b.custom ? '<span class="badge badge-sm badge-accent">yours</span>' : ''}</div>
        </div>
      </div>
      ${b.desc ? `<p class="text-sm text-[var(--color-muted)] break-words">${esc(b.desc)}</p>` : ''}
      <div class="text-xs text-[var(--color-muted)]">${stats.questions} questions${prog ? ` - last ${prog.lastPct}%, ${stats.seen}/${stats.questions} seen` : ''}</div>
      ${prog ? progressBar(stats.coverage, `${esc(b.name)} coverage`) : ''}
      <div class="mt-auto flex flex-wrap gap-2">
        <button class="btn-primary btn-sm" data-practice="${esc(b.id)}" ${stats.questions ? '' : 'disabled'}>Practise</button>
        ${stats.weak ? `<button class="btn-secondary btn-sm" data-weak="${esc(b.id)}">Review missed (${stats.weak})</button>` : ''}
      </div>
    </div>`;
}

// ============================================================== online
export function renderOnline(host: HTMLElement, ctx: Ctx): void {
  host.innerHTML = `
    <div class="max-w-xl space-y-4">
      <div class="card p-5 space-y-4">
        <div>
          <h3 class="font-semibold text-[var(--color-text)]">Online questions</h3>
          <p class="text-sm text-[var(--color-muted)] mt-1">Fresh multiple-choice questions from Open Trivia DB. Offline, a small built-in starter set is used for some subjects.</p>
        </div>
        <label class="block text-sm text-[var(--color-text)]">Subject
          <select data-subject class="${INPUT} mt-1">${ONLINE_SUBJECTS.map(s => `<option value="${esc(s.subject)}">${esc(s.subject)}${s.offlineOnly ? ' (offline starter set)' : ''}</option>`).join('')}</select>
        </label>
        <div class="grid grid-cols-2 gap-3">
          <label class="block text-sm text-[var(--color-text)]">Difficulty
            <select data-diff class="${INPUT} mt-1"><option value="">Any</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
          </label>
          <label class="block text-sm text-[var(--color-text)]">Questions
            <select data-limit class="${INPUT} mt-1"><option>10</option><option selected>20</option><option>30</option><option>50</option></select>
          </label>
        </div>
        <button class="btn-primary w-full" data-fetch>Get questions</button>
        <p class="text-sm text-[var(--color-muted)]" data-status role="status"></p>
      </div>
    </div>`;
  const status = host.querySelector<HTMLElement>('[data-status]')!;
  const btn = host.querySelector<HTMLButtonElement>('[data-fetch]')!;
  btn.addEventListener('click', async () => {
    const subject = (host.querySelector('[data-subject]') as HTMLSelectElement).value;
    const diff = (host.querySelector('[data-diff]') as HTMLSelectElement).value as '' | 'easy' | 'medium' | 'hard';
    const limit = Number((host.querySelector('[data-limit]') as HTMLSelectElement).value) || 20;
    btn.disabled = true;
    status.textContent = 'Loading questions...';
    try {
      const { questionBank } = await import('../../services/questionBank.js');
      const list = await questionBank.getQuestions({ subject, difficulty: diff || undefined, limit });
      const questions = fromQuizQuestions(list);
      if (!questions.length) {
        status.textContent = 'No questions available for that choice. Try another subject.';
        return;
      }
      const bank = onlineBank(subject, diff, questions);
      status.innerHTML = `Got ${questions.length} questions. <button class="btn-primary btn-sm" data-go>Practise</button> <button class="btn-secondary btn-sm" data-keep>Save as my bank</button>`;
      status.querySelector('[data-go]')!.addEventListener('click', () =>
        ctx.practice({ title: bank.name, icon: bank.icon, questions, record: false }),
      );
      status.querySelector('[data-keep]')!.addEventListener('click', async () => {
        ctx.custom.push(makeCustomBank(uid('cbank'), { name: `${subject} (online)`, subject, exam: 'Online', questions }));
        await ctx.saveCustom();
        toastSuccess('Saved to My banks');
        ctx.rerender();
      });
    } catch {
      status.textContent = 'Could not load questions. Check your connection and try again.';
    } finally {
      btn.disabled = false;
    }
  });
}

// ============================================================= my banks
const FORMAT_HELP = `JSON: [{"q":"2+2?","o":["3","4","5"],"a":"4"}]  - or {"name":"My bank","questions":[...]}
CSV header: question,optionA,optionB,optionC,optionD,answer
Leave the options out for fill-in-the-blank / written questions.`;

export function renderMine(host: HTMLElement, ctx: Ctx): void {
  host.innerHTML = `
    <div class="space-y-5">
      <div class="grid gap-4 lg:grid-cols-2">
        <form class="card p-4 space-y-3" data-new>
          <h3 class="font-semibold text-[var(--color-text)]">Create a bank</h3>
          <input name="name" required maxlength="80" class="${INPUT}" placeholder="Bank name" aria-label="Bank name">
          <div class="grid grid-cols-2 gap-2">
            <input name="subject" maxlength="40" class="${INPUT}" placeholder="Subject (optional)" aria-label="Subject">
            <input name="exam" maxlength="40" class="${INPUT}" placeholder="Exam (optional)" aria-label="Exam">
          </div>
          <button class="btn-primary" type="submit">Create</button>
        </form>
        <div class="card p-4 space-y-3">
          <h3 class="font-semibold text-[var(--color-text)]">Import questions</h3>
          <textarea data-paste rows="5" class="${INPUT} font-mono" placeholder="Paste JSON or CSV here" aria-label="Paste JSON or CSV"></textarea>
          <pre class="text-xs text-[var(--color-muted)] whitespace-pre-wrap break-words">${esc(FORMAT_HELP)}</pre>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select data-target class="${INPUT}" aria-label="Import into">
              <option value="">New bank</option>
              ${ctx.custom.map(b => `<option value="${esc(b.id)}">Add to: ${esc(b.name)}</option>`).join('')}
            </select>
            <input data-importname class="${INPUT}" placeholder="New bank name" aria-label="New bank name">
          </div>
          <button class="btn-primary" data-import>Import</button>
          <div data-importmsg class="text-sm" role="status"></div>
        </div>
      </div>
      <div data-banks class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"></div>
    </div>`;

  host.querySelector<HTMLFormElement>('[data-new]')!.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const name = String(fd.get('name') ?? '').trim();
    if (!name) return;
    ctx.custom.push(makeCustomBank(uid('cbank'), { name, subject: String(fd.get('subject') ?? ''), exam: String(fd.get('exam') ?? '') }));
    await ctx.saveCustom();
    toastSuccess('Bank created');
    ctx.rerender();
  });

  const target = host.querySelector<HTMLSelectElement>('[data-target]')!;
  const nameInput = host.querySelector<HTMLInputElement>('[data-importname]')!;
  target.addEventListener('change', () => { nameInput.hidden = !!target.value; });
  host.querySelector('[data-import]')!.addEventListener('click', async () => {
    const msg = host.querySelector<HTMLElement>('[data-importmsg]')!;
    const res = parseImport((host.querySelector('[data-paste]') as HTMLTextAreaElement).value);
    const problems = res.errors.length
      ? `<ul class="list-disc pl-5 mt-2 text-[var(--color-muted)]">${res.errors.slice(0, 8).map(x => `<li class="break-words">${esc(x)}</li>`).join('')}${res.errors.length > 8 ? `<li>and ${res.errors.length - 8} more</li>` : ''}</ul>`
      : '';
    if (!res.questions.length) {
      msg.innerHTML = `<p class="text-red-600">Nothing imported.</p>${problems}`;
      return;
    }
    const existing = ctx.custom.find(b => b.id === target.value);
    if (existing) {
      const have = new Set(existing.questions.map(x => x.q.trim()));
      const fresh = res.questions.filter(x => !have.has(x.q.trim()));
      existing.questions.push(...fresh);
      toastSuccess(`Added ${fresh.length} question${fresh.length === 1 ? '' : 's'} to ${existing.name}`);
    } else {
      const name = nameInput.value.trim() || res.name || 'Imported bank';
      ctx.custom.push(makeCustomBank(uid('cbank'), { name, subject: res.subject, exam: res.exam, questions: res.questions }));
      toastSuccess(`Imported ${res.questions.length} question${res.questions.length === 1 ? '' : 's'}`);
    }
    await ctx.saveCustom();
    if (res.errors.length) toastInfo(`${res.errors.length} row${res.errors.length === 1 ? ' was' : 's were'} skipped`);
    ctx.rerender();
  });

  const list = host.querySelector<HTMLElement>('[data-banks]')!;
  if (!ctx.custom.length) {
    list.innerHTML = `<div class="sm:col-span-2 lg:col-span-3">${emptyState('pencil', 'No custom banks yet', 'Create one above or paste questions to import them.')}</div>`;
    icons();
    return;
  }
  list.innerHTML = ctx.custom
    .map(b => `
      <div class="card p-4 flex flex-col gap-3">
        <div class="min-w-0">
          <h3 class="font-semibold text-[var(--color-text)] break-words">${esc(b.name)}</h3>
          <p class="text-xs text-[var(--color-muted)]">${esc(b.exam)} - ${esc(b.subject)} - ${b.questions.length} question${b.questions.length === 1 ? '' : 's'}</p>
        </div>
        <div class="flex flex-wrap gap-2 mt-auto">
          <button class="btn-primary btn-sm" data-act="practice" data-id="${esc(b.id)}" ${b.questions.length ? '' : 'disabled'}>Practise</button>
          <button class="btn-secondary btn-sm" data-act="add" data-id="${esc(b.id)}">Add question</button>
          <button class="btn-secondary btn-sm" data-act="manage" data-id="${esc(b.id)}">Questions</button>
          <button class="btn-secondary btn-sm" data-act="export" data-id="${esc(b.id)}">Export</button>
          <button class="btn-danger btn-sm" data-act="delete" data-id="${esc(b.id)}">Delete</button>
        </div>
      </div>`)
    .join('');
  list.querySelectorAll<HTMLElement>('[data-act]').forEach(btn =>
    btn.addEventListener('click', () => {
      const bank = ctx.custom.find(b => b.id === btn.dataset.id);
      if (!bank) return;
      const act = btn.dataset.act;
      if (act === 'practice') startBank(ctx, bank);
      else if (act === 'add') addQuestionDialog(ctx, bank);
      else if (act === 'manage') manageDialog(ctx, bank);
      else if (act === 'export') exportDialog(bank);
      else if (act === 'delete') void deleteBank(ctx, bank);
    }),
  );
}

async function deleteBank(ctx: Ctx, bank: Bank): Promise<void> {
  if (!(await confirmDialog(`Delete "${bank.name}" and its progress?`, 'Delete'))) return;
  ctx.custom.splice(ctx.custom.indexOf(bank), 1);
  delete ctx.progress[bank.id];
  await Promise.all([ctx.saveCustom(), ctx.saveProgress()]);
  ctx.rerender();
}

function addQuestionDialog(ctx: Ctx, bank: Bank): void {
  const d = openDialog(`Add question to ${bank.name}`);
  d.body.innerHTML = `
    <form class="space-y-3" data-form>
      <label class="block text-sm text-[var(--color-text)]">Type
        <select name="type" class="${INPUT} mt-1"><option value="choice">Multiple choice</option><option value="fill">Fill in the blank</option><option value="written">Written (self-grade)</option></select>
      </label>
      <label class="block text-sm text-[var(--color-text)]">Question
        <textarea name="q" rows="2" required class="${INPUT} mt-1"></textarea>
      </label>
      <label class="block text-sm text-[var(--color-text)]" data-optwrap>Options (one per line, include the correct one)
        <textarea name="o" rows="4" class="${INPUT} mt-1"></textarea>
      </label>
      <label class="block text-sm text-[var(--color-text)]">Correct answer
        <input name="a" required class="${INPUT} mt-1">
      </label>
      <label class="block text-sm text-[var(--color-text)]">Explanation (optional)
        <input name="explain" class="${INPUT} mt-1">
      </label>
      <p class="text-sm text-red-600" data-err role="alert"></p>
      <div class="flex justify-end gap-2"><button type="button" class="btn-secondary" data-cancel>Close</button><button type="submit" class="btn-primary">Add</button></div>
    </form>`;
  const form = d.body.querySelector<HTMLFormElement>('[data-form]')!;
  const type = form.elements.namedItem('type') as HTMLSelectElement;
  const optWrap = d.body.querySelector<HTMLElement>('[data-optwrap]')!;
  type.addEventListener('change', () => { optWrap.hidden = type.value !== 'choice'; });
  d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const t = String(fd.get('type'));
    const options = t === 'choice' ? String(fd.get('o') ?? '').split('\n').map(s => s.trim()).filter(Boolean) : [];
    const res = normalizeQuestion({ q: fd.get('q'), o: options, a: fd.get('a'), explain: fd.get('explain'), type: t });
    const err = d.body.querySelector<HTMLElement>('[data-err]')!;
    if (!res.question) {
      err.textContent = res.error ?? 'Invalid question';
      return;
    }
    if (t === 'choice' && res.question.type !== 'choice') {
      err.textContent = 'Multiple choice needs at least two different options.';
      return;
    }
    if (bank.questions.some(x => x.q.trim() === res.question!.q)) {
      err.textContent = 'This bank already has that question.';
      return;
    }
    bank.questions.push(res.question);
    await ctx.saveCustom();
    toastSuccess('Question added');
    form.reset();
    optWrap.hidden = false;
    err.textContent = '';
    (form.elements.namedItem('q') as HTMLTextAreaElement).focus();
  });
}

function manageDialog(ctx: Ctx, bank: Bank): void {
  const d = openDialog(`${bank.name} - questions`, { wide: true, onClose: () => ctx.rerender() });
  const draw = (): void => {
    d.body.innerHTML = bank.questions.length
      ? `<ul class="space-y-2 text-sm">${bank.questions
          .map((q, i) => `<li class="flex items-start gap-2 border-b border-[var(--color-border)] pb-2">
            <div class="min-w-0 flex-1"><p class="text-[var(--color-text)] break-words">${esc(q.q)}</p><p class="text-[var(--color-muted)] break-words">${esc(q.a)}</p></div>
            <button class="btn-ghost btn-sm" data-del="${i}" aria-label="Delete question ${i + 1}"><i data-lucide="trash-2" class="w-4 h-4"></i></button></li>`)
          .join('')}</ul>`
      : '<p class="text-sm text-[var(--color-muted)]">No questions yet.</p>';
    icons();
    d.body.querySelectorAll<HTMLElement>('[data-del]').forEach(b =>
      b.addEventListener('click', async () => {
        bank.questions.splice(Number(b.dataset.del), 1);
        await ctx.saveCustom();
        draw();
      }),
    );
  };
  draw();
}

function exportDialog(bank: Bank): void {
  const d = openDialog(`Export ${bank.name}`, { wide: true });
  d.body.innerHTML = `
    <div class="space-y-3">
      <div class="flex gap-2"><button class="btn-primary btn-sm" data-fmt="json">JSON</button><button class="btn-secondary btn-sm" data-fmt="csv">CSV</button></div>
      <textarea readonly rows="12" data-out class="${INPUT} font-mono" aria-label="Exported bank"></textarea>
      <div class="flex gap-2 justify-end"><button class="btn-secondary" data-copy>Copy</button><button class="btn-secondary" data-download>Download</button></div>
    </div>`;
  const out = d.body.querySelector<HTMLTextAreaElement>('[data-out]')!;
  let fmt: 'json' | 'csv' = 'json';
  const draw = (): void => { out.value = fmt === 'json' ? bankToJSON(bank) : bankToCSV(bank); };
  draw();
  d.body.querySelectorAll<HTMLElement>('[data-fmt]').forEach(b =>
    b.addEventListener('click', () => { fmt = b.dataset.fmt as 'json' | 'csv'; draw(); }),
  );
  d.body.querySelector('[data-copy]')!.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(out.value);
      toastSuccess('Copied');
    } catch {
      out.select();
      toastError('Press Ctrl+C to copy the selected text');
    }
  });
  d.body.querySelector('[data-download]')!.addEventListener('click', () => {
    const blob = new Blob([out.value], { type: fmt === 'json' ? 'application/json' : 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${bank.name.replace(/[^\w-]+/g, '_') || 'bank'}.${fmt}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

// ============================================================ progress
export function renderProgress(host: HTMLElement, ctx: Ctx): void {
  const banks = allBanks(ctx).filter(b => ctx.progress[b.id]);
  if (!banks.length) {
    host.innerHTML = emptyState('trending-up', 'No progress yet', 'Finish a practice session in the Banks tab and your results appear here.');
    icons();
    return;
  }
  const attempts = banks.reduce((n, b) => n + ctx.progress[b.id].attempts, 0);
  const correct = banks.reduce((n, b) => n + ctx.progress[b.id].correct, 0);
  const total = banks.reduce((n, b) => n + ctx.progress[b.id].total, 0);
  const acc = total ? Math.round((correct / total) * 100) : 0;
  host.innerHTML = `
    <div class="space-y-4">
      <div class="grid grid-cols-3 gap-3 text-center">
        <div class="card p-3"><div class="text-xl font-semibold text-[var(--color-text)]">${banks.length}</div><div class="text-xs text-[var(--color-muted)]">banks practised</div></div>
        <div class="card p-3"><div class="text-xl font-semibold text-[var(--color-text)]">${attempts}</div><div class="text-xs text-[var(--color-muted)]">sessions</div></div>
        <div class="card p-3"><div class="text-xl font-semibold text-[var(--color-text)]">${acc}%</div><div class="text-xs text-[var(--color-muted)]">accuracy</div></div>
      </div>
      <div class="space-y-3">
        ${banks.map(b => {
          const p = ctx.progress[b.id];
          const s = bankStats(b, p);
          return `<div class="card p-4 space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0"><h3 class="font-medium text-[var(--color-text)] break-words"><span aria-hidden="true">${esc(b.icon)}</span> ${esc(b.name)}</h3>
              <p class="text-xs text-[var(--color-muted)]">${p.attempts} session${p.attempts === 1 ? '' : 's'} - last ${p.lastPct}% - best ${p.bestPct}% - accuracy ${s.accuracy ?? 0}%</p></div>
              <span class="text-lg font-semibold text-[var(--color-text)]">${p.lastPct}%</span>
            </div>
            ${progressBar(s.coverage, `${esc(b.name)} coverage`)}
            <p class="text-xs text-[var(--color-muted)]">${s.seen}/${s.questions} seen - ${s.mastered} mastered - ${s.weak} to review</p>
            <div class="flex flex-wrap gap-2">
              <button class="btn-primary btn-sm" data-go="${esc(b.id)}">Practise</button>
              ${s.weak ? `<button class="btn-secondary btn-sm" data-weak="${esc(b.id)}">Review missed (${s.weak})</button>` : ''}
              <button class="btn-ghost btn-sm" data-reset="${esc(b.id)}">Reset</button>
            </div></div>`;
        }).join('')}
      </div>
    </div>`;
  const byId = (id: string | undefined): Bank | undefined => banks.find(b => b.id === id);
  host.querySelectorAll<HTMLElement>('[data-go]').forEach(b => b.addEventListener('click', () => { const bk = byId(b.dataset.go); if (bk) startBank(ctx, bk); }));
  host.querySelectorAll<HTMLElement>('[data-weak]').forEach(b => b.addEventListener('click', () => {
    const bk = byId(b.dataset.weak);
    if (bk) startBank(ctx, bk, weakQuestions(bk, ctx.progress[bk.id]), ' - missed');
  }));
  host.querySelectorAll<HTMLElement>('[data-reset]').forEach(b => b.addEventListener('click', async () => {
    const bk = byId(b.dataset.reset);
    if (!bk || !(await confirmDialog(`Reset progress for "${bk.name}"?`, 'Reset'))) return;
    delete ctx.progress[bk.id];
    await ctx.saveProgress();
    ctx.rerender();
  }));
}
