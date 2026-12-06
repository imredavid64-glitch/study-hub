/**
 * Calendar UI - Month/Week/Day views with keyboard navigation, overlays, quick-add, ICS import/export.
 */

import { html, icons, openDialog, confirmDialog, toastSuccess, toastError } from '../../ui/kit.js';
import { db } from '../../core/db.js';
import { state } from '../../core/state.js';
import { router } from '../../core/router.js';
import { esc, uid, debounce } from '../../core/util.js';
import { formatTime } from './calendar-core.js';
import {
  CalendarView,
  CalendarEvent,
  RecurrenceRule,
  ReminderRule,
  CalendarOverlay,
  ParsedQuickAdd,
  LayoutEvent,
  OverlayEventSource,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  addDays,
  addWeeks,
  addMonths,
  isSameDay,
  formatDate,
  parseQuickAdd,
  getEventsInRange,
  layoutEvents,
  eventsToICS,
  parseICS,
  CALENDAR_COLORS,
  getRandomColor,
  buildOverlayEvents,
} from './calendar-core.js';

// ============================================================
// STATE
// ============================================================

interface CalendarState {
  view: CalendarView;
  currentDate: Date; // The date being viewed (month/week/day)
  events: CalendarEvent[];
  overlays: CalendarOverlay[];
  selectedEventId: string | null;
  quickAddOpen: boolean;
  quickAddText: string;
  quickAddParsed: ParsedQuickAdd | null;
  dragState: { eventId: string; startX: number; startY: number; originalStart: number } | null;
  resizeState: { eventId: string; startY: number; originalEnd: number } | null;
  nowIndicator: number | null;
}

let calendarState: CalendarState = {
  view: 'week',
  currentDate: new Date(),
  events: [],
  overlays: [
    { id: 'goals', type: 'goals', enabled: true, color: '#8b5cf6' },
    { id: 'tasks', type: 'tasks', enabled: true, color: '#10b981' },
    { id: 'sessions', type: 'sessions', enabled: true, color: '#3b82f6' },
  ],
  selectedEventId: null,
  quickAddOpen: false,
  quickAddText: '',
  quickAddParsed: null,
  dragState: null,
  resizeState: null,
  nowIndicator: null,
};

let calendarRoot: HTMLElement | null = null;
let refreshInterval: number | null = null;

// ============================================================
// MAIN CALENDAR VIEW
// ============================================================

export async function calendarView(): Promise<HTMLElement> {
  const root = html(`
    <div class="calendar-view h-full flex flex-col overflow-hidden">
      <!-- Header -->
      <header class="p-3 border-b border-[var(--color-border)] bg-[var(--color-panel)] flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <button id="cal-today" class="btn-secondary btn-sm" aria-label="Go to today"><i data-lucide="calendar-day" class="w-4 h-4"></i> Today</button>
          <div class="w-px h-8 bg-[var(--color-border)]"></div>
          <button id="cal-prev" class="btn-ghost btn-sm p-2" aria-label="Previous"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
          <h2 id="cal-title" class="font-semibold text-[var(--color-text)] min-w-[180px] text-center"></h2>
          <button id="cal-next" class="btn-ghost btn-sm p-2" aria-label="Next"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
        </div>
        <div class="flex items-center gap-2">
          <select id="cal-view" class="px-3 py-1.5 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" aria-label="Calendar view">
            <option value="month">Month</option>
            <option value="week">Week</option>
            <option value="day">Day</option>
          </select>
          <button id="cal-new-event" class="btn-primary btn-sm" aria-label="New event"><i data-lucide="plus" class="w-4 h-4"></i> New Event</button>
          <button id="cal-import" class="btn-ghost btn-sm p-2" aria-label="Import ICS"><i data-lucide="upload" class="w-4 h-4"></i></button>
          <button id="cal-export" class="btn-ghost btn-sm p-2" aria-label="Export ICS"><i data-lucide="download" class="w-4 h-4"></i></button>
        </div>
      </header>

      <!-- Overlay toggles -->
      <div class="px-3 py-2 border-b border-[var(--color-border)] bg-[var(--color-panel)] flex flex-wrap items-center gap-3 text-sm">
        <span class="text-[var(--color-muted)]">Overlays:</span>
        <label class="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" data-overlay="goals" checked class="w-4 h-4 accent-[var(--color-accent)]" /><span class="text-[var(--color-text)]">Goals</span></label>
        <label class="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" data-overlay="tasks" checked class="w-4 h-4 accent-[var(--color-accent)]" /><span class="text-[var(--color-text)]">Tasks</span></label>
        <label class="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" data-overlay="sessions" checked class="w-4 h-4 accent-[var(--color-accent)]" /><span class="text-[var(--color-text)]">Sessions</span></label>
        <div class="flex-1"></div>
        <span id="cal-event-count" class="text-[var(--color-muted)]"></span>
      </div>

      <!-- Quick add bar -->
      <div id="quick-add-bar" class="px-3 py-2 border-b border-[var(--color-border)] bg-[var(--color-panel)] hidden">
        <div class="flex items-center gap-2">
          <i data-lucide="zap" class="w-4 h-4 text-[var(--color-accent)] shrink-0"></i>
          <input type="text" id="quick-add-input" placeholder="Type: \"Study chem tomorrow 4pm for 1h\"" class="flex-1 px-3 py-1.5 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" aria-label="Quick add event" />
          <span id="quick-add-preview" class="text-xs text-[var(--color-muted)] min-w-[200px] hidden"></span>
          <button id="quick-add-confirm" class="btn-primary btn-sm" disabled>Add</button>
          <button id="quick-add-cancel" class="btn-ghost btn-sm">Cancel</button>
        </div>
      </div>

      <!-- Mini month picker -->
      <div id="mini-month" class="absolute right-3 top-14 z-20 bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg shadow-lg p-2 hidden"></div>

      <!-- Main grid -->
      <main id="cal-grid" class="flex-1 overflow-auto" role="grid" aria-label="Calendar"></main>

      <!-- Now indicator (for week/day) -->
      <div id="now-indicator" class="absolute left-0 right-0 h-px bg-[var(--color-danger)] pointer-events-none hidden" aria-hidden="true"></div>
    </div>
  `);

  calendarRoot = root;

  // Load events
  await loadEvents();

  // Setup event listeners
  setupEventListeners(root);

  // Initial render
  renderCalendar();
  updateTitle();
  updateEventCount();

  // Start now indicator update
  startNowIndicator();

  // Check URL params
  const params = router.getCurrentParams();
  if (params.view) {
    calendarState.view = params.view as CalendarView;
    (root.querySelector('#cal-view') as HTMLSelectElement).value = calendarState.view;
  }
  if (params.date) {
    calendarState.currentDate = new Date(params.date);
  }

  icons();
  return root;
}

// ============================================================
// EVENT LOADING
// ============================================================

async function loadEvents(): Promise<void> {
  const all = await db.all<CalendarEvent>('workspace');
  calendarState.events = all.filter(e => e.id.startsWith('event:'));
}

async function saveEvent(event: CalendarEvent): Promise<void> {
  event.updatedAt = Date.now();
  await db.put('workspace', event.id, event);
  await loadEvents();
  renderCalendar();
}

async function deleteEvent(eventId: string): Promise<void> {
  await db.delete('workspace', eventId);
  await loadEvents();
  renderCalendar();
}

// ============================================================
// RENDERING
// ============================================================

function renderCalendar(): void {
  if (!calendarRoot) return;

  const gridEl = calendarRoot.querySelector<HTMLElement>('#cal-grid')!;
  const view = calendarState.view;
  const date = calendarState.currentDate;

  // Get all events including overlays
  const allEvents = getAllEventsForView(view, date);

  let html = '';
  switch (view) {
    case 'month':
      html = renderMonthView(date, allEvents);
      break;
    case 'week':
      html = renderWeekView(date, allEvents);
      break;
    case 'day':
      html = renderDayView(date, allEvents);
      break;
  }

  gridEl.innerHTML = html;
  attachGridListeners(gridEl);
  updateNowIndicator();
  icons();
}

function getAllEventsForView(view: CalendarView, date: Date): CalendarEvent[] {
  let rangeStart: Date, rangeEnd: Date;

  switch (view) {
    case 'month':
      rangeStart = startOfMonth(date);
      rangeEnd = endOfMonth(date);
      break;
    case 'week':
      rangeStart = startOfWeek(date);
      rangeEnd = endOfWeek(date);
      break;
    case 'day':
      rangeStart = startOfDay(date);
      rangeEnd = endOfDay(date);
      break;
  }

  // Get manual events
  const manualEvents = getEventsInRange(calendarState.events, rangeStart, rangeEnd);

  // Get overlay events from goals/tasks/sessions
  const overlayEvents = getOverlayEvents();

  return [...manualEvents, ...overlayEvents];
}

function getOverlayEvents(): CalendarEvent[] {
  const appState = state.getState();
  const enabledOverlays = calendarState.overlays.filter(o => o.enabled);

  const source: OverlayEventSource = {
    goals: appState.goals.filter(g => g.status === 'active').map(g => ({
      id: g.id,
      title: g.title,
      subject: g.subject,
      deadline: g.deadline,
      color: '#8b5cf6',
    })),
    tasks: appState.tasks.filter(t => t.status !== 'archived' && t.status !== 'done').map(t => ({
      id: t.id,
      title: t.title,
      subject: t.subject,
      dueDate: t.dueDate,
      color: '#10b981',
    })),
    sessions: appState.sessions.map(s => ({
      id: s.id,
      subject: s.subject,
      topic: s.topic,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      actualMinutes: s.actualMinutes,
    })),
  };

  return buildOverlayEvents(source, enabledOverlays);
}

// ============================================================
// MONTH VIEW
// ============================================================

function renderMonthView(date: Date, events: CalendarEvent[]): string {
  const monthStart = startOfMonth(date);
  const monthEnd = endOfMonth(date);
  const firstDayOfWeek = startOfWeek(monthStart);
  const lastDayOfWeek = endOfWeek(monthEnd);

  const today = new Date();

  let html = '<div class="cal-month p-2">';

  // Weekday headers
  html += '<div class="cal-weekdays grid grid-cols-7 text-center text-xs font-medium text-[var(--color-muted)] py-1">';
  for (let i = 0; i < 7; i++) {
    const d = addDays(firstDayOfWeek, i);
    html += `<div>${d.toLocaleDateString(undefined, { weekday: 'short' })}</div>`;
  }
  html += '</div>';

  // Days
  html += '<div class="cal-days grid grid-cols-7 gap-0.5">';

  let current = new Date(firstDayOfWeek);
  while (current <= lastDayOfWeek) {
    const isCurrentMonth = current.getMonth() === date.getMonth();
    const isToday = isSameDay(current, today);
    const dayStr = current.toISOString().split('T')[0];

    // Get events for this day
    const dayEvents = events.filter(e => {
      const eventStart = startOfDay(new Date(e.start));
      const eventEnd = e.allDay ? endOfDay(new Date(e.end)) : startOfDay(new Date(e.end));
      return eventStart <= current && eventEnd >= current;
    }).slice(0, 4); // Limit visible events

    const moreCount = events.filter(e => {
      const eventStart = startOfDay(new Date(e.start));
      const eventEnd = e.allDay ? endOfDay(new Date(e.end)) : startOfDay(new Date(e.end));
      return eventStart <= current && eventEnd >= current;
    }).length - 4;

    html += `
      <button type="button" class="cal-day relative min-h-[100px] p-1.5 text-left transition-colors
        ${!isCurrentMonth ? 'bg-[var(--color-border)]/30 text-[var(--color-muted)]' : 'bg-transparent text-[var(--color-text)]'}
        ${isToday ? 'ring-2 ring-[var(--color-accent)]' : ''}
        ${calendarState.selectedEventId ? '' : 'hover:bg-[var(--color-accent-soft)]'}
        " data-day="${dayStr}" aria-label="${formatDate(current, { weekday: 'long', month: 'long', day: 'numeric' })}">
        <span class="${isToday ? 'bg-[var(--color-accent)] text-white' : ''} w-6 h-6 flex items-center justify-center rounded text-sm font-medium">${current.getDate()}</span>
        <div class="cal-day-events mt-1 space-y-0.5 overflow-hidden">
          ${dayEvents.map(e => `
            <div class="cal-event text-xs px-1.5 py-0.5 rounded truncate cursor-pointer hover:opacity-80"
              style="background-color: ${e.color}20; border-left: 2px solid ${e.color}; color: ${e.color};"
              data-event-id="${e.id}"
              title="${esc(e.title)}">${esc(e.title)}</div>
          `).join('')}
          ${moreCount > 0 ? `<div class="cal-more text-xs text-[var(--color-muted)] text-center py-0.5">+${moreCount} more</div>` : ''}
        </div>
      </button>
    `;

    current = addDays(current, 1);
  }

  html += '</div></div>';
  return html;
}

// ============================================================
// WEEK VIEW
// ============================================================

function renderWeekView(date: Date, events: CalendarEvent[]): string {
  const weekStart = startOfWeek(date);
  const today = new Date();

  // Layout events
  const layouted = layoutEvents(events);

  let html = '<div class="cal-week p-2">';

  // Header row with day labels
  html += '<div class="cal-week-header grid grid-cols-[50px_repeat(7,1fr)] gap-1">';
  html += '<div class="cal-time-gutter"></div>';
  for (let i = 0; i < 7; i++) {
    const d = addDays(weekStart, i);
    const isToday = isSameDay(d, today);
    html += `
      <div class="cal-week-day-header ${isToday ? 'bg-[var(--color-accent-soft)]' : ''} text-center py-2">
        <div class="text-sm font-medium ${isToday ? 'text-[var(--color-accent)]' : 'text-[var(--color-text)]'}">${d.toLocaleDateString(undefined, { weekday: 'short' })}</div>
        <div class="text-lg font-semibold ${isToday ? 'text-[var(--color-accent)]' : 'text-[var(--color-text)]'}">${d.getDate()}</div>
      </div>
    `;
  }
  html += '</div>';

  // Time grid
  html += '<div class="cal-week-grid relative" style="height: calc(24 * 60px);">'; // 60px per hour

  // Time gutter + all-day row
  html += '<div class="cal-all-day-row grid grid-cols-[50px_repeat(7,1fr)] gap-1 border-b border-[var(--color-border)]">';
  html += '<div class="cal-time-label text-xs text-[var(--color-muted)] text-right pr-2 pt-1">All day</div>';
  for (let i = 0; i < 7; i++) {
    const d = addDays(weekStart, i);
    const dayStr = d.toISOString().split('T')[0];
    const allDayEvents = layouted.filter(e => e.allDay && isEventOnDay(e, d));
    html += `<div class="cal-all-day-cell relative min-h-16 p-1" data-day="${dayStr}">${renderAllDayEvents(allDayEvents)}</div>`;
  }
  html += '</div>';

  // Time slots (hours)
  for (let hour = 0; hour < 24; hour++) {
    html += '<div class="cal-hour-row grid grid-cols-[50px_repeat(7,1fr)] gap-1 border-b border-[var(--color-border)]/50" style="height: 60px;">';
    html += `<div class="cal-time-label text-xs text-[var(--color-muted)] text-right pr-2 pt-1">${hour.toString().padStart(2, '0')}:00</div>`;
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i);
      const dayStr = d.toISOString().split('T')[0];
      const slotEvents = layouted.filter(e => !e.allDay && isEventInHour(e, d, hour));
      html += `<div class="cal-time-cell relative" data-day="${dayStr}" data-hour="${hour}">${renderTimeSlotEvents(slotEvents)}</div>`;
    }
    html += '</div>';
  }

  html += '</div></div>';
  return html;
}

function isEventOnDay(event: LayoutEvent, day: Date): boolean {
  const eventStart = startOfDay(new Date(event.start));
  const eventEnd = event.allDay ? endOfDay(new Date(event.end)) : startOfDay(new Date(event.end));
  return eventStart <= day && eventEnd >= day;
}

function isEventInHour(event: LayoutEvent, day: Date, hour: number): boolean {
  const eventStart = new Date(event.start);
  const eventEnd = new Date(event.end);
  const slotStart = new Date(day);
  slotStart.setHours(hour, 0, 0, 0);
  const slotEnd = new Date(slotStart.getTime() + 60 * 60 * 1000);
  return eventStart < slotEnd && eventEnd > slotStart;
}

function renderAllDayEvents(events: LayoutEvent[]): string {
  return events.map(e => `
    <div class="cal-event absolute left-1 right-1 h-6 rounded px-2 py-0.5 text-xs truncate cursor-pointer overflow-hidden"
      style="background-color: ${e.color}30; border-left: 2px solid ${e.color}; color: ${e.color}; top: ${(events.indexOf(e) * 20) + 4}px; z-index: ${e.zIndex};"
      data-event-id="${e.id}"
      title="${esc(e.title)}">${esc(e.title)}</div>
  `).join('');
}

function renderTimeSlotEvents(events: LayoutEvent[]): string {
  return events.map(e => `
    <div class="cal-event absolute rounded overflow-hidden cursor-pointer"
      style="
        left: ${e.left}%;
        width: ${e.width}%;
        top: ${e.top}px;
        height: ${e.height}px;
        background-color: ${e.color}30;
        border-left: 3px solid ${e.color};
        color: ${e.color};
        z-index: ${e.zIndex + 10};
        display: flex;
        flex-direction: column;
        padding: 2px 6px;
        font-size: 11px;
      "
      data-event-id="${e.id}"
      title="${esc(e.title)}">
      <div class="font-medium truncate">${esc(e.title)}</div>
      <div class="text-[10px] opacity-75">${formatTime(new Date(e.start), true)} - ${formatTime(new Date(e.end), true)}</div>
    </div>
  `).join('');
}

// ============================================================
// DAY VIEW
// ============================================================

function renderDayView(date: Date, events: CalendarEvent[]): string {
  const dayStart = startOfDay(date);
  const today = new Date();
  const isToday = isSameDay(date, today);

  const layouted = layoutEvents(events);

  let html = '<div class="cal-day p-2">';

  // Header
  html += `
    <div class="cal-day-header mb-4 ${isToday ? 'bg-[var(--color-accent-soft)] rounded-lg p-3' : ''}">
      <div class="text-sm text-[var(--color-muted)]">${date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div>
      ${isToday ? '<span class="inline-block mt-1 px-2 py-0.5 text-xs bg-[var(--color-accent)] text-white rounded">Today</span>' : ''}
    </div>
  `;

  // Time grid
  html += '<div class="cal-day-grid relative" style="height: calc(24 * 70px);">'; // 70px per hour on day view

  for (let hour = 0; hour < 24; hour++) {
    const slotStart = new Date(dayStart);
    slotStart.setHours(hour, 0, 0, 0);
    const slotEvents = layouted.filter(e => !e.allDay && isEventInHour(e, date, hour));

    html += `
      <div class="cal-day-hour relative border-b border-[var(--color-border)]/50" style="height: 70px;">
        <div class="cal-time-label absolute left-0 top-0 w-20 text-xs text-[var(--color-muted)] text-right pr-2 pt-1">${hour.toString().padStart(2, '0')}:00</div>
        <div class="cal-day-cell ml-20 relative h-full" data-hour="${hour}">${renderDaySlotEvents(slotEvents)}</div>
      </div>
    `;
  }

  // All day events at top
  const allDayEvents = layouted.filter(e => e.allDay);
  if (allDayEvents.length) {
    html = `<div class="cal-all-day mb-2 p-2 bg-[var(--color-panel)] rounded border border-[var(--color-border)]">${renderAllDayEvents(allDayEvents)}</div>` + html;
  }

  html += '</div></div>';
  return html;
}

function renderDaySlotEvents(events: LayoutEvent[]): string {
  // For day view, events don't overlap horizontally, so full width
  return events.map(e => `
    <div class="cal-event absolute left-0 right-0 rounded overflow-hidden cursor-pointer"
      style="
        top: ${e.top}px;
        height: ${e.height}px;
        background-color: ${e.color}20;
        border-left: 4px solid ${e.color};
        color: ${e.color};
        z-index: ${e.zIndex + 10};
        display: flex;
        flex-direction: column;
        padding: 4px 10px;
        font-size: 13px;
      "
      data-event-id="${e.id}"
      title="${esc(e.title)}">
      <div class="font-medium truncate">${esc(e.title)}</div>
      <div class="text-xs opacity-75">${formatTime(new Date(e.start), true)} - ${formatTime(new Date(e.end), true)}${e.location ? ' • ' + esc(e.location) : ''}</div>
    </div>
  `).join('');
}

// ============================================================
// TITLE & COUNTER
// ============================================================

function updateTitle(): void {
  if (!calendarRoot) return;
  const titleEl = calendarRoot.querySelector('#cal-title')!;
  const date = calendarState.currentDate;

  switch (calendarState.view) {
    case 'month':
      titleEl.textContent = date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      break;
    case 'week': {
      const weekStart = startOfWeek(date);
      const weekEnd = endOfWeek(date);
      titleEl.textContent = `${formatDate(weekStart)} - ${formatDate(weekEnd)}`;
      break;
    }
    case 'day':
      titleEl.textContent = date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      break;
  }
}

function updateEventCount(): void {
  if (!calendarRoot) return;
  const countEl = calendarRoot.querySelector('#cal-event-count')!;
  const view = calendarState.view;
  const date = calendarState.currentDate;

  let rangeStart: Date, rangeEnd: Date;
  switch (view) {
    case 'month': rangeStart = startOfMonth(date); rangeEnd = endOfMonth(date); break;
    case 'week': rangeStart = startOfWeek(date); rangeEnd = endOfWeek(date); break;
    case 'day': rangeStart = startOfDay(date); rangeEnd = endOfDay(date); break;
  }

  const manualCount = getEventsInRange(calendarState.events, rangeStart, rangeEnd).length;
  countEl.textContent = `${manualCount} event${manualCount !== 1 ? 's' : ''}`;
}

// ============================================================
// NOW INDICATOR
// ============================================================

function startNowIndicator(): void {
  updateNowIndicator();
  refreshInterval = window.setInterval(updateNowIndicator, 60000); // every minute
}

function updateNowIndicator(): void {
  if (!calendarRoot) return;

  const now = new Date();
  const view = calendarState.view;
  const date = calendarState.currentDate;
  const indicator = calendarRoot.querySelector('#now-indicator') as HTMLElement;

  if (view === 'month') {
    indicator?.classList.add('hidden');
    return;
  }

  const isToday = view === 'day'
    ? isSameDay(date, now)
    : now >= startOfWeek(date) && now <= endOfWeek(date);

  if (!isToday) {
    indicator?.classList.add('hidden');
    return;
  }

  indicator?.classList.remove('hidden');

  // Calculate position
  const minutesSinceMidnight = now.getHours() * 60 + now.getMinutes();
  const slotHeight = view === 'week' ? 60 : 70;
  const top = (minutesSinceMidnight / 60) * slotHeight;

  if (indicator) {
    indicator.style.top = `${top}px`;
  }
}

// ============================================================
// NAVIGATION
// ============================================================

function navigate(direction: 'prev' | 'next'): void {
  const date = calendarState.currentDate;
  switch (calendarState.view) {
    case 'month':
      calendarState.currentDate = addMonths(date, direction === 'next' ? 1 : -1);
      break;
    case 'week':
      calendarState.currentDate = addWeeks(date, direction === 'next' ? 1 : -1);
      break;
    case 'day':
      calendarState.currentDate = addDays(date, direction === 'next' ? 1 : -1);
      break;
  }
  updateURL();
  renderCalendar();
  updateTitle();
  updateEventCount();
}

function goToToday(): void {
  calendarState.currentDate = new Date();
  updateURL();
  renderCalendar();
  updateTitle();
  updateEventCount();
}

function setView(view: CalendarView): void {
  calendarState.view = view;
  updateURL();
  renderCalendar();
  updateTitle();
  updateEventCount();
}

function updateURL(): void {
  const params = new URLSearchParams();
  params.set('view', calendarState.view);
  params.set('date', calendarState.currentDate.toISOString().split('T')[0]);
  router.navigate('workspace', Object.fromEntries(params));
}

// ============================================================
// EVENT INTERACTIONS
// ============================================================

function attachGridListeners(gridEl: HTMLElement): void {
  // Day clicks (month view)
  gridEl.querySelectorAll<HTMLElement>('.cal-day').forEach(dayEl => {
    dayEl.addEventListener('click', (e) => {
      if (e.target === dayEl || (e.target as HTMLElement).closest('.cal-day') === dayEl) {
        const dayStr = dayEl.dataset.day!;
        calendarState.currentDate = new Date(dayStr);
        setView('day');
      }
    });
    dayEl.addEventListener('dblclick', (e) => {
      if (e.target === dayEl) {
        const dayStr = dayEl.dataset.day!;
        openEventDialog(new Date(dayStr));
      }
    });
  });

  // Time cell clicks (week/day view) - create event
  gridEl.querySelectorAll<HTMLElement>('.cal-time-cell, .cal-day-cell').forEach(cellEl => {
    cellEl.addEventListener('click', (e) => {
      if (e.target === cellEl || (e.target as HTMLElement).classList.contains('cal-time-cell') || (e.target as HTMLElement).classList.contains('cal-day-cell')) {
        const dayStr = cellEl.dataset.day!;
        const hour = parseInt(cellEl.dataset.hour || '0', 10);
        const start = new Date(dayStr);
        start.setHours(hour, 0, 0, 0);
        openEventDialog(start);
      }
    });
    cellEl.addEventListener('dblclick', (e) => {
      if (e.target === cellEl) {
        const dayStr = cellEl.dataset.day!;
        const hour = parseInt(cellEl.dataset.hour || '0', 10);
        const start = new Date(dayStr);
        start.setHours(hour, 0, 0, 0);
        openEventDialog(start);
      }
    });
  });

  // Event clicks
  gridEl.querySelectorAll<HTMLElement>('.cal-event').forEach(eventEl => {
    eventEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const eventId = eventEl.dataset.eventId!;
      openEventDialog(undefined, eventId);
    });
  });

  // All-day cells
  gridEl.querySelectorAll<HTMLElement>('.cal-all-day-cell').forEach(cellEl => {
    cellEl.addEventListener('click', (e) => {
      if (e.target === cellEl) {
        const dayStr = cellEl.dataset.day!;
        openEventDialog(new Date(dayStr), undefined, true);
      }
    });
  });
}

// ============================================================
// EVENT DIALOG
// ============================================================

function openEventDialog(start?: Date, eventId?: string, allDay = false): void {
  const isNew = !eventId;
  const event = eventId ? calendarState.events.find(e => e.id === eventId) : null;

  const startDate = event ? new Date(event.start) : (start || new Date());
  const endDate = event ? new Date(event.end) : new Date(startDate.getTime() + 60 * 60 * 1000);

  const { body, close } = openDialog(isNew ? 'New Event' : 'Edit Event', { wide: true });

  const recurrenceOptions = event?.recurrence ? `
    <div class="mb-4 p-3 bg-[var(--color-panel)] rounded border border-[var(--color-border)]">
      <label class="flex items-center gap-2 mb-2"><input type="checkbox" id="edit-recurring" class="w-4 h-4 accent-[var(--color-accent)]" ${event.recurrence ? 'checked' : ''} /> Recurring event</label>
      <div id="recurrence-fields" class="${event.recurrence ? '' : 'hidden'} space-y-2">
        <div class="grid gap-2 sm:grid-cols-2">
          <select id="recur-freq" class="px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded">
            <option value="daily" ${event.recurrence?.freq === 'daily' ? 'selected' : ''}>Daily</option>
            <option value="weekly" ${event.recurrence?.freq === 'weekly' ? 'selected' : ''}>Weekly</option>
            <option value="monthly" ${event.recurrence?.freq === 'monthly' ? 'selected' : ''}>Monthly</option>
          </select>
          <input type="number" id="recur-interval" value="${event.recurrence?.interval || 1}" min="1" max="99" class="px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded" placeholder="Every N" />
        </div>
        <div id="weekly-days" class="${event.recurrence?.freq === 'weekly' ? '' : 'hidden'}">
          <label class="text-sm text-[var(--color-muted)]">Days:</label>
          <div class="flex flex-wrap gap-2 mt-1">
            ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => `
              <label class="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" value="${i}" ${event.recurrence?.byDay?.includes(i) ? 'checked' : ''} class="w-4 h-4 accent-[var(--color-accent)]" /> ${d}
              </label>
            `).join('')}
          </div>
        </div>
        <div class="grid gap-2 sm:grid-cols-2">
          <input type="date" id="recur-end-date" value="${event.recurrence?.endDate ? new Date(event.recurrence.endDate).toISOString().split('T')[0] : ''}" class="px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded" />
          <input type="number" id="recur-count" value="${event.recurrence?.count || ''}" min="1" max="999" class="px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded" placeholder="Max occurrences" />
        </div>
      </div>
    </div>
  ` : '';

  body.innerHTML = `
    <form id="event-form" class="space-y-4">
      <div>
        <label class="block text-sm font-medium mb-1">Title *</label>
        <input type="text" id="evt-title" value="${esc(event?.title || '')}" required class="w-full px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="block text-sm font-medium mb-1">Start</label>
          <input type="datetime-local" id="evt-start" value="${formatDateTimeLocal(startDate)}" class="w-full px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">End</label>
          <input type="datetime-local" id="evt-end" value="${formatDateTimeLocal(endDate)}" class="w-full px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
        </div>
      </div>

      <div class="flex items-center gap-3">
        <label class="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" id="evt-allday" ${event?.allDay || allDay ? 'checked' : ''} class="w-4 h-4 accent-[var(--color-accent)]" />
          <span class="text-sm">All day</span>
        </label>
        <div class="flex-1"></div>
        <label class="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" id="evt-notify" ${event?.reminder ? 'checked' : ''} class="w-4 h-4 accent-[var(--color-accent)]" />
          <span class="text-sm">Reminder</span>
        </label>
      </div>

      <div id="reminder-fields" class="${event?.reminder ? '' : 'hidden'}">
        <select id="evt-reminder" class="w-full px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded">
          <option value="0" ${event?.reminder?.minutesBefore === 0 ? 'selected' : ''}>At time of event</option>
          <option value="5" ${event?.reminder?.minutesBefore === 5 ? 'selected' : ''}>5 minutes before</option>
          <option value="15" ${event?.reminder?.minutesBefore === 15 ? 'selected' : ''}>15 minutes before</option>
          <option value="30" ${event?.reminder?.minutesBefore === 30 ? 'selected' : ''}>30 minutes before</option>
          <option value="60" ${event?.reminder?.minutesBefore === 60 ? 'selected' : ''}>1 hour before</option>
          <option value="1440" ${event?.reminder?.minutesBefore === 1440 ? 'selected' : ''}>1 day before</option>
        </select>
      </div>

      <div>
        <label class="block text-sm font-medium mb-1">Color</label>
        <div class="flex flex-wrap gap-2">
          ${CALENDAR_COLORS.map(c => `
            <button type="button" class="color-swatch w-8 h-8 rounded border-2 ${c === (event?.color || CALENDAR_COLORS[0]) ? 'border-white ring-2 ring-[var(--color-accent)]' : 'border-transparent'}" style="background-color: ${c}" data-color="${c}" aria-label="Color ${c}"></button>
          `).join('')}
        </div>
      </div>

      <div>
        <label class="block text-sm font-medium mb-1">Location</label>
        <input type="text" id="evt-location" value="${esc(event?.location || '')}" placeholder="Where?" class="w-full px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
      </div>

      <div>
        <label class="block text-sm font-medium mb-1">Notes</label>
        <textarea id="evt-notes" rows="3" class="w-full px-3 py-2 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">${esc(event?.notes || '')}</textarea>
      </div>

      ${recurrenceOptions}

      <div class="flex justify-end gap-2 pt-4 border-t border-[var(--color-border)]">
        ${!isNew ? `<button type="button" id="evt-delete" class="btn-danger btn-sm">Delete</button>` : ''}
        <button type="button" class="btn-secondary" data-close>Cancel</button>
        <button type="submit" class="btn-primary">${isNew ? 'Create' : 'Save'}</button>
      </div>
    </form>
  `;

  icons();

  // Color swatch selection
  body.querySelectorAll<HTMLElement>('.color-swatch').forEach(swatch => {
    swatch.addEventListener('click', () => {
      body.querySelectorAll<HTMLElement>('.color-swatch').forEach(s => s.classList.remove('border-white', 'ring-2', 'ring-[var(--color-accent)]'));
      swatch.classList.add('border-white', 'ring-2', 'ring-[var(--color-accent)]');
    });
  });

  // All-day toggle
  const allDayInput = body.querySelector('#evt-allday') as HTMLInputElement;
  const startInput = body.querySelector('#evt-start') as HTMLInputElement;
  const endInput = body.querySelector('#evt-end') as HTMLInputElement;
  allDayInput?.addEventListener('change', () => {
    if (allDayInput.checked) {
      startInput.type = 'date';
      endInput.type = 'date';
      startInput.value = startInput.value.split('T')[0];
      endInput.value = endInput.value.split('T')[0];
    } else {
      startInput.type = 'datetime-local';
      endInput.type = 'datetime-local';
    }
  });

  // Reminder toggle
  const notifyInput = body.querySelector('#evt-notify') as HTMLInputElement;
  const reminderFields = body.querySelector('#reminder-fields') as HTMLElement;
  notifyInput?.addEventListener('change', () => {
    reminderFields.classList.toggle('hidden', !notifyInput.checked);
  });

  // Recurring toggle
  const recurringInput = body.querySelector('#edit-recurring') as HTMLInputElement;
  const recurrenceFields = body.querySelector('#recurrence-fields') as HTMLElement;
  const freqSelect = body.querySelector('#recur-freq') as HTMLSelectElement;
  const weeklyDays = body.querySelector('#weekly-days') as HTMLElement;

  recurringInput?.addEventListener('change', () => {
    recurrenceFields.classList.toggle('hidden', !recurringInput.checked);
  });

  freqSelect?.addEventListener('change', () => {
    weeklyDays.classList.toggle('hidden', freqSelect.value !== 'weekly');
  });

  // Form submit
  body.querySelector('#event-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveEventFromForm(body, event?.id);
    close();
  });

  // Delete
  body.querySelector('#evt-delete')?.addEventListener('click', async () => {
    if (eventId && await confirmDialog('Delete this event?')) {
      await deleteEvent(eventId);
      close();
    }
  });

  // Cancel
  body.querySelector('[data-close]')?.addEventListener('click', close);
}

function formatDateTimeLocal(date: Date): string {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

async function saveEventFromForm(body: HTMLElement, existingId?: string): Promise<void> {
  const title = (body.querySelector('#evt-title') as HTMLInputElement).value.trim();
  if (!title) { toastError('Title is required'); return; }

  const allDay = (body.querySelector('#evt-allday') as HTMLInputElement).checked;
  const startStr = (body.querySelector('#evt-start') as HTMLInputElement).value;
  const endStr = (body.querySelector('#evt-end') as HTMLInputElement).value;

  let start: Date, end: Date;
  if (allDay) {
    start = new Date(startStr + 'T00:00:00');
    end = new Date(endStr + 'T23:59:59');
  } else {
    start = new Date(startStr);
    end = new Date(endStr);
  }

  if (end <= start) { toastError('End must be after start'); return; }

  const color = body.querySelector('.color-swatch.ring-2')?.getAttribute('data-color') || getRandomColor();
  const location = (body.querySelector('#evt-location') as HTMLInputElement).value.trim();
  const notes = (body.querySelector('#evt-notes') as HTMLTextAreaElement).value.trim();

  let recurrence: RecurrenceRule | undefined;
  if ((body.querySelector('#edit-recurring') as HTMLInputElement)?.checked) {
    const freq = (body.querySelector('#recur-freq') as HTMLSelectElement).value as RecurrenceRule['freq'];
    const interval = parseInt((body.querySelector('#recur-interval') as HTMLInputElement).value, 10) || 1;
    const endDateStr = (body.querySelector('#recur-end-date') as HTMLInputElement).value;
    const countStr = (body.querySelector('#recur-count') as HTMLInputElement).value;

    recurrence = { freq, interval };
    if (freq === 'weekly') {
      recurrence.byDay = Array.from(body.querySelectorAll<HTMLElement>('#weekly-days input:checked')).map(cb => parseInt((cb as HTMLInputElement).value, 10));
    }
    if (freq === 'monthly') {
      recurrence.byMonthDay = start.getDate();
    }
    if (endDateStr) recurrence.endDate = new Date(endDateStr).getTime();
    if (countStr) recurrence.count = parseInt(countStr, 10);
  }

  let reminder: ReminderRule | undefined;
  if ((body.querySelector('#evt-notify') as HTMLInputElement)?.checked) {
    reminder = { minutesBefore: parseInt((body.querySelector('#evt-reminder') as HTMLSelectElement).value, 10), notified: false };
  }

  const event: CalendarEvent = {
    id: existingId || `event:${uid()}`,
    title,
    start: start.getTime(),
    end: end.getTime(),
    allDay,
    color,
    location: location || undefined,
    notes: notes || undefined,
    recurrence,
    reminder,
    source: 'manual',
    createdAt: existingId ? calendarState.events.find(e => e.id === existingId)?.createdAt || Date.now() : Date.now(),
    updatedAt: Date.now(),
  };

  await saveEvent(event);
  toastSuccess(existingId ? 'Event updated' : 'Event created');
}

// ============================================================
// QUICK ADD BAR
// ============================================================

function setupQuickAdd(root: HTMLElement): void {
  const input = root.querySelector('#quick-add-input') as HTMLInputElement;
  const preview = root.querySelector('#quick-add-preview') as HTMLElement;
  const confirmBtn = root.querySelector('#quick-add-confirm') as HTMLButtonElement;
  const cancelBtn = root.querySelector('#quick-add-cancel') as HTMLButtonElement;

  input?.addEventListener('input', debounce(() => {
    calendarState.quickAddText = input.value;
    const parsed = parseQuickAdd(input.value);
    calendarState.quickAddParsed = parsed;

    if (parsed.success) {
      preview.textContent = `→ ${parsed.title} • ${formatDate(parsed.start)} ${parsed.allDay ? '' : formatTime(parsed.start, true) + ' - ' + formatTime(parsed.end, true)}`;
      preview.classList.remove('hidden');
      confirmBtn.disabled = false;
    } else {
      preview.classList.add('hidden');
      confirmBtn.disabled = true;
    }
  }, 200));

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && calendarState.quickAddParsed?.success) {
      addQuickAddEvent();
    } else if (e.key === 'Escape') {
      closeQuickAdd();
    }
  });

  confirmBtn?.addEventListener('click', addQuickAddEvent);
  cancelBtn?.addEventListener('click', closeQuickAdd);
}

function openQuickAdd(): void {
  const bar = calendarRoot?.querySelector('#quick-add-bar') as HTMLElement;
  const input = calendarRoot?.querySelector('#quick-add-input') as HTMLInputElement;
  bar?.classList.remove('hidden');
  input?.focus();
}

function closeQuickAdd(): void {
  const bar = calendarRoot?.querySelector('#quick-add-bar') as HTMLElement;
  const input = calendarRoot?.querySelector('#quick-add-input') as HTMLInputElement;
  bar?.classList.add('hidden');
  input.value = '';
  calendarState.quickAddText = '';
  calendarState.quickAddParsed = null;
}

async function addQuickAddEvent(): Promise<void> {
  if (!calendarState.quickAddParsed?.success) return;

  const parsed = calendarState.quickAddParsed;
  const event: CalendarEvent = {
    id: `event:${uid()}`,
    title: parsed.title,
    start: parsed.start.getTime(),
    end: parsed.end.getTime(),
    allDay: parsed.allDay,
    color: getRandomColor(),
    source: 'manual',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  await saveEvent(event);
  closeQuickAdd();
  toastSuccess('Event added');
}

// ============================================================
// ICS IMPORT/EXPORT
// ============================================================

function exportICS(): void {
  const ics = eventsToICS(calendarState.events);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `studyhub-calendar-${new Date().toISOString().split('T')[0]}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  toastSuccess('Calendar exported');
}

function importICS(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.ics,.ical,.icalendar';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    const events = parseICS(text);

    if (!events.length) return toastError('No valid events found in file');

    // Assign new IDs and save
    for (const event of events) {
      event.id = `event:${uid()}`;
      event.source = 'manual';
      event.createdAt = Date.now();
      event.updatedAt = Date.now();
      await db.put('workspace', event.id, event);
    }

    await loadEvents();
    renderCalendar();
    updateEventCount();
    toastSuccess(`Imported ${events.length} event${events.length !== 1 ? 's' : ''}`);
  };
  input.click();
}

// ============================================================
// OVERLAY TOGGLES
// ============================================================

function setupOverlayToggles(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('[data-overlay]').forEach(cb => {
    cb.addEventListener('change', () => {
      const overlayId = (cb as HTMLInputElement).dataset.overlay!;
      const overlay = calendarState.overlays.find(o => o.id === overlayId);
      if (overlay) {
        overlay.enabled = (cb as HTMLInputElement).checked;
        renderCalendar();
        updateEventCount();
      }
    });
  });
}

// ============================================================
// MINI MONTH PICKER
// ============================================================

function setupMiniMonth(root: HTMLElement): void {
  const titleEl = root.querySelector('#cal-title') as HTMLElement;
  const miniMonth = root.querySelector('#mini-month') as HTMLElement;

  titleEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    renderMiniMonth(miniMonth);
    miniMonth.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!miniMonth.contains(e.target as Node) && e.target !== titleEl) {
      miniMonth.classList.add('hidden');
    }
  });
}

function renderMiniMonth(container: HTMLElement): void {
  const date = calendarState.currentDate;
  const monthStart = startOfMonth(date);
  const firstDayOfWeek = startOfWeek(monthStart);

  let html = '<div class="cal-mini-month">';

  // Header with month/year and nav
  html += `<div class="flex items-center justify-between mb-2">
    <button class="btn-ghost p-1" data-mini-prev><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
    <span class="font-medium">${date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
    <button class="btn-ghost p-1" data-mini-next><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
  </div>`;

  // Weekdays
  html += '<div class="grid grid-cols-7 text-center text-xs text-[var(--color-muted)] mb-1">';
  for (let i = 0; i < 7; i++) {
    html += `<div>${addDays(firstDayOfWeek, i).toLocaleDateString(undefined, { weekday: 'narrow' })}</div>`;
  }
  html += '</div>';

  // Days
  html += '<div class="grid grid-cols-7 gap-0.5">';
  let current = new Date(firstDayOfWeek);
  const today = new Date();
  const selectedStr = date.toISOString().split('T')[0];

  for (let i = 0; i < 42; i++) {
    const isCurrentMonth = current.getMonth() === date.getMonth();
    const isToday = isSameDay(current, today);
    const isSelected = current.toISOString().split('T')[0] === selectedStr;
    const dayStr = current.toISOString().split('T')[0];

    html += `
      <button type="button" class="w-8 h-8 rounded text-sm transition-colors
        ${!isCurrentMonth ? 'text-[var(--color-muted)]/50' : 'text-[var(--color-text)]'}
        ${isToday ? 'ring-2 ring-[var(--color-accent)]' : ''}
        ${isSelected ? 'bg-[var(--color-accent)] text-white' : 'hover:bg-[var(--color-accent-soft)]'}"
        data-mini-day="${dayStr}">${current.getDate()}</button>
    `;
    current = addDays(current, 1);
  }

  html += '</div></div>';
  container.innerHTML = html;
  icons();

  // Mini month listeners
  container.querySelector('[data-mini-prev]')?.addEventListener('click', () => {
    calendarState.currentDate = addMonths(calendarState.currentDate, -1);
    renderMiniMonth(container);
    updateTitle();
    renderCalendar();
    updateEventCount();
  });
  container.querySelector('[data-mini-next]')?.addEventListener('click', () => {
    calendarState.currentDate = addMonths(calendarState.currentDate, 1);
    renderMiniMonth(container);
    updateTitle();
    renderCalendar();
    updateEventCount();
  });
  container.querySelectorAll<HTMLElement>('[data-mini-day]').forEach(btn => {
    btn.addEventListener('click', () => {
      calendarState.currentDate = new Date(btn.dataset.miniDay!);
      container.classList.add('hidden');
      updateTitle();
      renderCalendar();
      updateEventCount();
    });
  });
}

// ============================================================
// KEYBOARD NAVIGATION
// ============================================================

function setupKeyboardNavigation(root: HTMLElement): void {
  root.addEventListener('keydown', (e) => {
    // Don't interfere with inputs
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        navigate('prev');
        break;
      case 'ArrowRight':
        e.preventDefault();
        navigate('next');
        break;
      case 'ArrowUp':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          switch (calendarState.view) {
            case 'month': setView('week'); break;
            case 'week': setView('day'); break;
          }
        }
        break;
      case 'ArrowDown':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          switch (calendarState.view) {
            case 'day': setView('week'); break;
            case 'week': setView('month'); break;
          }
        }
        break;
      case 't':
        if (!e.ctrlKey && !e.metaKey) goToToday();
        break;
      case 'n':
        if (!e.ctrlKey && !e.metaKey) openEventDialog();
        break;
      case '/':
        if (!e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          openQuickAdd();
        }
        break;
      case 'Escape':
        closeQuickAdd();
        break;
    }
  });
}

// ============================================================
// EVENT LISTENERS
// ============================================================

function setupEventListeners(root: HTMLElement): void {
  // Navigation
  root.querySelector('#cal-today')?.addEventListener('click', goToToday);
  root.querySelector('#cal-prev')?.addEventListener('click', () => navigate('prev'));
  root.querySelector('#cal-next')?.addEventListener('click', () => navigate('next'));

  // View switcher
  root.querySelector('#cal-view')?.addEventListener('change', (e) => {
    setView((e.target as HTMLSelectElement).value as CalendarView);
  });

  // New event
  root.querySelector('#cal-new-event')?.addEventListener('click', () => openEventDialog());

  // ICS import/export
  root.querySelector('#cal-import')?.addEventListener('click', importICS);
  root.querySelector('#cal-export')?.addEventListener('click', exportICS);

  // Quick add
  setupQuickAdd(root);

  // Overlay toggles
  setupOverlayToggles(root);

  // Mini month
  setupMiniMonth(root);

  // Keyboard
  setupKeyboardNavigation(root);

  // Cleanup on unmount
  const observer = new MutationObserver(() => {
    if (!calendarRoot?.isConnected) {
      if (refreshInterval) clearInterval(refreshInterval);
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}