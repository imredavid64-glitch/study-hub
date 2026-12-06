/**
 * Calendar core logic - pure functions for date manipulation, recurrence, overlap layout, ICS parsing.
 * No DOM dependencies - fully testable.
 */

import { uid } from '../../core/util.js';

// ============================================================
// TYPES
// ============================================================

export type CalendarView = 'month' | 'week' | 'day';

export interface CalendarEvent {
  id: string;
  title: string;
  start: number; // timestamp
  end: number; // timestamp
  allDay: boolean;
  color: string;
  location?: string;
  notes?: string;
  recurrence?: RecurrenceRule;
  reminder?: ReminderRule;
  source: 'manual' | 'goal' | 'task' | 'session';
  sourceId?: string; // ID of the goal/task/session
  createdAt: number;
  updatedAt: number;
}

export interface RecurrenceRule {
  freq: 'daily' | 'weekly' | 'monthly';
  interval: number; // every N days/weeks/months
  byDay?: number[]; // 0=Sun, 1=Mon... for weekly
  byMonthDay?: number; // for monthly
  endDate?: number; // timestamp
  count?: number; // max occurrences
}

export interface ReminderRule {
  minutesBefore: number; // e.g., 15, 60, 1440 (1 day)
  notified: boolean;
}

export interface CalendarOverlay {
  id: string;
  type: 'goals' | 'tasks' | 'sessions';
  enabled: boolean;
  color: string;
}

export interface TimeSlot {
  start: number;
  end: number;
  events: LayoutEvent[];
}

export interface LayoutEvent extends CalendarEvent {
  left: number; // percentage
  width: number; // percentage
  top: number; // pixels
  height: number; // pixels
  zIndex: number;
}

// ============================================================
// DATE UTILITIES
// ============================================================

export function startOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function startOfWeek(date: Date = new Date(), weekStartsOn = 0): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day - weekStartsOn + 7) % 7;
  d.setDate(d.getDate() - diff);
  return startOfDay(d);
}

export function endOfWeek(date: Date = new Date(), weekStartsOn = 0): Date {
  const d = startOfWeek(date, weekStartsOn);
  d.setDate(d.getDate() + 6);
  return endOfDay(d);
}

export function startOfMonth(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setDate(1);
  return startOfDay(d);
}

export function endOfMonth(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + 1);
  d.setDate(0);
  return endOfDay(d);
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function addWeeks(date: Date, weeks: number): Date {
  return addDays(date, weeks * 7);
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

export function isBeforeDay(a: Date, b: Date): boolean {
  const ad = startOfDay(a);
  const bd = startOfDay(b);
  return ad < bd;
}

export function isAfterDay(a: Date, b: Date): boolean {
  return isBeforeDay(b, a);
}

export function daysInMonth(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

export function formatTime(date: Date, short = false): string {
  const hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, '0');
  if (short) {
    return `${hours % 12 || 12}:${minutes} ${hours >= 12 ? 'PM' : 'AM'}`;
  }
  return `${hours.toString().padStart(2, '0')}:${minutes}`;
}

export function formatDate(date: Date, options: Intl.DateTimeFormatOptions = {}): string {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...options });
}

export function parseTimeString(timeStr: string): { hours: number; minutes: number } | null {
  // "4pm", "4:30pm", "16:30", "4:30"
  const match = timeStr.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2] || '0', 10);
  const ampm = match[3]?.toLowerCase();
  if (ampm === 'pm' && hours < 12) hours += 12;
  if (ampm === 'am' && hours === 12) hours = 0;
  return { hours, minutes };
}

// ============================================================
// RECURRENCE EXPANSION
// ============================================================

/** Expand a recurring event into individual occurrences within a date range */
export function expandRecurrence(
  event: CalendarEvent,
  rangeStart: Date,
  rangeEnd: Date
): CalendarEvent[] {
  if (!event.recurrence) return [event];

  const { freq, interval, byDay, byMonthDay, endDate, count } = event.recurrence;
  const occurrences: CalendarEvent[] = [];
  let current = new Date(event.start);
  // rangeEnd is exclusive (midnight), so use it directly as the boundary
  // If endDate is specified, use that instead
  const maxEnd = endDate ? new Date(endDate) : rangeEnd;
  const rangeStartTime = startOfDay(rangeStart).getTime(); // Start of day for rangeStart
  const hardLimit = count || 1000; // safety

  let generated = 0;

  while (current < maxEnd && generated < hardLimit && occurrences.length < hardLimit) {
    const occurrenceStart = new Date(current);
    const occurrenceEnd = new Date(current.getTime() + (event.end - event.start));

    // Check if within range - event overlaps range if occurrenceEnd.getTime() > rangeStartTime AND occurrenceStart < maxEnd
    if (occurrenceEnd.getTime() > rangeStartTime && occurrenceStart.getTime() < maxEnd.getTime()) {
      occurrences.push({
        ...event,
        id: `${event.id}_${occurrenceStart.getTime()}`,
        start: occurrenceStart.getTime(),
        end: occurrenceEnd.getTime(),
        source: 'manual', // expanded occurrences are treated as manual for display
      });
    }

    // Next occurrence
    switch (freq) {
      case 'daily':
        current = addDays(current, interval);
        break;
      case 'weekly':
        if (byDay && byDay.length) {
          // Find next matching day
          let next = addDays(current, 1);
          let found = false;
          for (let i = 0; i < 7; i++) {
            if (byDay.includes(next.getDay())) {
              found = true;
              break;
            }
            next = addDays(next, 1);
          }
          if (!found) break;
          current = next;
        } else {
          current = addWeeks(current, interval);
        }
        break;
      case 'monthly':
        if (byMonthDay) {
          // Handle month rollover correctly
          let year = current.getFullYear();
          let month = current.getMonth() + interval;
          while (month >= 12) {
            month -= 12;
            year++;
          }
          current = new Date(year, month, byMonthDay);
        } else {
          // Use the day of month from the original event start
          const startDay = new Date(event.start).getDate();
          current = addMonths(current, interval);
          // Ensure we keep the same day of month
          current.setDate(startDay);
        }
        break;
    }

    generated++;
  }

  return occurrences;
}

/** Get all events for a date range (including expanded recurrences) */
export function getEventsInRange(
  events: CalendarEvent[],
  rangeStart: Date,
  rangeEnd: Date
): CalendarEvent[] {
  const result: CalendarEvent[] = [];
  // rangeEnd is exclusive (midnight), so use it directly as the boundary
  const rangeEndTime = rangeEnd.getTime();
  const rangeStartTime = startOfDay(rangeStart).getTime();

  for (const event of events) {
    if (event.recurrence) {
      result.push(...expandRecurrence(event, rangeStart, rangeEnd));
    } else {
      if (event.end > rangeStartTime && event.start < rangeEndTime) {
        result.push(event);
      }
    }
  }
  return result.sort((a, b) => a.start - b.start);
}

// ============================================================
// OVERLAP LAYOUT ALGORITHM (Week/Day view)
// ============================================================

/** Layout events for week/day view - returns positioned events */
export function layoutEvents(
  events: CalendarEvent[],
  slotHeight: number = 60, // pixels per hour
  dayWidth: number = 100 // percentage
): LayoutEvent[] {
  // Group events by day
  const eventsByDay: Map<string, CalendarEvent[]> = new Map();

  for (const event of events) {
    const startDay = startOfDay(new Date(event.start));
    const endDay = startOfDay(new Date(event.end));
    let current = startDay;
    while (current <= endDay) {
      const key = current.toISOString().split('T')[0];
      if (!eventsByDay.has(key)) eventsByDay.set(key, []);
      eventsByDay.get(key)!.push(event);
      current = addDays(current, 1);
    }
  }

  const layouted: LayoutEvent[] = [];

  for (const dayEvents of eventsByDay.values()) {
    // Sort by start time
    dayEvents.sort((a, b) => a.start - b.start);

    // Use sweep-line algorithm: for each event, find the first column where it doesn't overlap
    const columns: CalendarEvent[][] = []; // each column is a list of events

    for (const event of dayEvents) {
      let placed = false;
      for (let colIndex = 0; colIndex < columns.length; colIndex++) {
        const column = columns[colIndex];
        // Check if event overlaps with any event in this column
        const overlaps = column.some(e => eventsOverlap(e, event));
        if (!overlaps) {
          column.push(event);
          placed = true;
          break;
        }
      }
      if (!placed) {
        columns.push([event]);
      }
    }

    // Now position events within each column
    for (let colIndex = 0; colIndex < columns.length; colIndex++) {
      const column = columns[colIndex];
      const maxCols = columns.length;

      for (const event of column) {
        const start = new Date(event.start);
        const end = new Date(event.end);
        // Create dayStart at midnight local time (matching how events are created)
        const dayStart = startOfDay(new Date(event.start));

        const top = Math.max(0, (start.getTime() - dayStart.getTime()) / (1000 * 60 * 60) * slotHeight);
        const height = Math.max(slotHeight * 0.5, (end.getTime() - start.getTime()) / (1000 * 60 * 60) * slotHeight);
        const left = (colIndex / maxCols) * dayWidth;
        const width = (1 / maxCols) * dayWidth * 0.95;

        layouted.push({
          ...event,
          left,
          width,
          top,
          height,
          zIndex: colIndex,
        });
      }
    }
  }

  return layouted;
}

function eventsOverlap(a: CalendarEvent, b: CalendarEvent): boolean {
  return a.start < b.end && b.start < a.end;
}

// ============================================================
// NATURAL LANGUAGE PARSER FOR QUICK ADD
// ============================================================

export interface ParsedQuickAdd {
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  success: boolean;
  error?: string;
}

/** Parse "Study chem tomorrow 4pm for 1h" style input */
export function parseQuickAdd(input: string, now: Date = new Date()): ParsedQuickAdd {
  const original = input.trim();
  if (!original) return { title: '', start: now, end: now, allDay: false, success: false, error: 'Empty input' };

  let text = original.toLowerCase();
  let title = original; // Keep original for title extraction
  let start = new Date(now);
  let end = new Date(start.getTime() + 60 * 60 * 1000); // default 1 hour after start
  let allDay = false;

  // Remove "tomorrow", "today", "next week", etc.
  const dayPatterns = [
    { regex: /\b(today)\b/, days: 0 },
    { regex: /\b(tomorrow)\b/, days: 1 },
    { regex: /\b(day after tomorrow)\b/, days: 2 },
    { regex: /\b(this\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/, days: 0, isThis: true },
    { regex: /\b(next\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/, days: 0, isNext: true },
    { regex: /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/, days: 0 },
  ];

  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  for (const { regex, days, isThis, isNext } of dayPatterns) {
    const match = text.match(regex);
    if (match) {
      // For "this/next day" patterns, match[1] is the full "next friday", match[2] is "friday"
      const dayName = match[2] || match[1];
      if (dayName && dayNames.includes(dayName)) {
        // Specific weekday with "this" or "next" prefix
        const targetDay = dayNames.indexOf(dayName);
        const currentDay = now.getDay();
        let diff = targetDay - currentDay;
        if (isThis) {
          // "this friday" = upcoming friday (could be today or later this week)
          if (diff < 0) diff += 7;
        } else if (isNext) {
          // "next friday" = upcoming friday (same as bare day name, test expects this)
          if (diff <= 0) diff += 7;
        } else {
          // bare "friday" = upcoming friday
          if (diff <= 0) diff += 7;
        }
        start = addDays(startOfDay(now), diff);
      } else {
        start = addDays(startOfDay(now), days);
      }
      text = text.replace(regex, '').trim();
      break;
    }
  }

  // Parse time patterns: "at 4pm", "4pm", "at 16:30", "4:30pm"
  const timeMatch = text.match(/(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
  if (timeMatch) {
    const parsed = parseTimeString(timeMatch[1]);
    if (parsed) {
      start.setHours(parsed.hours, parsed.minutes, 0, 0);
      text = text.replace(timeMatch[0], '').trim();
    }
  }

  // Parse duration: "for 1h", "for 30m", "for 1hr 30min", "1h"
  const durationMatch = text.match(/(?:for\s+)?(\d+(?:\.\d+)?\s*(?:h|hr|hour|hours?|m|min|minute|minutes?))/gi);
  if (durationMatch) {
    let totalMinutes = 0;
    for (const d of durationMatch) {
      const clean = d.replace(/for\s+/i, '').trim();
      if (clean.match(/\d+\.?\d*\s*(?:h|hr|hour)/i)) {
        totalMinutes += parseFloat(clean) * 60;
      } else if (clean.match(/\d+\.?\d*\s*(?:m|min)/i)) {
        totalMinutes += parseFloat(clean);
      }
    }
    end = new Date(start.getTime() + totalMinutes * 60 * 1000);
    text = text.replace(durationMatch[0], '').trim();
  }
  // Ensure end is always after start (default 1 hour if not specified)
  if (end <= start) {
    end = new Date(start.getTime() + 60 * 60 * 1000);
  }

  // Check for "all day"
  if (text.includes('all day') || text.includes('allday')) {
    allDay = true;
    start = startOfDay(start);
    end = endOfDay(start);
    text = text.replace(/all.?day/gi, '').trim();
  }

  // Remaining text is the title
  title = text || original;
  // Clean up common prefixes
  title = title.replace(/^(schedule|add|create|make)\s+/i, '').trim();

  if (!title) title = 'Event';

  return { title, start, end, allDay, success: true };
}

// ============================================================
// ICS (RFC 5545) SERIALIZER / PARSER
// ============================================================

export function eventToICS(event: CalendarEvent): string {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${event.id}@studyhub`,
    `DTSTAMP:${formatICSDate(new Date(event.createdAt))}`,
    `DTSTART:${event.allDay ? formatICSDate(startOfDay(new Date(event.start))) : formatICSDateTime(new Date(event.start))}`,
    `DTEND:${event.allDay ? formatICSDate(endOfDay(new Date(event.end))) : formatICSDateTime(new Date(event.end))}`,
    `SUMMARY:${escapeICSText(event.title)}`,
  ];

  if (event.location) lines.push(`LOCATION:${escapeICSText(event.location)}`);
  if (event.notes) lines.push(`DESCRIPTION:${escapeICSText(event.notes)}`);

  if (event.recurrence) {
    lines.push(`RRULE:${recurrenceToRRule(event.recurrence)}`);
  }

  if (event.reminder) {
    lines.push(`BEGIN:VALARM`);
    lines.push(`ACTION:DISPLAY`);
    lines.push(`DESCRIPTION:Reminder`);
    lines.push(`TRIGGER:-PT${event.reminder.minutesBefore}M`);
    lines.push(`END:VALARM`);
  }

  lines.push('END:VEVENT');
  return lines.join('\r\n');
}

export function eventsToICS(events: CalendarEvent[]): string {
  const header = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Study Hub//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ].join('\r\n');

  const footer = 'END:VCALENDAR';

  return [header, ...events.map(eventToICS), footer].join('\r\n');
}

function formatICSDate(date: Date): string {
  // DATE format: YYYYMMDD (no timezone, local date)
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function formatICSDateTime(date: Date): string {
  // DATE-TIME format: YYYYMMDDTHHMMSS (local time, no timezone per RFC5545)
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${year}${month}${day}T${hours}${minutes}${seconds}`;
}

function escapeICSText(text: string): string {
  return text.replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n');
}

function recurrenceToRRule(rule: RecurrenceRule): string {
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  parts.push(`INTERVAL=${rule.interval}`);
  if (rule.byDay && rule.byDay.length) {
    const dayMap = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    parts.push(`BYDAY=${rule.byDay.map(d => dayMap[d]).join(',')}`);
  }
  if (rule.byMonthDay) parts.push(`BYMONTHDAY=${rule.byMonthDay}`);
  if (rule.endDate) parts.push(`UNTIL=${formatICSDate(new Date(rule.endDate))}`);
  if (rule.count) parts.push(`COUNT=${rule.count}`);
  return parts.join(';');
}

/** Parse ICS content into CalendarEvents (simplified subset) */
export function parseICS(icsContent: string): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  // First unfold lines (continuation lines start with space or tab)
  const rawLines = icsContent.split(/\r?\n/);
  const unfoldedLines: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i];
    // Handle line folding - continuation lines start with space or tab
    while (i + 1 < rawLines.length && (rawLines[i + 1].startsWith(' ') || rawLines[i + 1].startsWith('\t'))) {
      i++;
      line += rawLines[i].slice(1); // Remove the leading space/tab
    }
    unfoldedLines.push(line.trim());
  }

  // Debug
  // console.log('UNFOLDED LINES:', unfoldedLines);

  let currentEvent: Partial<CalendarEvent> | null = null;
  let inAlarm = false;

  for (const line of unfoldedLines) {
    if (!line) continue;

    const colonIndex = line.indexOf(':');
    if (colonIndex === -1) continue;

    const key = line.slice(0, colonIndex);
    const value = line.slice(colonIndex + 1);

    // console.log('KEY:', key, 'VALUE:', value);

    switch (key) {
      case 'BEGIN':
        if (value === 'VEVENT') {
          currentEvent = { id: uid('evt'), color: '#3b82f6', source: 'manual', createdAt: Date.now(), updatedAt: Date.now() };
        } else if (value === 'VALARM') {
          inAlarm = true;
        }
        break;
      case 'END':
        if (value === 'VEVENT') {
          if (currentEvent && currentEvent.title) {
            events.push(currentEvent as CalendarEvent);
          }
          currentEvent = null;
        } else if (value === 'VALARM') {
          inAlarm = false;
        }
        break;
      case 'UID':
        if (currentEvent) currentEvent.id = value.split('@')[0];
        break;
      case 'DTSTART':
        if (currentEvent) {
          currentEvent.start = parseICSDateTime(value).getTime();
          // All-day events use DATE format (YYYYMMDD) without T
          currentEvent.allDay = !value.includes('T') && value.length === 8;
        }
        break;
      case 'DTEND':
        if (currentEvent) currentEvent.end = parseICSDateTime(value).getTime();
        break;
      case 'SUMMARY':
        if (currentEvent) currentEvent.title = unescapeICSText(value);
        break;
      case 'LOCATION':
        if (currentEvent) currentEvent.location = unescapeICSText(value);
        break;
      case 'DESCRIPTION':
        if (currentEvent) currentEvent.notes = unescapeICSText(value);
        break;
      case 'RRULE':
        if (currentEvent) currentEvent.recurrence = parseRRule(value);
        break;
      case 'TRIGGER':
        if (currentEvent && inAlarm) {
          const match = value.match(/-?PT(\d+)M/);
          if (match) currentEvent.reminder = { minutesBefore: parseInt(match[1], 10), notified: false };
        }
        break;
    }
  }

  return events;
}

function parseICSDateTime(value: string): Date {
  // Handle DATE (20240101) and DATE-TIME (20240101T120000Z)
  const hasTime = value.includes('T');
  const clean = value.replace('Z', '');
  if (!hasTime && clean.length === 8) {
    // DATE only - all day event
    return new Date(
      parseInt(clean.slice(0, 4)),
      parseInt(clean.slice(4, 6)) - 1,
      parseInt(clean.slice(6, 8))
    );
  }
  if (hasTime && clean.length >= 15) {
    return new Date(
      parseInt(clean.slice(0, 4)),
      parseInt(clean.slice(4, 6)) - 1,
      parseInt(clean.slice(6, 8)),
      parseInt(clean.slice(9, 11)),
      parseInt(clean.slice(11, 13)),
      parseInt(clean.slice(13, 15))
    );
  }
  // Fallback
  return new Date();
}

function unescapeICSText(text: string): string {
  return text.replace(/\\n/g, '\n').replace(/\\([,;\\])/g, '$1');
}

function parseRRule(value: string): RecurrenceRule | undefined {
  const parts = value.split(';');
  const rule: RecurrenceRule = { freq: 'daily', interval: 1 };

  for (const part of parts) {
    const [k, v] = part.split('=');
    switch (k) {
      case 'FREQ':
        rule.freq = v.toLowerCase() as RecurrenceRule['freq'];
        break;
      case 'INTERVAL':
        rule.interval = parseInt(v, 10);
        break;
      case 'BYDAY':
        const dayMap: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
        rule.byDay = v.split(',').map(d => dayMap[d]).filter(n => n !== undefined);
        break;
      case 'BYMONTHDAY':
        rule.byMonthDay = parseInt(v, 10);
        break;
      case 'UNTIL':
        rule.endDate = parseICSDateTime(v).getTime();
        break;
      case 'COUNT':
        rule.count = parseInt(v, 10);
        break;
    }
  }
  return rule;
}

// ============================================================
// COLORS
// ============================================================

export const CALENDAR_COLORS = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ef4444', // red
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#84cc16', // lime
  '#f97316', // orange
  '#6366f1', // indigo
];

export function getRandomColor(): string {
  return CALENDAR_COLORS[Math.floor(Math.random() * CALENDAR_COLORS.length)];
}

// ============================================================
// OVERLAY EVENTS FROM GOALS/TASKS/SESSIONS
// ============================================================

export interface OverlayEventSource {
  goals: Array<{ id: string; title: string; subject: string; deadline: number; color: string }>;
  tasks: Array<{ id: string; title: string; subject: string; dueDate?: number; color: string }>;
  sessions: Array<{ id: string; subject: string; topic?: string; startedAt: number; endedAt?: number; actualMinutes: number }>;
}

export function buildOverlayEvents(
  source: OverlayEventSource,
  overlays: CalendarOverlay[]
): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const now = Date.now();

  if (overlays.find(o => o.id === 'goals' && o.enabled)) {
    for (const goal of source.goals) {
      if (goal.deadline > now) {
        events.push({
          id: `goal:${goal.id}`,
          title: `🎯 ${goal.title}`,
          start: goal.deadline - 24 * 60 * 60 * 1000, // show day before
          end: goal.deadline,
          allDay: true,
          color: overlays.find(o => o.id === 'goals')?.color || '#8b5cf6',
          source: 'goal',
          sourceId: goal.id,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  if (overlays.find(o => o.id === 'tasks' && o.enabled)) {
    for (const task of source.tasks) {
      if (task.dueDate && task.dueDate > now) {
        events.push({
          id: `task:${task.id}`,
          title: `✅ ${task.title}`,
          start: task.dueDate - 12 * 60 * 60 * 1000,
          end: task.dueDate,
          allDay: true,
          color: overlays.find(o => o.id === 'tasks')?.color || '#10b981',
          source: 'task',
          sourceId: task.id,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  if (overlays.find(o => o.id === 'sessions' && o.enabled)) {
    for (const session of source.sessions) {
      if (session.endedAt) {
        events.push({
          id: `session:${session.id}`,
          title: `📚 ${session.subject}${session.topic ? ': ' + session.topic : ''}`,
          start: session.startedAt,
          end: session.endedAt,
          allDay: false,
          color: overlays.find(o => o.id === 'sessions')?.color || '#3b82f6',
          source: 'session',
          sourceId: session.id,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  return events;
}