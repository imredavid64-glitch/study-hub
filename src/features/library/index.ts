/**
 * Library Feature — the content hub for Study Hub.
 * Exports libraryFeature() which handles routing to home, editor, and import dialog.
 */
import { library } from '../../core/library.js';
import { router } from '../../core/router.js';
import { html, icons } from '../../ui/kit.js';
import { homeView } from './home.js';
import { editorView } from './editor.js';
import { importDialog } from './importDialog.js';

let currentUnsubscribe: (() => void) | null = null;

export function libraryFeature(): HTMLElement {
  const root = html(`<section id="library-feature" class="h-full"></section>`);

  // Check route params for deep-linking
  const params = router.getCurrentParams();
  const setId = params.set;

  // Clean up previous subscription
  currentUnsubscribe?.();

  // Render appropriate view based on route
  if (setId === 'new' || (setId && setId !== 'new')) {
    // Editor view for creating/editing a set
    editorView(setId).then(view => {
      root.innerHTML = '';
      root.appendChild(view);
      icons();
    });
  } else if (params.import === '1') {
    // Import dialog
    importDialog();
    // After import dialog closes, navigate back to home
    root.innerHTML = '';
    root.appendChild(homeView());
  } else {
    // Home view - grid/list of sets
    root.appendChild(homeView());
  }

  // Subscribe to library changes for auto-refresh
  currentUnsubscribe = library.subscribe(() => {
    // Only auto-refresh if we're on the home view
    if (!router.getCurrentParams().set && document.getElementById('library-home')) {
      // The home view's own subscription will handle it
    }
  });

  return root;
}

// Re-export for other modules that might need to open the import dialog
export { importDialog } from './importDialog.js';
export { editorView } from './editor.js';