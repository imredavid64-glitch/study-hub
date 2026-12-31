/** Shared "Export as Anki .apkg" action for the library home and set editor. */
import type { StudySet } from '../../core/library.js';
import { toastSuccess, toastError, toastInfo } from '../../ui/kit.js';

export async function exportAnki(set: StudySet): Promise<void> {
  try {
    const { exportApkgSet } = await import('../../core/ankiRuntime.js');
    const res = await exportApkgSet(set);
    if (!res.exported) {
      toastError('Nothing to export: every card is missing a front or back');
      return;
    }
    const blob = new Blob([res.bytes as BlobPart], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${set.title.replace(/[^a-z0-9_-]/gi, '_').slice(0, 100) || 'study-set'}.apkg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toastSuccess(`Exported ${res.exported} card${res.exported === 1 ? '' : 's'} for Anki`);
    if (res.skippedImages) toastInfo(`${res.skippedImages} image card${res.skippedImages === 1 ? '' : 's'} exported without their picture`);
  } catch (err) {
    toastError(err instanceof Error ? `Anki export failed: ${err.message}` : 'Anki export failed');
  }
}
