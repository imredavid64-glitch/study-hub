/**
 * Editable trial data table with record/delete/CSV export.
 * Pure DOM, accessible, keyboard friendly.
 */

import { esc } from '../../core/util.js';
import { icons } from '../../ui/kit.js';

export interface TrialRow {
  id: string;
  data: Record<string, number | string | boolean>;
}

export interface TableCallbacks {
  onRecord: (row: TrialRow) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onExportCSV: () => void;
}

export interface TrialTableAPI extends HTMLElement {
  addRow(row: TrialRow): void;
  removeRow(id: string): void;
  clear(): void;
  setRows(rows: TrialRow[]): void;
}

export function createTrialTable(
  columns: { id: string; label: string; unit?: string }[],
  callbacks: TableCallbacks
): TrialTableAPI {
  const root = document.createElement('section');
  root.className = 'space-y-3';
  root.innerHTML = `
    <div class="flex items-center justify-between">
      <h3 class="font-semibold text-[var(--color-text)]">Recorded Trials</h3>
      <div class="flex items-center gap-2">
        <button type="button" data-export class="btn-secondary btn-sm"><i data-lucide="download" class="w-4 h-4 mr-1"></i>Export CSV</button>
        <button type="button" data-clear class="btn-ghost btn-sm text-[var(--color-danger)]"><i data-lucide="trash-2" class="w-4 h-4 mr-1"></i>Clear All</button>
      </div>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full text-sm" role="grid">
        <thead>
          <tr class="text-left text-[var(--color-muted)] border-b border-[var(--color-border)]">
            ${columns.map(c => `<th class="p-2 font-medium">${esc(c.label)}${c.unit ? ` <span class="text-xs">(${esc(c.unit)})</span>` : ''}</th>`).join('')}
            <th class="p-2 font-medium w-20">Actions</th>
          </tr>
        </thead>
        <tbody data-body class="divide-y divide-[var(--color-border)]"></tbody>
      </table>
    </div>
    <p id="empty-msg" class="text-sm text-[var(--color-muted)] text-center py-4 hidden">No trials recorded yet. Run a simulation and click <strong>Record Trial</strong>.</p>
  `;

  const tbody = root.querySelector<HTMLElement>('[data-body]')!;
  const emptyMsg = root.querySelector('#empty-msg')!;
  const exportBtn = root.querySelector<HTMLButtonElement>('[data-export]')!;
  const clearBtn = root.querySelector<HTMLButtonElement>('[data-clear]')!;

  exportBtn.addEventListener('click', callbacks.onExportCSV);
  clearBtn.addEventListener('click', () => {
    if (confirm('Delete all recorded trials?')) callbacks.onClear();
  });

  function renderRow(row: TrialRow): string {
    return `
      <tr data-id="${esc(row.id)}">
        ${columns.map(c => {
          const val = row.data[c.id];
          const display = typeof val === 'number' ? val.toFixed(3) : String(val ?? '');
          return `<td class="p-2 font-mono text-[var(--color-text)]">${esc(display)}</td>`;
        }).join('')}
        <td class="p-2">
          <button type="button" data-delete class="btn-ghost btn-sm p-1 text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10" aria-label="Delete trial"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </td>
      </tr>
    `;
  }

  function updateEmpty(): void {
    emptyMsg.classList.toggle('hidden', tbody.children.length > 0);
  }

  function attachRowEvents(rowEl: HTMLTableRowElement): void {
    rowEl.querySelector('[data-delete]')!.addEventListener('click', () => {
      callbacks.onDelete(rowEl.dataset.id!);
    });
  }

  return Object.assign(root, {
    addRow(row: TrialRow) {
      const tr = document.createElement('tr');
      tr.dataset.id = row.id;
      tr.innerHTML = renderRow(row).replace(/^<tr[^>]*>/, '').replace(/<\/tr>$/, '');
      tbody.appendChild(tr);
      attachRowEvents(tr);
      icons();
      updateEmpty();
    },
    removeRow(id: string) {
      const row = tbody.querySelector(`[data-id="${esc(id)}"]`);
      row?.remove();
      updateEmpty();
    },
    clear() {
      tbody.innerHTML = '';
      updateEmpty();
    },
    setRows(rows: TrialRow[]) {
      tbody.innerHTML = rows.map(renderRow).join('');
      tbody.querySelectorAll<HTMLTableRowElement>('tr').forEach(attachRowEvents);
      icons();
      updateEmpty();
    },
  });
}
