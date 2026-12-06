/** Notebook picker: grid of notebooks + create/delete. */
import { router } from '../../core/router.js';
import { esc } from '../../core/util.js';
import { confirmDialog, emptyState, html, icons, openDialog, pageHeader, toastError } from '../../ui/kit.js';
import { notebooks, sources } from './store.js';

function newNotebookDialog(): void {
  const d = openDialog('New notebook');
  d.body.innerHTML = `
    <form class="space-y-4" data-form>
      <label class="block text-sm text-[var(--color-text)]">Name
        <input type="text" name="title" maxlength="80" required placeholder="e.g. Biology chapter 4" class="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" />
      </label>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn-secondary" data-cancel>Cancel</button>
        <button type="submit" class="btn-primary">Create</button>
      </div>
    </form>`;
  d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);
  d.body.querySelector<HTMLFormElement>('[data-form]')!.addEventListener('submit', async e => {
    e.preventDefault();
    const title = new FormData(e.currentTarget as HTMLFormElement).get('title') as string;
    try {
      const nb = await notebooks.create(title);
      d.close();
      router.navigate('notebooks', { nb: nb.id });
    } catch {
      toastError('Could not create the notebook');
    }
  });
}

export function listView(): HTMLElement {
  const root = html(`<div class="space-y-4">
    ${pageHeader('Notebooks', 'Chat with your own sources. Every answer cites the passages it came from.', '<button type="button" class="btn-primary" data-new><i data-lucide="plus" class="w-4 h-4"></i>New notebook</button>')}
    <div data-grid></div>
  </div>`);
  const grid = root.querySelector<HTMLElement>('[data-grid]')!;

  async function render(): Promise<void> {
    const list = await notebooks.list();
    if (!list.length) {
      grid.innerHTML = emptyState(
        'notebook-pen',
        'No notebooks yet',
        'Create a notebook, add PDFs, notes or web pages, then ask questions and get answers with citations.',
        '<button type="button" class="btn-primary" data-new><i data-lucide="plus" class="w-4 h-4"></i>Create your first notebook</button>',
      );
      icons();
      return;
    }
    const counts = await Promise.all(list.map(async nb => (await sources.list(nb.id)).length));
    grid.innerHTML = `<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${list
      .map(
        (nb, i) => `
      <div class="card p-4 flex items-start gap-3">
        <button type="button" class="flex-1 min-w-0 text-left" data-open="${esc(nb.id)}">
          <div class="font-semibold text-[var(--color-text)] truncate">${esc(nb.title)}</div>
          <div class="text-xs text-[var(--color-muted)] mt-1">${counts[i]} source${counts[i] === 1 ? '' : 's'} · ${esc(new Date(nb.updatedAt).toLocaleDateString())}</div>
        </button>
        <button type="button" class="p-2 rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-border)]" data-delete="${esc(nb.id)}" aria-label="Delete notebook ${esc(nb.title)}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>`,
      )
      .join('')}</div>`;
    icons();
  }

  root.addEventListener('click', async e => {
    const el = e.target as HTMLElement;
    if (el.closest('[data-new]')) return newNotebookDialog();
    const open = el.closest<HTMLElement>('[data-open]');
    if (open) return router.navigate('notebooks', { nb: open.dataset.open! });
    const del = el.closest<HTMLElement>('[data-delete]');
    if (del) {
      const nb = await notebooks.get(del.dataset.delete!);
      if (nb && (await confirmDialog(`Delete "${nb.title}" and all its sources and chat? This cannot be undone.`, 'Delete'))) {
        await notebooks.remove(nb.id);
        await render();
      }
    }
  });

  void render();
  icons();
  return root;
}
