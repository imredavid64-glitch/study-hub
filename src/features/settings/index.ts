import { state } from '../../core/state.js';
import { router } from '../../core/router.js';
import { Input, Select, Textarea } from '../../ui/components/Input.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { Avatar } from '../../ui/components/Avatar.js';
import { THEMES, DENSITIES } from '../../core/config.js';
import { toastSuccess } from '../../ui/components/Toast.js';
import { questionBank } from '../../services/questionBank.js';
import { clearAllCollections } from '../../core/backup.js';
import { downloadFullBackup, restoreFromFile } from '../../ui/backupFlow.js';
import {
  currentInstallState,
  currentOfflineStatus,
  currentPlatform,
  installInstructions,
  promptInstall,
  subscribePwa,
} from '../../core/pwa.js';

export function settingsFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in max-w-3xl';
  container.id = 'settings-feature';

  container.innerHTML = `
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-[var(--color-text)]">Settings</h1>
        <p class="text-[var(--color-muted)]">Customize your Study Hub experience</p>
      </div>
    </div>

    <div id="settings-tabs"></div>
    <div id="profile-panel"></div>
    <div id="appearance-panel" class="hidden"></div>
    <div id="study-panel" class="hidden"></div>
    <div id="ai-panel" class="hidden"></div>
    <div id="data-panel" class="hidden"></div>
    <div id="install-panel" class="hidden"></div>
    <div id="about-panel" class="hidden"></div>
  `;

  const tabsEl = container.querySelector('#settings-tabs') as HTMLDivElement;
  const panels = {
    profile: container.querySelector('#profile-panel') as HTMLDivElement,
    appearance: container.querySelector('#appearance-panel') as HTMLDivElement,
    study: container.querySelector('#study-panel') as HTMLDivElement,
    ai: container.querySelector('#ai-panel') as HTMLDivElement,
    data: container.querySelector('#data-panel') as HTMLDivElement,
    install: container.querySelector('#install-panel') as HTMLDivElement,
    about: container.querySelector('#about-panel') as HTMLDivElement,
  };

  function render(): void {
    const tabs = Tabs({
      tabs: [
        { id: 'profile', label: 'Profile', icon: 'user' },
        { id: 'appearance', label: 'Appearance', icon: 'palette' },
        { id: 'study', label: 'Study', icon: 'timer' },
        { id: 'ai', label: 'AI', icon: 'cpu' },
        { id: 'data', label: 'Data & Backup', icon: 'database' },
        { id: 'install', label: 'Install & backup', icon: 'download' },
        { id: 'about', label: 'About', icon: 'info' },
      ],
      activeTab: 'profile',
      onChange: switchPanel,
      variant: 'underline',
    });
    tabsEl.innerHTML = '';
    tabsEl.appendChild(tabs);

    renderProfilePanel();
    renderAppearancePanel();
    renderStudyPanel();
    renderAIPanel();
    renderDataPanel();
    renderInstallPanel();
    renderAboutPanel();
  }

  function switchPanel(tab: string): void {
    Object.entries(panels).forEach(([key, panel]) => {
      panel.classList.toggle('hidden', key !== tab);
    });
  }

  function renderProfilePanel(): void {
    const { user } = state.getState();
    panels.profile.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Profile</div>
          <div class="card-description">Your academic identity</div>
        </div>
        <div class="card-content">
          <div class="flex items-center gap-4 mb-6">
            ${Avatar({ name: user?.name || 'Scholar', size: 'xl' }).outerHTML}
            <button id="change-avatar" class="btn-secondary btn-sm">Change Photo</button>
          </div>
          <form id="profile-form" class="space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              ${Input({ label: 'Name', value: user?.name || '', required: true, id: 'profile-name' })}
              ${Input({ label: 'Major / Program', value: user?.major || '', placeholder: 'Computer Science', id: 'profile-major' })}
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              ${Input({ label: 'Weekly Target (hrs)', type: 'number', min: '1', max: '100', value: String(user?.weeklyTargetHours || 20), id: 'profile-weekly' })}
              ${Input({ label: 'Target GPA', type: 'number', min: '0', max: '4', step: '0.1', value: String(user?.targetGpa || 3.8), id: 'profile-gpa' })}
              ${Select({ label: 'Learning Style', options: [
                { value: 'mixed', label: 'Mixed' },
                { value: 'visual', label: 'Visual' },
                { value: 'auditory', label: 'Auditory' },
                { value: 'kinesthetic', label: 'Kinesthetic' },
                { value: 'reading', label: 'Reading/Writing' }
              ], value: user?.learningStyle || 'mixed', id: 'profile-learning' })}
            </div>
            ${Textarea({ label: 'Interests', placeholder: 'What subjects excite you?', value: user?.interests || '', rows: 3, id: 'profile-interests' })}
            ${Textarea({ label: 'Challenges', placeholder: 'What do you struggle with?', value: user?.difficulties || '', rows: 3, id: 'profile-difficulties' })}
            ${Textarea({ label: 'Goals', placeholder: 'What do you want to achieve?', value: user?.goals || '', rows: 3, id: 'profile-goals' })}
            <div class="flex justify-end">
              <button type="submit" class="btn-primary" data-lucide="save">Save Profile</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const form = panels.profile.querySelector('#profile-form') as HTMLFormElement;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const updates = {
        name: (form.querySelector('#profile-name') as HTMLInputElement).value,
        major: (form.querySelector('#profile-major') as HTMLInputElement).value,
        weeklyTargetHours: parseInt((form.querySelector('#profile-weekly') as HTMLInputElement).value),
        targetGpa: parseFloat((form.querySelector('#profile-gpa') as HTMLInputElement).value),
        learningStyle: (form.querySelector('#profile-learning') as HTMLSelectElement).value as any,
        interests: (form.querySelector('#profile-interests') as HTMLTextAreaElement).value,
        difficulties: (form.querySelector('#profile-difficulties') as HTMLTextAreaElement).value,
        goals: (form.querySelector('#profile-goals') as HTMLTextAreaElement).value,
      };
      if (state.getState().user) {
        state.setUser({ ...state.getState().user!, ...updates, updatedAt: Date.now() });
      }
      toastSuccess('Profile saved!');
    });
  }

  function renderAppearancePanel(): void {
    const { settings } = state.getState();
    panels.appearance.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Theme</div>
          <div class="card-description">Choose your color scheme</div>
        </div>
        <div class="card-content">
          <div class="grid gap-3 sm:grid-cols-3" id="theme-options">
            ${THEMES.map(t => `
              <button class="theme-option p-4 rounded-xl border-2 transition-all ${settings.theme === t.id ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]' : 'border-[var(--color-border)] hover:border-[var(--color-accent)]'}" data-theme="${t.id}">
                <div class="w-full h-8 rounded-lg mb-3" style="background: ${t.accent}"></div>
                <p class="font-medium">${t.name}</p>
              </button>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Density</div>
          <div class="card-description">Adjust spacing and compactness</div>
        </div>
        <div class="card-content">
          <div class="flex gap-3" id="density-options">
            ${DENSITIES.map(d => `
              <button class="density-option flex-1 p-4 rounded-xl border-2 transition-all ${settings.density === d.id ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]' : 'border-[var(--color-border)] hover:border-[var(--color-accent)]'}" data-density="${d.id}">
                <p class="font-medium">${d.name}</p>
                <p class="text-sm text-[var(--color-muted)]">${d.space === 1 ? 'Comfortable spacing' : 'Compact for more content'}</p>
              </button>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Display</div>
        </div>
        <div class="card-content space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Dark Mode</p>
              <p class="text-sm text-[var(--color-muted)]">Switch between light and dark theme</p>
            </div>
            <button id="dark-mode-toggle" class="toggle-switch ${settings.darkMode ? 'active' : ''}" role="switch" aria-checked="${settings.darkMode}"></button>
          </div>
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Reduced Motion</p>
              <p class="text-sm text-[var(--color-muted)]">Minimize animations and transitions</p>
            </div>
            <button id="reduced-motion-toggle" class="toggle-switch ${settings.reducedMotion ? 'active' : ''}" role="switch" aria-checked="${settings.reducedMotion}"></button>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            ${Select({ label: 'Font Size', options: [
              { value: 'sm', label: 'Small' },
              { value: 'md', label: 'Medium' },
              { value: 'lg', label: 'Large' }
            ], value: settings.fontSize, id: 'font-size' })}
          </div>

          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">High Contrast</p>
              <p class="text-sm text-[var(--color-muted)]">Maximum contrast for low vision</p>
            </div>
            <button id="high-contrast-toggle" class="toggle-switch ${settings.highContrast ? 'active' : ''}" role="switch" aria-checked="${settings.highContrast}"></button>
          </div>
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Dyslexia-Friendly Font</p>
              <p class="text-sm text-[var(--color-muted)]">OpenDyslexic-style letterforms for easier reading</p>
            </div>
            <button id="dyslexia-font-toggle" class="toggle-switch ${settings.dyslexiaFont ? 'active' : ''}" role="switch" aria-checked="${settings.dyslexiaFont}"></button>
          </div>
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Reading Tint</p>
              <p class="text-sm text-[var(--color-muted)]">Colored background overlay for reading comfort</p>
            </div>
            ${Select({ label: 'Reading Tint', options: [
              { value: 'none', label: 'None' },
              { value: 'sepia', label: 'Sepia' },
              { value: 'yellow', label: 'Yellow' },
              { value: 'blue', label: 'Blue' }
            ], value: settings.readingTint, id: 'reading-tint', fullWidth: false })}
          </div>
        </div>
      </div>
    `;

    panels.appearance.querySelectorAll<HTMLElement>('.theme-option').forEach(btn => {
      btn.addEventListener('click', () => {
        const theme = btn.getAttribute('data-theme')!;
        state.updateSettings({ theme: theme as any });
        document.querySelectorAll<HTMLElement>('.theme-option').forEach(b => b.classList.remove('border-[var(--color-accent)]', 'bg-[var(--color-accent-soft)]'));
        btn.classList.add('border-[var(--color-accent)]', 'bg-[var(--color-accent-soft)]');
      });
    });

    panels.appearance.querySelectorAll<HTMLElement>('.density-option').forEach(btn => {
      btn.addEventListener('click', () => {
        const density = btn.getAttribute('data-density')!;
        state.updateSettings({ density: density as any });
        document.querySelectorAll<HTMLElement>('.density-option').forEach(b => b.classList.remove('border-[var(--color-accent)]', 'bg-[var(--color-accent-soft)]'));
        btn.classList.add('border-[var(--color-accent)]', 'bg-[var(--color-accent-soft)]');
      });
    });

    const darkToggle = panels.appearance.querySelector('#dark-mode-toggle') as HTMLButtonElement;
    darkToggle.addEventListener('click', () => {
      const newValue = !state.getState().settings.darkMode;
      state.updateSettings({ darkMode: newValue });
      darkToggle.classList.toggle('active', newValue);
      darkToggle.setAttribute('aria-checked', String(newValue));
    });

    const reducedToggle = panels.appearance.querySelector('#reduced-motion-toggle') as HTMLButtonElement;
    reducedToggle.addEventListener('click', () => {
      const newValue = !state.getState().settings.reducedMotion;
      state.updateSettings({ reducedMotion: newValue });
      reducedToggle.classList.toggle('active', newValue);
      reducedToggle.setAttribute('aria-checked', String(newValue));
    });

    const fontSizeSelect = panels.appearance.querySelector('#font-size') as HTMLSelectElement;
    fontSizeSelect.addEventListener('change', () => {
      state.updateSettings({ fontSize: fontSizeSelect.value as any });
    });

    const highContrastToggle = panels.appearance.querySelector('#high-contrast-toggle') as HTMLButtonElement;
    highContrastToggle.addEventListener('click', () => {
      const newValue = !state.getState().settings.highContrast;
      state.updateSettings({ highContrast: newValue });
      highContrastToggle.classList.toggle('active', newValue);
      highContrastToggle.setAttribute('aria-checked', String(newValue));
    });

    const dyslexiaToggle = panels.appearance.querySelector('#dyslexia-font-toggle') as HTMLButtonElement;
    dyslexiaToggle.addEventListener('click', () => {
      const newValue = !state.getState().settings.dyslexiaFont;
      state.updateSettings({ dyslexiaFont: newValue });
      dyslexiaToggle.classList.toggle('active', newValue);
      dyslexiaToggle.setAttribute('aria-checked', String(newValue));
    });

    const readingTintSelect = panels.appearance.querySelector('#reading-tint') as HTMLSelectElement;
    readingTintSelect.addEventListener('change', () => {
      state.updateSettings({ readingTint: readingTintSelect.value as any });
    });
  }

  function renderStudyPanel(): void {
    const { settings } = state.getState();
    panels.study.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Session Defaults</div>
        </div>
        <div class="card-content space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            ${Input({ label: 'Focus Duration (min)', type: 'number', min: '5', max: '120', value: String(settings.sessionMinutes), id: 'session-minutes' })}
            ${Input({ label: 'Break Duration (min)', type: 'number', min: '1', max: '30', value: String(settings.breakMinutes), id: 'break-minutes' })}
          </div>
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Auto Break</p>
              <p class="text-sm text-[var(--color-muted)]">Automatically start break after focus session</p>
            </div>
            <button id="auto-break-toggle" class="toggle-switch ${settings.autoBreak ? 'active' : ''}" role="switch" aria-checked="${settings.autoBreak}"></button>
          </div>
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Sound Notifications</p>
              <p class="text-sm text-[var(--color-muted)]">Play sound when timer completes</p>
            </div>
            <button id="sound-toggle" class="toggle-switch ${settings.soundEnabled ? 'active' : ''}" role="switch" aria-checked="${settings.soundEnabled}"></button>
          </div>
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Haptic Feedback</p>
              <p class="text-sm text-[var(--color-muted)]">Vibration on mobile devices</p>
            </div>
            <button id="haptics-toggle" class="toggle-switch ${settings.hapticsEnabled ? 'active' : ''}" role="switch" aria-checked="${settings.hapticsEnabled}"></button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Reminders</div>
        </div>
        <div class="card-content space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Daily Reminder</p>
              <p class="text-sm text-[var(--color-muted)]">Get notified to study each day</p>
            </div>
            <button id="daily-reminder-toggle" class="toggle-switch ${settings.notificationsEnabled ? 'active' : ''}" role="switch" aria-checked="${settings.notificationsEnabled}"></button>
          </div>
          ${Input({ label: 'Reminder Time', type: 'time', value: settings.dailyReminderTime || '19:00', id: 'reminder-time' })}
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Weekly Report</p>
              <p class="text-sm text-[var(--color-muted)]">Receive a summary of your progress</p>
            </div>
            <button id="weekly-report-toggle" class="toggle-switch ${settings.weeklyReport ? 'active' : ''}" role="switch" aria-checked="${settings.weeklyReport}"></button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Language</div>
        </div>
        <div class="card-content">
          ${Select({ label: 'App Language', options: [
            { value: 'en', label: 'English' },
            { value: 'es', label: 'Español' },
            { value: 'fr', label: 'Français' },
            { value: 'de', label: 'Deutsch' }
          ], value: settings.language, id: 'language' })}
        </div>
      </div>
    `;

    const toggles = [
      { id: 'auto-break-toggle', key: 'autoBreak' },
      { id: 'sound-toggle', key: 'soundEnabled' },
      { id: 'haptics-toggle', key: 'hapticsEnabled' },
      { id: 'daily-reminder-toggle', key: 'notificationsEnabled' },
      { id: 'weekly-report-toggle', key: 'weeklyReport' },
    ];

    toggles.forEach(({ id, key }) => {
      const btn = panels.study.querySelector(`#${id}`) as HTMLButtonElement;
      btn.addEventListener('click', () => {
        const newValue = !state.getState().settings[key as keyof typeof settings];
        state.updateSettings({ [key]: newValue });
        btn.classList.toggle('active', newValue);
        btn.setAttribute('aria-checked', String(newValue));
      });
    });

    panels.study.querySelector('#session-minutes')?.addEventListener('change', (e) => {
      state.updateSettings({ sessionMinutes: parseInt((e.target as HTMLInputElement).value) });
    });
    panels.study.querySelector('#break-minutes')?.addEventListener('change', (e) => {
      state.updateSettings({ breakMinutes: parseInt((e.target as HTMLInputElement).value) });
    });
    panels.study.querySelector('#reminder-time')?.addEventListener('change', (e) => {
      state.updateSettings({ dailyReminderTime: (e.target as HTMLInputElement).value });
    });
    panels.study.querySelector('#language')?.addEventListener('change', (e) => {
      state.updateSettings({ language: (e.target as HTMLSelectElement).value as any });
    });
  }

  function renderAIPanel(): void {
    const { settings } = state.getState();
    panels.ai.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">AI Provider</div>
        </div>
        <div class="card-content">
          <p class="text-sm text-[var(--color-muted)] mb-4">Configure AI provider settings in the AI Lab tab</p>
          <button id="open-ai-lab" class="btn-primary" data-lucide="external-link">Open AI Lab</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Open Notebook (Self-Hosted)</div>
          <div class="card-description">Connect to your own Open Notebook instance for cloud sync and advanced features</div>
        </div>
        <div class="card-content space-y-4">
          <form id="open-notebook-form" class="space-y-4">
            ${Input({
              label: 'Open Notebook URL',
              value: settings.openNotebookUrl || '',
              placeholder: 'http://localhost:5055',
              id: 'open-notebook-url',
            })}
            ${Input({
              label: 'API Key (Optional)',
              value: settings.openNotebookApiKey || '',
              placeholder: 'Bearer token if required',
              type: 'password',
              id: 'open-notebook-api-key',
            })}
            <div class="flex items-center gap-2">
              <button id="test-open-notebook" class="btn-secondary btn-sm" data-lucide="wifi">Test Connection</button>
              <span id="open-notebook-status" class="text-sm text-[var(--color-muted)]"></span>
            </div>
          </form>
        </div>
      </div>
    `;

    panels.ai.querySelector('#open-ai-lab')?.addEventListener('click', () => {
      router.navigate('ai-lab');
    });

    panels.ai.querySelector('#test-open-notebook')?.addEventListener('click', async () => {
      const btn = panels.ai.querySelector('#test-open-notebook') as HTMLButtonElement;
      const statusEl = panels.ai.querySelector('#open-notebook-status') as HTMLElement;
      const urlInput = panels.ai.querySelector('#open-notebook-url') as HTMLInputElement;

      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader" class="w-4 h-4 animate-spin"></i> Testing...';
      statusEl.textContent = '';

      try {
        const { isReachable } = await import('../../features/notebooks/openNotebookAdapter.js');
        const reachable = await isReachable({ baseUrl: urlInput.value.trim() || undefined });
        if (reachable) {
          statusEl.textContent = '✓ Connected successfully';
          statusEl.className = 'text-sm text-green-600';
        } else {
          statusEl.textContent = '✗ Could not reach Open Notebook';
          statusEl.className = 'text-sm text-red-600';
        }
      } catch (e) {
        statusEl.textContent = `✗ Error: ${e instanceof Error ? e.message : 'Unknown'}`;
        statusEl.className = 'text-sm text-red-600';
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="wifi" class="w-4 h-4"></i> Test Connection';
        // Re-render icons
        if ((window as any).lucide) (window as any).lucide.createIcons();
      }
    });

    panels.ai.querySelector('#open-notebook-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const url = (panels.ai.querySelector('#open-notebook-url') as HTMLInputElement).value;
      const key = (panels.ai.querySelector('#open-notebook-api-key') as HTMLInputElement).value;
      state.updateSettings({
        openNotebookUrl: url || undefined,
        openNotebookApiKey: key || undefined,
      });
      toastSuccess('Open Notebook settings saved!');
    });
  }

  function renderDataPanel(): void {
    const { settings } = state.getState();
    const cacheStats = questionBank.getCacheStats();
    panels.data.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Backup &amp; Transfer</div>
          <div class="card-description">Your data is stored on this device</div>
        </div>
        <div class="card-content space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <p class="font-medium">Storage</p>
              <p class="text-sm text-[var(--color-muted)]">Local only (this browser)</p>
            </div>
            <span class="badge badge-info">Local</span>
          </div>
          <p class="text-sm text-[var(--color-muted)] p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)]">
            Automatic cross-device sync is not available: it needs a server account, which Study Hub does not have.
            To move to another device or keep a safe copy, back up here and restore on the other device.
          </p>
          <div class="grid gap-3 sm:grid-cols-2">
            <button id="export-data" class="btn-primary" data-lucide="download">Back up everything</button>
            <button id="import-data" class="btn-secondary" data-lucide="upload">Restore backup</button>
          </div>
          <p class="text-xs text-[var(--color-muted)]">A backup includes goals, tasks, notes, flashcards, study sets, mastery, notebooks (sources and chats), images, workspace and learning paths. Notebook search embeddings are rebuilt automatically after a restore.</p>
          <input type="file" id="import-file" accept=".json,application/json" class="hidden" />
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Content API</div>
          <div class="card-description">Question bank API for flashcards and quizzes</div>
        </div>
        <div class="card-content space-y-4">
          <form id="content-api-form" class="space-y-4">
            ${Input({
              label: 'API Endpoint',
              value: settings.contentApiUrl || 'https://opentdb.com/api.php',
              placeholder: 'https://opentdb.com/api.php',
              id: 'content-api-url',
            })}
            <div class="flex items-center justify-between">
              <div>
                <p class="font-medium">Offline Cache</p>
                <p class="text-sm text-[var(--color-muted)]">Cached questions for offline study</p>
              </div>
              <button id="clear-question-cache" class="btn-danger btn-sm">Clear Cache</button>
            </div>
            <div class="grid gap-2 sm:grid-cols-3 text-xs text-[var(--color-muted)]">
              <div class="flex items-center gap-2">
                <span class="font-medium">Cached Sets:</span>
                <span id="cache-sets">${cacheStats.totalEntries}</span>
              </div>
              <div class="flex items-center gap-2">
                <span class="font-medium">Subjects:</span>
                <span id="cache-subjects">${cacheStats.subjects.length}</span>
              </div>
              <div class="flex items-center gap-2">
                <span class="font-medium">Total Questions:</span>
                <span id="cache-questions">${cacheStats.totalQuestions}</span>
              </div>
            </div>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Danger Zone</div>
        </div>
        <div class="card-content space-y-4">
          <div class="p-4 rounded-lg border border-[var(--color-danger)]/30 bg-[var(--color-danger)]/5">
            <div class="flex items-center justify-between">
              <div>
                <p class="font-medium text-[var(--color-danger)]">Reset All Data</p>
                <p class="text-sm text-[var(--color-muted)]">Permanently delete all your study data</p>
              </div>
              <button id="reset-data" class="btn-danger btn-sm">Reset</button>
            </div>
          </div>
        </div>
      </div>
    `;

    panels.data.querySelector('#export-data')?.addEventListener('click', () => {
      void downloadFullBackup();
    });

    panels.data.querySelector('#import-data')?.addEventListener('click', () => {
      (panels.data.querySelector('#import-file') as HTMLInputElement).click();
    });

    panels.data.querySelector('#import-file')?.addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (file) await restoreFromFile(file);
      input.value = '';
    });

    panels.data.querySelector('#reset-data')?.addEventListener('click', () => {
      if (confirm('Are you sure? This will delete ALL your data permanently — including notebooks, study sets and images.')) {
        state.reset();
        void clearAllCollections().finally(() => {
          toastSuccess('All data reset');
          setTimeout(() => location.reload(), 1000);
        });
      }
    });

    panels.data.querySelector('#content-api-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const url = (panels.data.querySelector('#content-api-url') as HTMLInputElement).value;
      state.updateSettings({ contentApiUrl: url });
      toastSuccess('Content API endpoint saved');
    });

    panels.data.querySelector('#clear-question-cache')?.addEventListener('click', async () => {
      if (confirm('Clear all cached question bank data? This will require re-fetching questions.')) {
        await questionBank.clearCache();
        renderDataPanel();
        toastSuccess('Question cache cleared');
      }
    });
  }

  function renderInstallPanel(): void {
    const installState = currentInstallState();
    const steps = installInstructions(currentPlatform());
    const stepsHtml = `<ol class="list-decimal pl-5 space-y-1 text-sm text-[var(--color-muted)]">${steps.map(s => `<li>${s}</li>`).join('')}</ol>`;

    let installBody: string;
    if (installState === 'installed') {
      installBody = `
        <div class="flex items-center justify-between">
          <div>
            <p class="font-medium">Study Hub is installed</p>
            <p class="text-sm text-[var(--color-muted)]">You are running it as an app on this device.</p>
          </div>
          <span class="badge badge-success">Installed</span>
        </div>`;
    } else if (installState === 'promptable') {
      installBody = `
        <div class="flex items-center justify-between gap-3">
          <div>
            <p class="font-medium">Install Study Hub</p>
            <p class="text-sm text-[var(--color-muted)]">Opens in its own window, launches from your home screen or desktop, and works offline.</p>
          </div>
          <button id="install-app" class="btn-primary" data-lucide="download">Install app</button>
        </div>`;
    } else {
      installBody = `
        <div>
          <p class="font-medium">Install Study Hub</p>
          <p class="text-sm text-[var(--color-muted)] mb-2">Your browser does not offer a one-click install here, but you can add it manually:</p>
          ${stepsHtml}
        </div>`;
    }

    panels.install.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Install app</div>
          <div class="card-description">Add Study Hub to your device like a native app</div>
        </div>
        <div class="card-content space-y-4" id="install-body">${installBody}</div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Offline readiness</div>
          <div class="card-description">Whether Study Hub can open without an internet connection</div>
        </div>
        <div class="card-content">
          <div class="flex items-center justify-between gap-3">
            <div>
              <p class="font-medium" id="offline-label">Checking…</p>
              <p class="text-sm text-[var(--color-muted)]" id="offline-detail"></p>
            </div>
            <span class="badge badge-info" id="offline-badge">…</span>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Backup</div>
          <div class="card-description">One file with all your study data</div>
        </div>
        <div class="card-content space-y-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <button id="install-backup-download" class="btn-primary" data-lucide="download">Download full backup (JSON)</button>
            <button id="install-backup-restore" class="btn-secondary" data-lucide="upload">Restore from backup</button>
          </div>
          <p class="text-xs text-[var(--color-muted)]">Your data lives only on this device. Download a backup before clearing browser data or switching devices, then restore it here.</p>
          <input type="file" id="install-backup-file" accept=".json,application/json" class="hidden" />
        </div>
      </div>
    `;

    panels.install.querySelector('#install-app')?.addEventListener('click', async () => {
      const outcome = await promptInstall();
      if (outcome === 'accepted') toastSuccess('Study Hub installed');
      renderInstallPanel();
    });

    panels.install.querySelector('#install-backup-download')?.addEventListener('click', () => {
      void downloadFullBackup();
    });
    panels.install.querySelector('#install-backup-restore')?.addEventListener('click', () => {
      (panels.install.querySelector('#install-backup-file') as HTMLInputElement).click();
    });
    panels.install.querySelector('#install-backup-file')?.addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (file) await restoreFromFile(file);
      input.value = '';
    });

    void refreshOfflineStatus();
  }

  async function refreshOfflineStatus(): Promise<void> {
    const status = await currentOfflineStatus();
    const label = panels.install.querySelector('#offline-label');
    const detail = panels.install.querySelector('#offline-detail');
    const badge = panels.install.querySelector('#offline-badge');
    if (!label || !detail || !badge) return;
    label.textContent = status.label;
    detail.textContent = status.detail;
    badge.textContent = status.level === 'ready' ? 'Ready' : status.level === 'preparing' || status.level === 'needs-reload' ? 'Almost' : 'Off';
    badge.className = `badge ${status.level === 'ready' ? 'badge-success' : status.level === 'preparing' || status.level === 'needs-reload' ? 'badge-warning' : 'badge-info'}`;
  }

  // Re-render when the install prompt / SW controller changes (only while the page is in the DOM).
  const createdAt = Date.now();
  const unsubscribePwa = subscribePwa(() => {
    if (container.isConnected) {
      renderInstallPanel();
    } else if (Date.now() - createdAt > 5000) {
      unsubscribePwa(); // the tab was left; stop listening
    }
  });

  function renderAboutPanel(): void {
    panels.about.innerHTML = `
      <div class="card">
        <div class="card-content text-center py-8">
          <div class="w-20 h-20 rounded-2xl bg-[var(--color-accent)] flex items-center justify-center mx-auto mb-4">
            <i data-lucide="book-open" class="w-10 h-10 text-white"></i>
          </div>
          <h2 class="text-xl font-bold">Study Hub</h2>
          <p class="text-[var(--color-muted)] mt-1">Version 2.0.0</p>
          <p class="text-sm text-[var(--color-muted)] mt-4 max-w-md mx-auto">AI-powered study app with adaptive learning, spaced repetition, and intelligent tutoring.</p>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Links</div>
        </div>
        <div class="card-content space-y-2">
          <a href="#" class="btn-ghost w-full justify-start" data-lucide="github">GitHub Repository</a>
          <a href="#" class="btn-ghost w-full justify-start" data-lucide="book">Documentation</a>
          <a href="#" class="btn-ghost w-full justify-start" data-lucide="message-circle">Report Issue</a>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Acknowledgments</div>
        </div>
        <div class="card-content text-sm text-[var(--color-muted)] space-y-1">
          <p>Built with Vite, TypeScript, Chart.js, Lucide Icons</p>
          <p>Fonts: Space Grotesk, Crimson Pro (Google Fonts)</p>
        </div>
      </div>
    `;
  }

  render();
  return container;
}