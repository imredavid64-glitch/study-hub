import './ui/styles.css';
import { generateCSSVariables, applyTheme, applyDensity, applyDarkMode, applyFontSize, applyReducedMotion, applyHighContrast, applyDyslexiaFont, applyReadingTint } from './ui/theme.js';
import { AppShell } from './ui/layout/AppShell.js';
import { router } from './core/router.js';
import { state } from './core/state.js';
import { TABS, TabId } from './core/config.js';
import { createIcons } from './ui/icons.js';
import { onboardingFeature } from './features/onboarding/index.js';
import { library } from './core/library.js';
import { ErrorBoundary } from './ui/components/NewComponents.js';
import { isHelpShortcut, openShortcutsHelp } from './ui/shortcutsHelp.js';
import { initPwa } from './core/pwa.js';

// Capture the PWA install prompt early so Settings (lazy-loaded) can offer "Install app"
initPwa();

// Register service worker for PWA offline support
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(registration => {
    if (registration.waiting) {
      registration.waiting.postMessage('SKIP_WAITING');
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    window.dispatchEvent(new Event('sw-controllerchange'));
  });
}

document.head.insertAdjacentHTML('beforeend', `<style>${generateCSSVariables()}</style>`);

// Skip to main content link for keyboard / screen reader users
const skipLink = document.createElement('a');
skipLink.href = '#main-content';
skipLink.className = 'sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-[var(--color-accent)] focus:text-white focus:rounded focus:outline-none focus:font-semibold';
skipLink.textContent = 'Skip to main content';
document.body.insertAdjacentElement('afterbegin', skipLink);

const app = document.getElementById('app')!;
const shell = AppShell();
app.appendChild(shell);

// Set document language from user settings
function updateDocumentLang(): void {
  const lang = state.getState().settings.language;
  document.documentElement.lang = lang;
}
updateDocumentLang();
state.subscribe(() => {
  updateDocumentLang();
});

const mainContent = document.getElementById('main-content')!;

type FeatureLoader = () => Promise<HTMLElement>;

/** Every tab is code-split: its module is only fetched when first visited. */
const FEATURES: Record<string, FeatureLoader> = {
  today: async () => (await import('./features/today/index.js')).todayFeature(),
  plan: async () => (await import('./features/plan/index.js')).planFeature(),
  learn: async () => (await import('./features/learn/index.js')).learnFeature(),
  library: async () => (await import('./features/library/index.js')).libraryFeature(),
  mastery: async () => (await import('./features/mastery/index.js')).masteryFeature(),
  arcade: async () => (await import('./features/arcade/index.js')).arcadeFeature(),
  path: async () => (await import('./features/path/index.js')).pathFeature(),
  code: async () => (await import('./features/code/index.js')).codeFeature(),
  lab: async () => (await import('./features/lab/index.js')).labFeature(),
  video: async () => (await import('./features/video/index.js')).videoFeature(),
  speak: async () => (await import('./features/speak/index.js')).speakFeature(),
  notes: async () => (await import('./features/notes/index.js')).notesFeature(),
  notebooks: async () => (await import('./features/notebooks/index.js')).notebooksFeature(),
  workspace: async () => (await import('./features/workspace/index.js')).workspaceFeature(),
  analytics: async () => (await import('./features/analytics/index.js')).analyticsFeature(),
  'ai-lab': async () => (await import('./features/ai-lab/index.js')).aiLabFeature(),
  social: async () => (await import('./features/social/index.js')).socialFeature(),
  groups: async () => (await import('./features/groups/index.js')).groupsFeature(),
  export: async () => (await import('./features/export/index.js')).exportFeature(),
  coursework: async () => (await import('./features/coursework/index.js')).courseworkFeature(),
  warmup: async () => (await import('./features/warmup/index.js')).warmupFeature(),
  qbank: async () => (await import('./features/qbank/index.js')).qbankFeature(),
  coach: async () => (await import('./features/coach/index.js')).coachFeature(),
  settings: async () => (await import('./features/settings/index.js')).settingsFeature(),
};

let renderToken = 0;

async function renderFeature(tabId: TabId): Promise<void> {
  // The router fires on window "load"; don't let it replace the onboarding wizard mid-step.
  const { onboardingStep, user } = state.getState();
  if (onboardingStep < 3 && !user) return;
  const token = ++renderToken;
  const load = FEATURES[tabId] ?? FEATURES.today;
  let feature: HTMLElement;
  try {
    feature = await load();
  } catch (err) {
    console.error(`Failed to load "${tabId}"`, err);
    feature = document.createElement('div');
    feature.className = 'card p-6';
    feature.textContent = 'This section failed to load. Check your connection and reload the page.';
  }
  // A faster navigation may have superseded this one while the chunk loaded.
  if (token !== renderToken) return;
  mainContent.innerHTML = '';
  mainContent.appendChild(ErrorBoundary({ children: feature }));
  createIcons();
}

TABS.forEach(tab => {
  router.addRoute(tab.id, () => renderFeature(tab.id as TabId), tab.id as TabId);
});

router.addBeforeHook(async (tab) => {
  const { onboardingStep, user } = state.getState();
  if (onboardingStep < 3 && tab !== 'today' && !user) {
    router.navigate('today');
    return false;
  }
  return true;
});

router.addAfterHook((tab) => {
  state.setCurrentTab(tab as TabId);
  createIcons();
});

void library.ensureSeed();

const savedTheme = state.getState().settings.theme;
applyTheme(savedTheme);
applyDensity(state.getState().settings.density);
applyDarkMode(state.getState().settings.darkMode);
applyFontSize(state.getState().settings.fontSize);
applyReducedMotion(state.getState().settings.reducedMotion);
applyHighContrast(state.getState().settings.highContrast);
applyDyslexiaFont(state.getState().settings.dyslexiaFont);
applyReadingTint(state.getState().settings.readingTint);

const { onboardingStep, user } = state.getState();
if (onboardingStep < 3 && !user) {
  const onboarding = onboardingFeature();
  mainContent.appendChild(onboarding);
} else {
  const initialTab = state.getState().currentTab;
  renderFeature(initialTab);
}

document.addEventListener('keydown', (e) => {
  if (isHelpShortcut(e)) {
    e.preventDefault();
    openShortcutsHelp();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
    e.preventDefault();
    const index = parseInt(e.key, 10) - 1;
    const tab = TABS[index];
    if (tab) router.navigate(tab.id);
  }
});

console.log('Study Hub v2 initialized');