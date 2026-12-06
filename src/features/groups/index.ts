import { state } from '../../core/state.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { toastSuccess, toastError } from '../../ui/components/Toast.js';
import { createIcons } from '../../ui/icons.js';
import type { Group, SharedSession } from '../../core/types.js';

export function groupsFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in';
  container.id = 'groups-feature';

  container.innerHTML = `
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-[var(--color-text)]">Study Groups</h1>
        <p class="text-[var(--color-muted)]">Shared resources, synchronized sessions, collective progress</p>
      </div>
      <button id="create-group-btn" class="btn-primary" data-lucide="plus">Create Group</button>
    </div>

    <div id="groups-tabs"></div>
    <div id="my-groups-panel"></div>
    <div id="shared-sessions-panel" class="hidden"></div>
    <div id="group-resources-panel" class="hidden"></div>
  `;

  const groupsTabs = container.querySelector('#groups-tabs') as HTMLDivElement;
  const myGroupsPanel = container.querySelector('#my-groups-panel') as HTMLDivElement;
  const sharedSessionsPanel = container.querySelector('#shared-sessions-panel') as HTMLDivElement;
  const groupResourcesPanel = container.querySelector('#group-resources-panel') as HTMLDivElement;

  function render(): void {
    const tabsEl = Tabs({
      tabs: [
        { id: 'my-groups', label: 'My Groups', icon: 'users' },
        { id: 'shared-sessions', label: 'Shared Sessions', icon: 'timer' },
        { id: 'group-resources', label: 'Group Resources', icon: 'share-2' },
      ],
      activeTab: 'my-groups',
      onChange: switchPanel,
      variant: 'pills',
    });
    groupsTabs.innerHTML = '';
    groupsTabs.appendChild(tabsEl);

    renderMyGroupsPanel();
    renderSharedSessionsPanel();
    renderGroupResourcesPanel();
    createIcons();

    container.querySelector('#create-group-btn')?.addEventListener('click', () => openCreateModal());
  }

  function switchPanel(tab: string): void {
    myGroupsPanel.classList.toggle('hidden', tab !== 'my-groups');
    sharedSessionsPanel.classList.toggle('hidden', tab !== 'shared-sessions');
    groupResourcesPanel.classList.toggle('hidden', tab !== 'group-resources');
    if (tab === 'my-groups') renderMyGroupsPanel();
    if (tab === 'shared-sessions') renderSharedSessionsPanel();
    if (tab === 'group-resources') renderGroupResourcesPanel();
  }

  function openCreateModal(): void {
    const modalContainer = document.createElement('div');
    modalContainer.id = 'create-group-modal';
    const userId = state.getState().user?.id || 'local-user';

    modalContainer.innerHTML = `
      <div class="fixed inset-0 z-[var(--zIndex-modal)] flex items-center justify-center p-4 opacity-0 pointer-events-none transition-opacity duration-200 opacity-100 pointer-events-auto" id="create-group-overlay">
        <div class="absolute inset-0 bg-black/50 backdrop-blur-sm" id="create-group-close"></div>
        <div class="relative w-full max-w-md rounded-2xl bg-[var(--color-card)] shadow-[var(--shadow-xl)] transform scale-100 transition-all duration-200" id="create-group-content">
          <div class="p-5 border-b border-[var(--color-border)]">
            <h2 class="text-lg font-semibold text-[var(--color-text)]">Create Group</h2>
            <p class="text-sm text-[var(--color-muted)] mt-1">Start a study group with shared sessions and resources</p>
          </div>
          <div class="p-5 space-y-4">
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Group Name <span class="text-[var(--color-danger)]">*</span></label>
              <input type="text" id="group-name" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] placeholder-[var(--color-muted)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" placeholder="e.g. Calculus Study Group" />
            </div>
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Subject</label>
              <select id="group-subject" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
                <option value="">None</option>
                <option value="Mathematics">Mathematics</option>
                <option value="Physics">Physics</option>
                <option value="Chemistry">Chemistry</option>
                <option value="Biology">Biology</option>
                <option value="Computer Science">Computer Science</option>
                <option value="History">History</option>
                <option value="Literature">Literature</option>
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Description</label>
              <textarea id="group-description" rows="3" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] placeholder-[var(--color-muted)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" placeholder="What will this group study together?"></textarea>
            </div>
            <div class="flex gap-3 pt-4">
              <button type="button" id="create-group-cancel" class="btn-ghost flex-1">Cancel</button>
              <button type="button" id="create-group-confirm" class="btn-primary flex-1" data-lucide="plus-circle">Create</button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modalContainer);
    createIcons();

    modalContainer.querySelector('#create-group-close')?.addEventListener('click', closeCreateModal);
    modalContainer.querySelector('#create-group-cancel')?.addEventListener('click', closeCreateModal);
    modalContainer.querySelector('#create-group-confirm')?.addEventListener('click', () => {
      const nameInput = modalContainer.querySelector('#group-name') as HTMLInputElement;
      const subjectSelect = modalContainer.querySelector('#group-subject') as HTMLSelectElement;
      const descInput = modalContainer.querySelector('#group-description') as HTMLTextAreaElement;

      const name = nameInput.value.trim();
      if (!name) {
        toastError('Group name is required');
        return;
      }

      const group: Group = {
        id: 'group-' + Date.now(),
        name,
        description: descInput.value.trim() || undefined,
        subject: subjectSelect.value || undefined,
        ownerId: userId,
        memberIds: [userId],
        isPublic: true,
        joinCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      state.addGroup(group);
      toastSuccess('Group created!');
      closeCreateModal();
      renderMyGroupsPanel();
    });
  }

  function closeCreateModal(): void {
    document.getElementById('create-group-modal')?.remove();
  }

  function renderMyGroupsPanel(): void {
    const { groups, groupMemberships } = state.getState();
    const userId = state.getState().user?.id || 'local-user';

    const memberGroupIds = new Set<string>();
    groupMemberships.forEach(m => {
      if (m.userId === userId) memberGroupIds.add(m.groupId);
    });
    const myGroups = groups.filter(g => memberGroupIds.has(g.id) || g.memberIds.includes(userId));

    myGroupsPanel.innerHTML = `
      <div class="space-y-4">
        ${myGroups.length > 0 ? `
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            ${myGroups.map(g => `
              <div class="card p-5 relative group">
                <div class="flex items-center justify-between mb-3">
                  <div class="w-10 h-10 rounded-xl bg-[var(--color-accent)]/10 flex items-center justify-center text-[var(--color-accent)] font-bold text-lg">
                    ${g.name.charAt(0)}
                  </div>
                  <button type="button" data-leave="${g.id}" class="text-xs text-[var(--color-muted)] hover:text-[var(--color-danger)]" title="Leave group">
                    <i data-lucide="x" class="w-4 h-4"></i>
                  </button>
                </div>
                <h3 class="font-bold text-[var(--color-text)] text-base mb-1">${g.name}</h3>
                ${g.subject ? `<p class="text-xs text-[var(--color-muted)] mb-3">${g.subject}</p>` : ''}
                <div class="flex items-center gap-2 text-xs text-[var(--color-muted)] mb-3">
                  <i data-lucide="users" class="w-4 h-4"></i>
                  <span>${g.memberIds.length} member${g.memberIds.length !== 1 ? 's' : ''}</span>
                  <span class="text-[var(--color-border)]">•</span>
                  <i data-lucide="link" class="w-4 h-4"></i>
                  <span>Code: ${g.joinCode}</span>
                </div>
                ${g.description ? `<p class="text-xs text-[var(--color-muted)] line-clamp-2 mb-4">${g.description}</p>` : ''}
                <div class="flex gap-2">
                  <button type="button" data-view="${g.id}" class="btn-ghost flex-1 text-sm">View</button>
                  <button type="button" data-share="${g.joinCode}" class="btn-ghost flex-1 text-sm" title="Copy invite link">
                    <i data-lucide="copy" class="w-4 h-4"></i>
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="card p-8 text-center">
            <div class="flex items-center justify-center w-12 h-12 rounded-full bg-[var(--color-accent)]/10 text-[var(--color-accent)] mx-auto mb-4">
              <i data-lucide="users" class="w-6 h-6"></i>
            </div>
            <h3 class="font-bold text-[var(--color-text)]">No groups yet</h3>
            <p class="text-xs text-[var(--color-muted)] mt-1">Create your first study group to start sharing sessions and resources.</p>
            <button type="button" id="empty-create-group-btn" class="mt-4 btn-primary" data-lucide="plus">Create Group</button>
          </div>
        `}
      </div>
    `;

    myGroupsPanel.querySelectorAll<HTMLElement>('[data-leave]').forEach(btn => {
      btn.addEventListener('click', () => {
        const groupId = btn.getAttribute('data-leave')!;
        const group = state.getState().groups.find(g => g.id === groupId);
        if (!group) return;
        if (group.ownerId === userId && group.memberIds.length === 1) {
          if (!confirm('You are the only member. Deleting this group. Continue?')) return;
        } else if (!confirm('Leave this group?')) return;
        state.leaveGroup(groupId);
        toastSuccess('Left group');
        renderMyGroupsPanel();
      });
    });

    myGroupsPanel.querySelectorAll<HTMLElement>('[data-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        const groupId = btn.getAttribute('data-view')!;
        toastSuccess(`Viewing group ${groupId}`);
      });
    });

    myGroupsPanel.querySelectorAll<HTMLElement>('[data-share]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const code = btn.getAttribute('data-share')!;
        try {
          await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}#/groups/join/${code}`);
          toastSuccess('Invite link copied');
        } catch {
          toastError('Failed to copy');
        }
      });
    });

    container.querySelector('#empty-create-group-btn')?.addEventListener('click', () => openCreateModal());
    createIcons();
  }

  function renderSharedSessionsPanel(): void {
    const { sharedSessions, groups } = state.getState();
    const userId = state.getState().user?.id || 'local-user';

    sharedSessionsPanel.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center justify-between mb-2">
          <div>
            <h3 class="font-bold text-[var(--color-text)]">Shared Study Sessions</h3>
            <p class="text-xs text-[var(--color-muted)]">Synchronized Pomodoro and deep work sessions with your groups</p>
          </div>
          <button type="button" id="start-shared-session-btn" class="btn-primary btn-sm px-4 py-2" data-lucide="play">Start Session</button>
        </div>

        ${sharedSessions.length > 0 ? `
          <div class="divide-y divide-[var(--color-border)]">
            ${sharedSessions.map(s => {
              const group = groups.find(g => g.id === s.groupId);
              const isActive = s.status === 'active';
              const isOwner = s.participantIds[0] === userId;
              return `
                <div class="card p-4">
                  <div class="flex items-center justify-between mb-2">
                    <div>
                      <p class="font-bold text-[var(--color-text)]">${group?.name || 'Group Session'}</p>
                      <p class="text-xs text-[var(--color-muted)]">${s.subject} • ${s.mode} mode</p>
                    </div>
                    <span class="px-2 py-1 rounded text-xs font-medium ${isActive ? 'bg-[var(--color-success)]/10 text-[var(--color-success)]' : 'bg-[var(--color-muted)]/10 text-[var(--color-muted)]'}">
                      ${isActive ? 'Active' : 'Completed'}
                    </span>
                  </div>
                  <div class="flex items-center gap-4 text-xs text-[var(--color-muted)] mb-3">
                    <span>${s.participantIds.length} participant${s.participantIds.length !== 1 ? 's' : ''}</span>
                    <span>•</span>
                    <span>${s.durationMinutes} min</span>
                    <span>•</span>
                    <span>${new Date(s.startedAt).toLocaleString()}</span>
                  </div>
                  ${isActive && isOwner ? `
                    <button type="button" data-end="${s.id}" class="btn-danger btn-sm px-3 py-1.5" data-lucide="stop-circle">End Session</button>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="card p-8 text-center">
            <div class="flex items-center justify-center w-12 h-12 rounded-full bg-[var(--color-accent)]/10 text-[var(--color-accent)] mx-auto mb-4">
              <i data-lucide="timer" class="w-6 h-6"></i>
            </div>
            <h3 class="font-bold text-[var(--color-text)]">No shared sessions</h3>
            <p class="text-xs text-[var(--color-muted)] mt-1">Start a synchronized study session with your group.</p>
          </div>
        `}
      </div>
    `;

    container.querySelector('#start-shared-session-btn')?.addEventListener('click', () => {
      const { groups } = state.getState();
      const myGroups = groups.filter(g => g.memberIds.includes(userId));
      if (myGroups.length === 0) {
        toastError('Join or create a group first');
        return;
      }
      const group = myGroups[0];
      const session: SharedSession = {
        id: 'session-' + Date.now(),
        groupId: group.id,
        subject: group.subject || 'General Study',
        mode: 'pomodoro',
        durationMinutes: 25,
        startedAt: Date.now(),
        participantIds: [userId],
        status: 'active',
      };
      state.startSharedSession(session);
      toastSuccess('Shared session started');
      renderSharedSessionsPanel();
    });

    container.querySelectorAll<HTMLElement>('[data-end]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sessionId = btn.getAttribute('data-end')!;
        state.endSharedSession(sessionId);
        toastSuccess('Session ended');
        renderSharedSessionsPanel();
      });
    });

    createIcons();
  }

  function renderGroupResourcesPanel(): void {
    const { groups } = state.getState();
    const userId = state.getState().user?.id || 'local-user';
    const myGroups = groups.filter(g => g.memberIds.includes(userId));

    groupResourcesPanel.innerHTML = `
      <div class="space-y-4">
        <div class="card-header">
          <div class="card-title">Group Resources</div>
          <div class="card-description">Shared notes, flashcards, and study materials within your groups</div>
        </div>

        ${myGroups.length > 0 ? `
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            ${myGroups.map(g => `
              <div class="card p-5">
                <h4 class="font-bold text-[var(--color-text)] mb-2">${g.name}</h4>
                <p class="text-xs text-[var(--color-muted)] mb-3">${g.subject || 'General'} • ${g.memberIds.length} members</p>
                <div class="space-y-3">
                  <div class="p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)]">
                    <div class="flex items-center justify-between">
                      <div>
                        <div class="text-xs font-medium text-[var(--color-text)]">Shared Notes</div>
                        <div class="text-xs text-[var(--color-muted)]">Coming soon - collaborative note editing</div>
                      </div>
                      <button type="button" class="text-[var(--color-accent)] text-xs hover:underline">Explore</button>
                    </div>
                  </div>
                  <div class="p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)]">
                    <div class="flex items-center justify-between">
                      <div>
                        <div class="text-xs font-medium text-[var(--color-text)]">Shared Flashcards</div>
                        <div class="text-xs text-[var(--color-muted)]">Coming soon - shared SRS decks</div>
                      </div>
                      <button type="button" class="text-[var(--color-accent)] text-xs hover:underline">Explore</button>
                    </div>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="card p-8 text-center">
            <p class="text-[var(--color-muted)] text-sm">Join or create a group to access shared resources.</p>
          </div>
        `}
      </div>
    `;
    createIcons();
  }

  render();
  return container;
}
