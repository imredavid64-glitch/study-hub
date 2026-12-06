/**
 * Notebooks — NotebookLM-style, source-grounded study chat. Add your own
 * material (paste, files, PDFs, web pages), then ask questions; answers cite
 * the exact passages they came from. Local-first: sources live in IndexedDB.
 */
import { router } from '../../core/router.js';
import { html } from '../../ui/kit.js';
import { listView } from './list.js';
import { notebookView } from './view.js';

export function notebooksFeature(): HTMLElement {
  const root = html(`<section id="notebooks-feature" class="h-full"></section>`);
  const id = router.getCurrentParams().nb;
  root.appendChild(id ? notebookView(id) : listView());
  return root;
}
