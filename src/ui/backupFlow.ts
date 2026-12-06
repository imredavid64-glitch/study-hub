/** Shared UI flows for full backup / restore, used by Settings and the Export page. */
import { backupFilename, createBackupJson, describeCounts, downloadText, inspectBackup, restoreBackup } from '../core/backup.js';
import { confirmDialog } from './kit.js';
import { toastError, toastInfo, toastSuccess } from './components/Toast.js';

export async function downloadFullBackup(): Promise<void> {
  try {
    const json = await createBackupJson();
    downloadText(backupFilename(), json);
    const mb = (json.length / 1_048_576).toFixed(json.length > 1_048_576 ? 1 : 2);
    toastSuccess(`Backup saved (${mb} MB) — includes notebooks, study sets, mastery, images and your other study data.`);
  } catch (e) {
    toastError(`Backup failed: ${e instanceof Error ? e.message : 'unknown error'}`);
  }
}

/** Validate → confirm → restore → reload. Returns true if data was restored. */
export async function restoreFromFile(file: File): Promise<boolean> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    toastError('Could not read that file');
    return false;
  }
  const info = inspectBackup(text);
  if (info.kind === 'invalid') {
    toastError(info.error ?? 'Not a Study Hub backup file');
    return false;
  }
  const when = info.exportedAt ? ` from ${new Date(info.exportedAt).toLocaleString()}` : '';
  const what = describeCounts(info.counts) || 'no data';
  const scope =
    info.kind === 'legacy'
      ? 'This is an older export that only contains goals, tasks, notes and flashcards — notebooks, study sets and mastery are not in it.'
      : 'Notebooks, study sets, mastery and images in the backup will replace the ones on this device.';
  const ok = await confirmDialog(`Restore backup${when}? It contains ${what}. ${scope} This replaces your current data.`, 'Restore');
  if (!ok) return false;

  const res = await restoreBackup(text, { mode: 'replace' });
  if (!res.ok) {
    toastError(res.error ?? 'Restore failed');
    return false;
  }
  toastSuccess('Backup restored — reloading…');
  toastInfo('Reloading so every page picks up the restored data.');
  setTimeout(() => location.reload(), 900);
  return true;
}
