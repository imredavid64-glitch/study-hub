/**
 * Unit tests for calendar-core.ts - pure date, recurrence, layout, and ICS logic
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  // Date utilities
  startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth,
  addDays, addWeeks, addMonths, isSameDay, formatTime, formatDate, parseTimeString,
  // Recurrence
  expandRecurrence, getEventsInRange,
  // Layout
  layoutEvents,
  // Quick add
  parseQuickAdd,
  // ICS
  eventToICS, eventsToICS, parseICS,
  // Overlays
  buildOverlayEvents,
  // Types
  CalendarEvent, RecurrenceRule,
} from '../../src/features/workspace/calendar-core.js';

// ============================================================
// TEST HELPERS
// ============================================================

function createTestEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  const now = new Date('2024-01-15T10:00:00');
  return {
    id: 'event:test',
    title: 'Test Event',
    start: now.getTime(),
    end: new Date(now.getTime() + 60 * 60 * 1000).getTime(),
    allDay: false,
    color: '#3b82f6',
    source: 'manual',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

function createRecurringEvent(freq: RecurrenceRule['freq'], overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return createTestEvent({
    recurrence: { freq, interval: 1 },
    ...overrides,
  });
}

// ============================================================
// DATE UTILITIES
// ============================================================

describe('Date Utilities', () => {
  const testDate = new Date('2024-01-15T14:30:45.123'); // Monday

  it('startOfDay resets time', () => {
    const d = startOfDay(testDate);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
    expect(d.getSeconds()).toBe(0);
    expect(d.getMilliseconds()).toBe(0);
  });

  it('endOfDay sets to end of day', () => {
    const d = endOfDay(testDate);
    expect(d.getHours()).toBe(23);
    expect(d.getMinutes()).toBe(59);
    expect(d.getSeconds()).toBe(59);
    expect(d.getMilliseconds()).toBe(999);
  });

  it('startOfWeek returns Sunday by default', () => {
    const d = startOfWeek(testDate);
    expect(d.getDay()).toBe(0); // Sunday
    expect(isSameDay(d, new Date('2024-01-14'))).toBe(true);
  });

  it('startOfWeek respects weekStartsOn', () => {
    const d = startOfWeek(testDate, 1); // Monday
    expect(d.getDay()).toBe(1);
    expect(isSameDay(d, testDate)).toBe(true); // testDate is already Monday
  });

  it('endOfWeek returns Saturday by default', () => {
    const d = endOfWeek(testDate);
    expect(d.getDay()).toBe(6); // Saturday
    expect(isSameDay(d, new Date('2024-01-20'))).toBe(true);
  });

  it('startOfMonth returns first day', () => {
    const d = startOfMonth(testDate);
    expect(d.getDate()).toBe(1);
    expect(isSameDay(d, new Date('2024-01-01'))).toBe(true);
  });

  it('endOfMonth returns last day', () => {
    const d = endOfMonth(testDate);
    expect(d.getDate()).toBe(31);
    expect(isSameDay(d, new Date('2024-01-31'))).toBe(true);
  });

  it('addDays works correctly', () => {
    expect(isSameDay(addDays(testDate, 1), new Date('2024-01-16'))).toBe(true);
    expect(isSameDay(addDays(testDate, -1), new Date('2024-01-14'))).toBe(true);
    expect(isSameDay(addDays(testDate, 7), new Date('2024-01-22'))).toBe(true);
  });

  it('addWeeks works correctly', () => {
    expect(isSameDay(addWeeks(testDate, 1), new Date('2024-01-22'))).toBe(true);
    expect(isSameDay(addWeeks(testDate, -1), new Date('2024-01-08'))).toBe(true);
  });

  it('addMonths works correctly', () => {
    expect(isSameDay(addMonths(testDate, 1), new Date('2024-02-15'))).toBe(true);
    expect(isSameDay(addMonths(testDate, -1), new Date('2023-12-15'))).toBe(true);
  });

  it('isSameDay compares correctly', () => {
    expect(isSameDay(new Date('2024-01-15'), new Date('2024-01-15T23:59'))).toBe(true);
    expect(isSameDay(new Date('2024-01-15'), new Date('2024-01-16'))).toBe(false);
  });

  it('formatTime formats correctly', () => {
    expect(formatTime(new Date('2024-01-15T09:05'))).toBe('09:05');
    expect(formatTime(new Date('2024-01-15T14:30'), true)).toBe('2:30 PM');
    expect(formatTime(new Date('2024-01-15T00:00'), true)).toBe('12:00 AM');
    expect(formatTime(new Date('2024-01-15T12:00'), true)).toBe('12:00 PM');
  });

  it('formatDate formats correctly', () => {
    const d = new Date('2024-01-15');
    const formatted = formatDate(d);
    // Locale-independent check: should contain the day number
    expect(formatted).toContain('15');
    // Month could be 'Jan', 'January', 'jan.', etc. depending on locale
    // Just verify it formats without error
    expect(formatted.length).toBeGreaterThan(0);
  });

  it('parseTimeString parses various formats', () => {
    expect(parseTimeString('4pm')).toEqual({ hours: 16, minutes: 0 });
    expect(parseTimeString('4:30pm')).toEqual({ hours: 16, minutes: 30 });
    expect(parseTimeString('16:30')).toEqual({ hours: 16, minutes: 30 });
    expect(parseTimeString('9am')).toEqual({ hours: 9, minutes: 0 });
    expect(parseTimeString('12am')).toEqual({ hours: 0, minutes: 0 });
    expect(parseTimeString('12pm')).toEqual({ hours: 12, minutes: 0 });
    expect(parseTimeString('invalid')).toBeNull();
  });
});

// ============================================================
// RECURRENCE EXPANSION
// ============================================================

describe('Recurrence Expansion', () => {
  const rangeStart = new Date('2024-01-15');
  const rangeEnd = new Date('2024-02-15');

  it('returns single event for non-recurring', () => {
    const event = createTestEvent();
    const expanded = expandRecurrence(event, rangeStart, rangeEnd);
    expect(expanded).toHaveLength(1);
    expect(expanded[0].id).toBe(event.id);
  });

  it('expands daily recurrence', () => {
    const event = createRecurringEvent('daily', {
      start: new Date('2024-01-15T10:00').getTime(),
      end: new Date('2024-01-15T11:00').getTime(),
    });
    const expanded = expandRecurrence(event, rangeStart, rangeEnd);
    expect(expanded.length).toBeGreaterThan(1);
    // Should have ~31 occurrences in a month
    expect(expanded.length).toBeLessThanOrEqual(32);
  });

  it('expands weekly recurrence', () => {
    const event = createRecurringEvent('weekly', {
      start: new Date('2024-01-15T10:00').getTime(), // Monday
      end: new Date('2024-01-15T11:00').getTime(),
    });
    const expanded = expandRecurrence(event, rangeStart, rangeEnd);
    expect(expanded.length).toBeGreaterThan(1);
    expect(expanded.length).toBeLessThanOrEqual(5); // ~4-5 weeks
    // All should be on Mondays
    for (const e of expanded) {
      expect(new Date(e.start).getDay()).toBe(1); // Monday
    }
  });

  it('expands weekly with byDay', () => {
    const event = createRecurringEvent('weekly', {
      start: new Date('2024-01-15T10:00').getTime(),
      end: new Date('2024-01-15T11:00').getTime(),
      recurrence: { freq: 'weekly', interval: 1, byDay: [1, 3] }, // Mon, Wed
    });
    const expanded = expandRecurrence(event, rangeStart, rangeEnd);
    for (const e of expanded) {
      const day = new Date(e.start).getDay();
      expect([1, 3]).toContain(day);
    }
  });

  it('expands monthly recurrence', () => {
    const event = createRecurringEvent('monthly', {
      start: new Date('2024-01-15T10:00').getTime(),
      end: new Date('2024-01-15T11:00').getTime(),
    });
    // Local-time range covering all of Jan 15 .. Feb 15. (The shared rangeStart/rangeEnd
    // are UTC midnights, which in timezones ahead of UTC end before 10:00 local on Feb 15.)
    const monthlyStart = new Date('2024-01-15T00:00');
    const monthlyEnd = new Date('2024-02-16T00:00');
    const expanded = expandRecurrence(event, monthlyStart, monthlyEnd);
    expect(expanded.length).toBe(2); // Jan 15, Feb 15
    // All should be on the 15th
    for (const e of expanded) {
      expect(new Date(e.start).getDate()).toBe(15);
    }
  });

  it('respects endDate', () => {
    const event = createRecurringEvent('daily', {
      start: new Date('2024-01-15T10:00').getTime(),
      end: new Date('2024-01-15T11:00').getTime(),
      recurrence: { freq: 'daily', interval: 1, endDate: new Date('2024-01-20').getTime() },
    });
    const expanded = expandRecurrence(event, rangeStart, rangeEnd);
    // Should only have occurrences up to Jan 20
    for (const e of expanded) {
      expect(new Date(e.start) <= new Date('2024-01-20')).toBe(true);
    }
  });

  it('respects count limit', () => {
    const event = createRecurringEvent('daily', {
      start: new Date('2024-01-15T10:00').getTime(),
      end: new Date('2024-01-15T11:00').getTime(),
      recurrence: { freq: 'daily', interval: 1, count: 3 },
    });
    const expanded = expandRecurrence(event, rangeStart, rangeEnd);
    expect(expanded.length).toBe(3);
  });

  it('getEventsInRange filters correctly', () => {
    const events = [
      createTestEvent({ id: 'e1', start: new Date('2024-01-10').getTime(), end: new Date('2024-01-10T11:00').getTime() }), // before range
      createTestEvent({ id: 'e2', start: new Date('2024-01-15').getTime(), end: new Date('2024-01-15T11:00').getTime() }), // in range
      createTestEvent({ id: 'e3', start: new Date('2024-02-20').getTime(), end: new Date('2024-02-20T11:00').getTime() }), // after range
    ];
    const filtered = getEventsInRange(events, rangeStart, rangeEnd);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe('e2');
  });

  it('getEventsInRange includes expanded recurrences', () => {
    const events = [
      createRecurringEvent('daily', {
        id: 'recur1',
        start: new Date('2024-01-14T10:00').getTime(),
        end: new Date('2024-01-14T11:00').getTime(),
      }),
    ];
    const filtered = getEventsInRange(events, rangeStart, rangeEnd);
    expect(filtered.length).toBeGreaterThan(1);
    // All should be within range
    for (const e of filtered) {
      expect(new Date(e.start) >= rangeStart && new Date(e.start) <= rangeEnd).toBe(true);
    }
  });
});

// ============================================================
// OVERLAP LAYOUT
// ============================================================

describe('Overlap Layout Algorithm', () => {
  const weekStart = new Date('2024-01-15'); // Monday
  const weekEnd = new Date('2024-01-21'); // Sunday

  it('layouts non-overlapping events in same column', () => {
    const events = [
      createTestEvent({
        id: 'e1',
        start: new Date('2024-01-15T09:00').getTime(),
        end: new Date('2024-01-15T10:00').getTime(),
      }),
      createTestEvent({
        id: 'e2',
        start: new Date('2024-01-15T11:00').getTime(),
        end: new Date('2024-01-15T12:00').getTime(),
      }),
    ];
    const layouted = layoutEvents(events);
    expect(layouted).toHaveLength(2);
    // Both should be at left = 0 (same column)
    expect(layouted[0].left).toBe(0);
    expect(layouted[1].left).toBe(0);
  });

  it('layouts overlapping events side by side', () => {
    const events = [
      createTestEvent({
        id: 'e1',
        start: new Date('2024-01-15T09:00').getTime(),
        end: new Date('2024-01-15T11:00').getTime(),
      }),
      createTestEvent({
        id: 'e2',
        start: new Date('2024-01-15T10:00').getTime(),
        end: new Date('2024-01-15T12:00').getTime(),
      }),
    ];
    const layouted = layoutEvents(events);
    expect(layouted).toHaveLength(2);
    // Should be in different columns
    expect(layouted[0].left).not.toBe(layouted[1].left);
  });

  it('handles three overlapping events', () => {
    const events = [
      createTestEvent({ id: 'e1', start: new Date('2024-01-15T09:00').getTime(), end: new Date('2024-01-15T12:00').getTime() }),
      createTestEvent({ id: 'e2', start: new Date('2024-01-15T10:00').getTime(), end: new Date('2024-01-15T11:00').getTime() }),
      createTestEvent({ id: 'e3', start: new Date('2024-01-15T10:30').getTime(), end: new Date('2024-01-15T11:30').getTime() }),
    ];
    const layouted = layoutEvents(events);
    expect(layouted).toHaveLength(3);
    // Should use 3 columns
    const lefts = [...new Set(layouted.map(e => e.left))];
    expect(lefts.length).toBe(3);
  });

  it('calculates top/height correctly', () => {
    const events = [
      createTestEvent({
        id: 'e1',
        start: new Date('2024-01-15T10:00').getTime(),
        end: new Date('2024-01-15T11:00').getTime(),
      }),
    ];
    const layouted = layoutEvents(events, 60); // 60px per hour
    expect(layouted[0].top).toBe(10 * 60); // 10am = 10 hours * 60px
    expect(layouted[0].height).toBe(60); // 1 hour = 60px
  });

  it('handles all-day events', () => {
    const events = [
      createTestEvent({
        id: 'e1',
        start: new Date('2024-01-15').getTime(),
        end: new Date('2024-01-15').getTime(),
        allDay: true,
      }),
    ];
    const layouted = layoutEvents(events);
    expect(layouted[0].allDay).toBe(true);
  });

  it('groups events by day', () => {
    const events = [
      createTestEvent({ id: 'e1', start: new Date('2024-01-15T10:00').getTime(), end: new Date('2024-01-15T11:00').getTime() }),
      createTestEvent({ id: 'e2', start: new Date('2024-01-16T10:00').getTime(), end: new Date('2024-01-16T11:00').getTime() }),
    ];
    const layouted = layoutEvents(events);
    expect(layouted).toHaveLength(2);
    // They don't overlap since they're on different days
    expect(layouted[0].left).toBe(0);
    expect(layouted[1].left).toBe(0);
  });
});

// ============================================================
// QUICK ADD PARSER
// ============================================================

describe('Quick Add Parser', () => {
  const now = new Date('2024-01-15T10:00:00'); // Monday

  it('parses "tomorrow 4pm for 1h"', () => {
    const result = parseQuickAdd('Study chem tomorrow 4pm for 1h', now);
    expect(result.success).toBe(true);
    expect(result.title.toLowerCase()).toContain('study chem');
    expect(result.start.getDay()).toBe(2); // Tuesday
    expect(result.start.getHours()).toBe(16);
    expect(result.end.getHours()).toBe(17);
    expect(result.allDay).toBe(false);
  });

  it('parses "today 2pm for 30m"', () => {
    const result = parseQuickAdd('Meeting today 2pm for 30m', now);
    expect(result.success).toBe(true);
    expect(result.start.getDay()).toBe(1); // Monday
    expect(result.start.getHours()).toBe(14);
    expect(result.end.getMinutes()).toBe(30);
  });

  it('parses "next friday 9am"', () => {
    const result = parseQuickAdd('Team sync next friday 9am', now);
    expect(result.success).toBe(true);
    // Next Friday from Monday Jan 15 is Jan 19 (not 26 - "next" means this week's Friday)
    expect(result.start.getDate()).toBe(19);
    expect(result.start.getHours()).toBe(9);
  });

  it('parses "all day" events', () => {
    const result = parseQuickAdd('Vacation all day tomorrow', now);
    expect(result.success).toBe(true);
    expect(result.allDay).toBe(true);
    expect(result.start.getHours()).toBe(0);
    expect(result.end.getHours()).toBe(23);
  });

  it('handles missing duration (defaults to 1h)', () => {
    const result = parseQuickAdd('Call mom tomorrow 3pm', now);
    expect(result.success).toBe(true);
    expect(result.end.getTime() - result.start.getTime()).toBe(60 * 60 * 1000);
  });

  it('handles plain text without time/date (uses defaults)', () => {
    const result = parseQuickAdd('in 2 hours', now);
    // Should still create something valid
    expect(result.success).toBe(true);
  });

  it('returns error for empty input', () => {
    const result = parseQuickAdd('', now);
    expect(result.success).toBe(false);
    expect(result.error).toBe('Empty input');
  });

  it('parses 24-hour format', () => {
    const result = parseQuickAdd('Event tomorrow 16:30 for 2h', now);
    expect(result.success).toBe(true);
    expect(result.start.getHours()).toBe(16);
    expect(result.start.getMinutes()).toBe(30);
  });
});

// ============================================================
// ICS SERIALIZATION / PARSING
// ============================================================

describe('ICS Serialization', () => {
  it('serializes basic event', () => {
    const event = createTestEvent({
      id: 'event:123',
      title: 'Test Event',
      start: new Date('2024-01-15T10:00:00').getTime(),
      end: new Date('2024-01-15T11:00:00').getTime(),
      allDay: false,
      location: 'Room 101',
      notes: 'Bring laptop',
    });
    const ics = eventToICS(event);
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('UID:event:123@studyhub');
    expect(ics).toContain('SUMMARY:Test Event');
    expect(ics).toContain('LOCATION:Room 101');
    expect(ics).toContain('DESCRIPTION:Bring laptop');
    expect(ics).toContain('END:VEVENT');
  });

  it('serializes all-day event', () => {
    const event = createTestEvent({
      allDay: true,
      start: new Date('2024-01-15').getTime(),
      end: new Date('2024-01-15').getTime(),
    });
    const ics = eventToICS(event);
    // All-day events use DATE format (no time)
    expect(ics).toContain('DTSTART:20240115');
    expect(ics).not.toContain('DTSTART:20240115T');
  });

  it('serializes recurring event', () => {
    const event = createRecurringEvent('weekly', {
      recurrence: { freq: 'weekly', interval: 1, byDay: [1, 3], endDate: new Date('2024-06-01').getTime() },
    });
    const ics = eventToICS(event);
    expect(ics).toContain('RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE');
  });

  it('serializes reminder', () => {
    const event = createTestEvent({
      reminder: { minutesBefore: 15, notified: false },
    });
    const ics = eventToICS(event);
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).toContain('END:VALARM');
  });

  it('serializes multiple events to VCALENDAR', () => {
    const events = [
      createTestEvent({ id: 'e1', title: 'Event 1' }),
      createTestEvent({ id: 'e2', title: 'Event 2' }),
    ];
    const ics = eventsToICS(events);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('PRODID:-//Study Hub//Calendar//EN');
    expect(ics).toContain('SUMMARY:Event 1');
    expect(ics).toContain('SUMMARY:Event 2');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('parses ICS back to events', () => {
    const original = createTestEvent({
      id: 'event:parse-test',
      title: 'Parsed Event',
      start: new Date('2024-01-15T10:00:00').getTime(),
      end: new Date('2024-01-15T11:00:00').getTime(),
      location: 'Office',
      notes: 'Notes here',
    });
    const ics = eventToICS(original);
    const parsed = parseICS(ics);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe('Parsed Event');
    expect(parsed[0].location).toBe('Office');
    expect(parsed[0].notes).toBe('Notes here');
    expect(parsed[0].start).toBe(original.start);
    expect(parsed[0].end).toBe(original.end);
  });

  it('parses all-day events from ICS', () => {
    const event = createTestEvent({
      allDay: true,
      start: new Date('2024-01-15').getTime(),
      end: new Date('2024-01-15').getTime(),
    });
    const ics = eventToICS(event);
    const parsed = parseICS(ics);
    expect(parsed[0].allDay).toBe(true);
  });

  it('parses recurring events from ICS', () => {
    const event = createRecurringEvent('weekly', {
      recurrence: { freq: 'weekly', interval: 2, byDay: [0], count: 10 },
    });
    const ics = eventToICS(event);
    const parsed = parseICS(ics);
    expect(parsed[0].recurrence).toBeDefined();
    expect(parsed[0].recurrence!.freq).toBe('weekly');
    expect(parsed[0].recurrence!.interval).toBe(2);
    expect(parsed[0].recurrence!.byDay).toContain(0);
    expect(parsed[0].recurrence!.count).toBe(10);
  });

  it('parses reminders from ICS', () => {
    const event = createTestEvent({
      reminder: { minutesBefore: 60, notified: false },
    });
    const ics = eventToICS(event);
    const parsed = parseICS(ics);
    expect(parsed[0].reminder).toBeDefined();
    expect(parsed[0].reminder!.minutesBefore).toBe(60);
  });
});

// ============================================================
// OVERLAY EVENTS
// ============================================================

describe('Overlay Events', () => {
  const futureDate = new Date();
  futureDate.setFullYear(futureDate.getFullYear() + 1);
  const pastDate = new Date();
  pastDate.setFullYear(pastDate.getFullYear() - 1);

  it('builds goal deadline events', () => {
    const source = {
      goals: [{ id: 'g1', title: 'Learn TypeScript', subject: 'Programming', deadline: futureDate.getTime(), color: '#8b5cf6' }],
      tasks: [],
      sessions: [],
    };
    const overlays = [{ id: 'goals', type: 'goals' as const, enabled: true, color: '#8b5cf6' }];
    const events = buildOverlayEvents(source, overlays);
    expect(events).toHaveLength(1);
    expect(events[0].title).toBe('🎯 Learn TypeScript');
    expect(events[0].source).toBe('goal');
    expect(events[0].allDay).toBe(true);
  });

  it('builds task due date events', () => {
    const source = {
      goals: [],
      tasks: [{ id: 't1', title: 'Finish project', subject: 'Work', dueDate: futureDate.getTime(), color: '#10b981' }],
      sessions: [],
    };
    const overlays = [{ id: 'tasks', type: 'tasks' as const, enabled: true, color: '#10b981' }];
    const events = buildOverlayEvents(source, overlays);
    expect(events).toHaveLength(1);
    expect(events[0].title).toBe('✅ Finish project');
    expect(events[0].source).toBe('task');
  });

  it('builds session events', () => {
    const source = {
      goals: [],
      tasks: [],
      sessions: [{ id: 's1', subject: 'Math', topic: 'Calculus', startedAt: futureDate.getTime(), endedAt: futureDate.getTime() + 3600000, actualMinutes: 60 }],
    };
    const overlays = [{ id: 'sessions', type: 'sessions' as const, enabled: true, color: '#3b82f6' }];
    const events = buildOverlayEvents(source, overlays);
    expect(events).toHaveLength(1);
    expect(events[0].title).toBe('📚 Math: Calculus');
    expect(events[0].source).toBe('session');
    expect(events[0].allDay).toBe(false);
  });

  it('respects disabled overlays', () => {
    const source = {
      goals: [{ id: 'g1', title: 'Goal', subject: 'Test', deadline: futureDate.getTime(), color: '#8b5cf6' }],
      tasks: [],
      sessions: [],
    };
    const overlays = [{ id: 'goals', type: 'goals' as const, enabled: false, color: '#8b5cf6' }];
    const events = buildOverlayEvents(source, overlays);
    expect(events).toHaveLength(0);
  });

  it('filters past goals/tasks', () => {
    const source = {
      goals: [{ id: 'g1', title: 'Past Goal', subject: 'Test', deadline: pastDate.getTime(), color: '#8b5cf6' }],
      tasks: [{ id: 't1', title: 'Past Task', subject: 'Test', dueDate: pastDate.getTime(), color: '#10b981' }],
      sessions: [],
    };
    const overlays = [
      { id: 'goals', type: 'goals' as const, enabled: true, color: '#8b5cf6' },
      { id: 'tasks', type: 'tasks' as const, enabled: true, color: '#10b981' },
    ];
    const events = buildOverlayEvents(source, overlays);
    expect(events).toHaveLength(0);
  });
});