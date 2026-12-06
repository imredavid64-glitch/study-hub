import { state } from '../../core/state.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { toastSuccess, toastError } from '../../ui/components/Toast.js';
import { esc } from '../../core/util.js';
import { createIcons } from '../../ui/icons.js';
import { clearAllCollections, describeCounts, inspectBackup, restoreBackup } from '../../core/backup.js';
import { downloadFullBackup } from '../../ui/backupFlow.js';

export function exportFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in max-w-2xl';
  container.id = 'export-feature';

  container.innerHTML = `
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-[var(--color-text)]">Data Export & Import</h1>
        <p class="text-[var(--color-muted)]">Backup your study data or move it between devices</p>
      </div>
    </div>

    <div id="export-tabs"></div>
    <div id="export-panel"></div>
    <div id="import-panel" class="hidden"></div>
    <div id="backup-panel" class="hidden"></div>
  `;

  const exportTabs = container.querySelector('#export-tabs') as HTMLDivElement;
  const exportPanel = container.querySelector('#export-panel') as HTMLDivElement;
  const importPanel = container.querySelector('#import-panel') as HTMLDivElement;
  const backupPanel = container.querySelector('#backup-panel') as HTMLDivElement;

  function render(): void {
    const tabsEl = Tabs({
      tabs: [
        { id: 'export', label: 'Export Data', icon: 'download' },
        { id: 'import', label: 'Import Data', icon: 'upload' },
        { id: 'backup', label: 'Backup & Restore', icon: 'database' },
      ],
      activeTab: 'export',
      onChange: switchPanel,
      variant: 'pills',
    });
    exportTabs.innerHTML = '';
    exportTabs.appendChild(tabsEl);

    renderExportPanel();
    renderImportPanel();
    renderBackupPanel();
    createIcons();
  }

  function switchPanel(tab: string): void {
    exportPanel.classList.toggle('hidden', tab !== 'export');
    importPanel.classList.toggle('hidden', tab !== 'import');
    backupPanel.classList.toggle('hidden', tab !== 'backup');
    if (tab === 'export') renderExportPanel();
    if (tab === 'import') renderImportPanel();
    if (tab === 'backup') renderBackupPanel();
  }

  function renderExportPanel(): void {
    const data = state.exportData();
    const sizeKB = (data.length / 1024).toFixed(1);

    exportPanel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Export All Data</div>
          <div class="card-description">Download a JSON file with all your study data</div>
        </div>
        <div class="card-content space-y-4">
          <div class="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
            <div class="flex justify-between items-center mb-3">
              <span class="text-sm font-medium text-[var(--color-text)]">Settings &amp; study records size</span>
              <span class="text-sm text-[var(--color-muted)] font-mono">${sizeKB} KB</span>
            </div>
            <div class="flex justify-between items-center">
              <span class="text-sm font-medium text-[var(--color-text)]">Includes</span>
              <span class="text-xs text-[var(--color-muted)] text-right">Everything: goals, tasks, notes, flashcards, study sets, mastery, notebooks, images, workspace</span>
            </div>
          </div>
          <div class="flex gap-3">
            <button id="download-export" class="btn-primary flex-1" data-lucide="download">Download Full Backup</button>
            <button id="copy-export" class="btn-secondary flex-1" data-lucide="clipboard">Copy Records JSON</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Export Format Options</div>
        </div>
        <div class="card-content space-y-3">
          <div class="flex items-center justify-between p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)]">
            <div>
              <div class="font-medium text-[var(--color-text)]">JSON (Full Backup)</div>
              <div class="text-xs text-[var(--color-muted)]">Complete data including all study records</div>
            </div>
            <span class="text-xs text-[var(--color-accent)] font-mono">Recommended</span>
          </div>
          <div class="flex items-center justify-between p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)]">
            <div>
              <div class="font-medium text-[var(--color-text)]">CSV (Tasks & Sessions)</div>
              <div class="text-xs text-[var(--color-muted)]">Spreadsheet-compatible export of tasks and study sessions</div>
            </div>
            <button id="export-csv" class="text-[var(--color-accent)] text-xs hover:underline">Export CSV</button>
          </div>
        </div>
      </div>
    `;

    exportPanel.querySelector('#download-export')?.addEventListener('click', () => {
      void downloadFullBackup();
    });

    exportPanel.querySelector('#copy-export')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(data);
        toastSuccess('Records copied (notebooks, study sets and images are only in the full backup)');
      } catch {
        toastError('Failed to copy to clipboard');
      }
    });

    // CSV export for tasks and sessions
    exportPanel.querySelector('#export-csv')?.addEventListener('click', () => {
      const { tasks, sessions } = state.getState();

      const buildCsv = (headers: string[], rows: unknown[][]) => {
        const escape = (v: unknown) => {
          const s = String(v);
          return s.includes('"') || s.includes(',') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
        };
        return [headers.join(','), ...rows.map(r => r.map(escape).join(','))].join('\n');
      };

      const taskCsv = buildCsv(
        ['id', 'title', 'subject', 'estimatedMinutes', 'status', 'priority', 'tags'],
        tasks.map(t => [
          t.id,
          t.title,
          t.subject,
          t.estimatedMinutes,
          t.status,
          t.priority,
          (t.tags || []).join(';'),
        ])
      );
      const sessionCsv = buildCsv(
        ['id', 'taskId', 'subject', 'minutes', 'completedAt'],
        sessions.map(s => [s.id, s.taskId ?? '', s.subject, s.actualMinutes, s.endedAt ?? s.startedAt])
      );
      const csv = `---TASKS---\n${taskCsv}\n\n---SESSIONS---\n${sessionCsv}\n`;
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `study-hub-export-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toastSuccess('Tasks & sessions exported as CSV');
    });
  }

  function renderImportPanel(): void {
    importPanel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Import Data</div>
          <div class="card-description">Restore from a Study Hub backup (full backups and older exports both work)</div>
        </div>
        <div class="card-content space-y-4">
          <div class="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
            <div class="text-sm text-[var(--color-muted)] mb-4">
              ⚠️ Importing will <strong>replace</strong> all your current data. Make sure you've exported a backup first.
            </div>
            <input type="file" id="import-file-input" accept=".json" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
          </div>
          <div id="import-preview" class="space-y-3"></div>
          <div id="import-actions" class="hidden flex gap-3">
            <button id="confirm-import" class="btn-primary flex-1" data-lucide="check-circle">Confirm Import</button>
            <button id="cancel-import" class="btn-ghost flex-1" data-lucide="x">Cancel</button>
          </div>
        </div>
      </div>
    `;

    const fileInput = importPanel.querySelector('#import-file-input') as HTMLInputElement;
    const preview = importPanel.querySelector('#import-preview') as HTMLDivElement;
    const actions = importPanel.querySelector('#import-actions') as HTMLDivElement;

    let importData: string | null = null;

    fileInput?.addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (ev) => {
        importData = ev.target?.result as string;
        const info = inspectBackup(importData);
        if (info.kind !== 'invalid') {
          preview.innerHTML = `
            <div class="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] space-y-3">
              <div class="flex justify-between items-center gap-3">
                <span class="font-medium text-[var(--color-text)]">File:</span>
                <span class="text-sm text-[var(--color-muted)] truncate max-w-xs">${esc(file.name)}</span>
              </div>
              <div class="flex justify-between items-center gap-3">
                <span class="font-medium text-[var(--color-text)]">Type:</span>
                <span class="text-sm text-[var(--color-muted)]">${info.kind === 'full' ? 'Full backup' : 'Older export (records only — no notebooks, sets or images)'}</span>
              </div>
              <div class="flex justify-between items-center gap-3">
                <span class="font-medium text-[var(--color-text)]">Contains:</span>
                <span class="text-sm text-[var(--color-muted)] text-right">${esc(describeCounts(info.counts) || 'nothing')}</span>
              </div>
              <p class="text-xs text-[var(--color-muted)]">Restoring replaces the matching data on this device.</p>
            </div>
          `;
          actions.classList.remove('hidden');
        } else {
          preview.innerHTML = `<div class="p-4 rounded-xl border border-[var(--color-danger)] bg-[var(--color-danger)]/10 text-[var(--color-danger)]">${esc(info.error ?? 'Not a Study Hub backup file')}</div>`;
          actions.classList.add('hidden');
          importData = null;
        }
      };
      reader.readAsText(file);
    });

    importPanel.querySelector('#confirm-import')?.addEventListener('click', async () => {
      if (!importData) return;
      const result = await restoreBackup(importData, { mode: 'replace' });
      if (result.ok) {
        toastSuccess('Data restored — reloading…');
        setTimeout(() => location.reload(), 900);
        fileInput.value = '';
        preview.innerHTML = '';
        actions.classList.add('hidden');
        importData = null;
      } else {
        toastError(result.error || 'Restore failed');
      }
    });

    importPanel.querySelector('#cancel-import')?.addEventListener('click', () => {
      fileInput.value = '';
      preview.innerHTML = '';
      actions.classList.add('hidden');
      importData = null;
    });
  }

  function renderBackupPanel(): void {
        backupPanel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Automatic Backup</div>
          <div class="card-description">Your data is saved to localStorage every 5 seconds</div>
        </div>
        <div class="card-content space-y-4">
          <div class="flex items-center justify-between p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
            <div>
              <div class="font-medium text-[var(--color-text)]">Auto-save</div>
              <div class="text-xs text-[var(--color-muted)]">Every 5 seconds to browser storage</div>
            </div>
            <span class="text-xs text-[var(--color-success)] font-mono">Active</span>
          </div>
          <div class="flex items-center justify-between p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
            <div>
              <div class="font-medium text-[var(--color-text)]">Cloud Sync</div>
              <div class="text-xs text-[var(--color-muted)]">Syncing between devices needs a server account, which Study Hub doesn't have</div>
            </div>
            <span class="text-xs font-mono">Not available</span>
          </div>
          <div class="flex items-center justify-between p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
            <div>
              <div class="font-medium text-[var(--color-text)]">Move to another device</div>
              <div class="text-xs text-[var(--color-muted)]">Download a full backup, then restore it on the other device</div>
            </div>
            <button id="backup-now-btn" class="btn-primary btn-sm px-4 py-2" data-lucide="download">Back up now</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Danger Zone</div>
          <div class="card-description">Permanently delete all your study data</div>
        </div>
        <div class="card-content space-y-3">
          <div class="p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-danger)]/10">
            <div class="text-sm text-[var(--color-danger)] mb-3">
              ⚠️ This action cannot be undone. Export your data first if you want to keep a backup.
            </div>
            <button id="delete-all-data" class="btn-danger w-full" data-lucide="trash-2">Delete All Data</button>
          </div>
        </div>
      </div>
    `;

    backupPanel.querySelector('#backup-now-btn')?.addEventListener('click', () => {
      void downloadFullBackup();
    });

    backupPanel.querySelector('#delete-all-data')?.addEventListener('click', () => {
      if (!confirm('Are you sure? This will permanently delete all your study data and cannot be undone.')) return;
      if (!confirm('This action is irreversible. All goals, tasks, notes, flashcards, and progress will be lost.')) return;
      state.reset();
      void clearAllCollections().finally(() => toastSuccess('All data deleted'));
    });
  }

  render();
  return container;
}
