import { state } from '../../core/state.js';
import { Input } from '../../ui/components/Input.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { toastSuccess, toastError } from '../../ui/components/Toast.js';
import { createIcons } from '../../ui/icons.js';
import type { Group } from '../../core/types.js';

export function socialFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in';
  container.id = 'social-feature';

  container.innerHTML = `
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-[var(--color-text)]">Study Social</h1>
        <p class="text-[var(--color-muted)]">Connect with study mates, join groups, and learn together</p>
      </div>
      <button id="create-group-btn" class="btn-primary" data-lucide="plus">Create Group</button>
    </div>

    <div id="social-tabs"></div>
    <div id="groups-panel"></div>
    <div id="mates-panel" class="hidden"></div>
    <div id="leaderboard-panel" class="hidden"></div>
  `;

  const socialTabs = container.querySelector('#social-tabs') as HTMLDivElement;
  const groupsPanel = container.querySelector('#groups-panel') as HTMLDivElement;
  const matesPanel = container.querySelector('#mates-panel') as HTMLDivElement;
  const leaderboardPanel = container.querySelector('#leaderboard-panel') as HTMLDivElement;

  function render(): void {
    const tabsEl = Tabs({
      tabs: [
        { id: 'groups', label: 'My Groups', icon: 'users' },
        { id: 'mates', label: 'Study Mates', icon: 'user-plus' },
        { id: 'leaderboard', label: 'Leaderboard', icon: 'trophy' },
      ],
      activeTab: 'groups',
      onChange: switchPanel,
      variant: 'pills',
    });
    socialTabs.innerHTML = '';
    socialTabs.appendChild(tabsEl);

    renderGroupsPanel();
    renderMatesPanel();
    renderLeaderboardPanel();
    createIcons();
  }

  function switchPanel(tab: string): void {
    groupsPanel.classList.toggle('hidden', tab !== 'groups');
    matesPanel.classList.toggle('hidden', tab !== 'mates');
    leaderboardPanel.classList.toggle('hidden', tab !== 'leaderboard');
    if (tab === 'groups') renderGroupsPanel();
    if (tab === 'mates') renderMatesPanel();
    if (tab === 'leaderboard') renderLeaderboardPanel();
  }

  function renderGroupsPanel(): void {
    const userGroups = state.getState().groups;
    groupsPanel.innerHTML = `
      <div class="card">
        <div class="card-header flex items-center justify-between">
          <div>
            <div class="card-title">Your Groups</div>
            <div class="card-description">Join or create study groups</div>
          </div>
        </div>
        <div class="card-content">
          ${userGroups.length === 0 ? `
            <div class="text-center py-8 text-[var(--color-muted)]">
              <i data-lucide="users" class="w-12 h-12 mx-auto mb-4 opacity-50"></i>
              <p>No groups yet. Create your first study group or join one with a code!</p>
            </div>
          ` : `
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" id="groups-grid"></div>
          `}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Join a Group</div>
          <div class="card-description">Enter a join code to join a public group</div>
        </div>
        <div class="card-content space-y-4">
          <div class="flex gap-2">
            ${Input({ placeholder: 'Enter join code', id: 'join-code-input' })}
            <button id="join-group-btn" class="btn-primary" data-lucide="log-in">Join</button>
          </div>
        </div>
      </div>
    `;

    const grid = groupsPanel.querySelector('#groups-grid') as HTMLDivElement;
    if (grid) {
      grid.innerHTML = userGroups.map(g => `
        <div class="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2 mb-1">
                <span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-[var(--color-accent-soft)] text-[var(--color-accent)]">${g.subject || 'General'}</span>
                ${g.isPublic ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-[var(--color-success)]/20 text-[var(--color-success)]">Public</span>` : ''}
              </div>
              <h3 class="font-semibold text-[var(--color-text)]">${g.name}</h3>
              ${g.description ? `<p class="text-sm text-[var(--color-muted)] mt-1 line-clamp-2">${g.description}</p>` : ''}
              <p class="text-xs text-[var(--color-muted)] mt-2">${g.memberIds.length} member${g.memberIds.length !== 1 ? 's' : ''}</p>
            </div>
            <div class="w-10 h-10 rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)] flex items-center justify-center font-bold text-xs">
              ${g.name.charAt(0).toUpperCase()}
            </div>
          </div>
        </div>
      `).join('');
    }

    groupsPanel.querySelector('#create-group-btn')?.addEventListener('click', () => {
      const name = prompt('Group name:');
      if (!name) return;
      const subject = prompt('Subject (optional):') || undefined;
      const newGroup: Group = {
        id: 'group-' + Date.now(),
        name,
        subject,
        ownerId: state.getState().user?.id || 'local-user',
        memberIds: [state.getState().user?.id || 'local-user'],
        isPublic: true,
        joinCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.addGroup(newGroup);
      toastSuccess('Group created!');
      renderGroupsPanel();
    });

    groupsPanel.querySelector('#join-group-btn')?.addEventListener('click', () => {
      const input = groupsPanel.querySelector('#join-code-input') as HTMLInputElement;
      const code = input.value.trim();
      if (!code) return;
      const group = state.getState().groups.find(g => g.joinCode === code);
      if (!group) {
        toastError('Invalid join code');
        return;
      }
      if (group.memberIds.includes(state.getState().user?.id || 'local-user')) {
        toastError('Already a member of this group');
        return;
      }
      state.joinGroup(group.id);
      toastSuccess('Joined group!');
      input.value = '';
      renderGroupsPanel();
    });
  }

  function renderMatesPanel(): void {
    matesPanel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Find Study Mates</div>
          <div class="card-description">Connect with students studying similar subjects</div>
        </div>
        <div class="card-content space-y-4">
          <div class="flex gap-2">
            ${Input({ placeholder: 'Filter by subject', id: 'mate-subject-filter' })}
          </div>
          <div id="mates-list" class="space-y-3"></div>
        </div>
      </div>
    `;

    const list = matesPanel.querySelector('#mates-list') as HTMLDivElement;
    const filterInput = matesPanel.querySelector('#mate-subject-filter') as HTMLInputElement;

    const mates = [
      { name: 'Sarah Chen', subject: 'Mathematics', year: '2nd Year', availability: 'Evenings' },
      { name: 'Marcus Reed', subject: 'Physics', year: '3rd Year', availability: 'Weekends' },
      { name: 'Elena Rodriguez', subject: 'Biology', year: '1st Year', availability: 'Afternoons' },
    ];

    function renderMates(filter = ''): void {
      list.innerHTML = mates.filter(m => !filter || m.subject.toLowerCase().includes(filter.toLowerCase())).map(m => `
        <div class="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] flex items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)] flex items-center justify-center font-bold text-xs">
              ${m.name.charAt(0)}
            </div>
            <div>
              <h4 class="font-medium text-[var(--color-text)]">${m.name}</h4>
              <p class="text-xs text-[var(--color-muted)]">${m.subject} · ${m.year}</p>
            </div>
          </div>
          <div class="flex items-center gap-2 text-xs text-[var(--color-muted)]">
            <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>Available: ${m.availability}</span>
          </div>
          <button class="btn-primary btn-sm px-4 py-2" data-mate="${m.name}">Connect</button>
        </div>
      `).join('');

      list.querySelectorAll<HTMLElement>('[data-mate]').forEach(btn => {
        btn.addEventListener('click', () => {
          const name = btn.getAttribute('data-mate')!;
          toastSuccess(`Connection request sent to ${name}`);
        });
      });
    }

    filterInput?.addEventListener('input', (e) => renderMates((e.target as HTMLInputElement).value));
    renderMates();
  }

  function renderLeaderboardPanel(): void {
    const { user } = state.getState();
    leaderboardPanel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Leaderboard</div>
          <div class="card-description">Community study rankings (aggregated scores only)</div>
        </div>
        <div class="card-content">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="border-b border-[var(--color-border)]">
                  <th class="pb-3 text-xs font-semibold text-[var(--color-muted)]">#</th>
                  <th class="pb-3 text-xs font-semibold text-[var(--color-muted)] text-left">Name</th>
                  <th class="pb-3 text-xs font-semibold text-[var(--color-muted)] text-left">Study Hours</th>
                  <th class="pb-3 text-xs font-semibold text-[var(--color-muted)] text-left">Streak</th>
                  <th class="pb-3 text-xs font-semibold text-[var(--color-muted)] text-left">Level</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[var(--color-border)]">
                <tr class="hover:bg-[var(--color-border)]/50 transition-colors">
                  <td class="py-3 text-[var(--color-muted)]">1</td>
                  <td class="py-3 font-medium text-[var(--color-text)]">Alex (You)</td>
                  <td class="py-3 text-[var(--color-text)]">${Math.floor((user?.totalStudyMinutes || 0) / 60)}h</td>
                  <td class="py-3 text-[var(--color-text)]">${user?.currentStreak || 0}d</td>
                  <td class="py-3 text-[var(--color-text)]">${Math.floor((user?.xp || 0) / 100) + 1}</td>
                </tr>
                <tr class="hover:bg-[var(--color-border)]/50 transition-colors">
                  <td class="py-3 text-[var(--color-muted)]">2</td>
                  <td class="py-3 font-medium text-[var(--color-text)]">Sarah Chen</td>
                  <td class="py-3 text-[var(--color-text)]">42h</td>
                  <td class="py-3 text-[var(--color-text)]">12d</td>
                  <td class="py-3 text-[var(--color-text)]">5</td>
                </tr>
                <tr class="hover:bg-[var(--color-border)]/50 transition-colors">
                  <td class="py-3 text-[var(--color-muted)]">3</td>
                  <td class="py-3 font-medium text-[var(--color-text)]">Marcus Reed</td>
                  <td class="py-3 text-[var(--color-text)]">38h</td>
                  <td class="py-3 text-[var(--color-text)]">8d</td>
                  <td class="py-3 text-[var(--color-text)]">4</td>
                </tr>
                <tr class="hover:bg-[var(--color-border)]/50 transition-colors">
                  <td class="py-3 text-[var(--color-muted)]">4</td>
                  <td class="py-3 font-medium text-[var(--color-text)]">Elena Rodriguez</td>
                  <td class="py-3 text-[var(--color-text)]">31h</td>
                  <td class="py-3 text-[var(--color-text)]">6d</td>
                  <td class="py-3 text-[var(--color-text)]">4</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  render();
  return container;
}
