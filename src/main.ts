import { generateCSSVariables, applyTheme, applyDensity, applyDarkMode, applyFontSize, applyReducedMotion, applyHighContrast, applyDyslexiaFont, applyReadingTint } from './ui/theme.js';
import { AppShell } from './ui/layout/AppShell.js';
import { router } from './core/router.js';
import { state } from './core/state.js';
import { TABS, TabId } from './core/config.js';
import { todayFeature } from './features/today/index.js';
import { planFeature } from './features/plan/index.js';
import { learnFeature } from './features/learn/index.js';
import { notesFeature } from './features/notes/index.js';
import { analyticsFeature } from './features/analytics/index.js';
import { aiLabFeature } from './features/ai-lab/index.js';
import { settingsFeature } from './features/settings/index.js';
import { onboardingFeature } from './features/onboarding/index.js';
import { socialFeature } from './features/social/index.js';
import { groupsFeature } from './features/groups/index.js';
import { exportFeature } from './features/export/index.js';
import { createIcons } from 'lucide';
import { ErrorBoundary } from './ui/components/NewComponents.js';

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

function renderFeature(tabId: TabId): void {
  mainContent.innerHTML = '';
  let feature: HTMLElement;

  switch (tabId) {
    case 'today':
      feature = todayFeature();
      break;
    case 'plan':
      feature = planFeature();
      break;
    case 'learn':
      feature = learnFeature();
      break;
    case 'notes':
      feature = notesFeature();
      break;
    case 'analytics':
      feature = analyticsFeature();
      break;
    case 'ai-lab':
      feature = aiLabFeature();
      break;
    case 'social':
      feature = socialFeature();
      break;
    case 'groups':
      feature = groupsFeature();
      break;
    case 'export':
      feature = exportFeature();
      break;
    case 'settings':
      feature = settingsFeature();
      break;
    default:
      feature = todayFeature();
  }

  const wrapped = ErrorBoundary({ children: feature });
  mainContent.appendChild(wrapped);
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
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault();
    console.log('Open command palette');
  }
  if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
    e.preventDefault();
    const index = parseInt(e.key, 10) - 1;
    const tab = TABS[index];
    if (tab) router.navigate(tab.id);
  }
});

console.log('Study Hub v2 initialized');