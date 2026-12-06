import { describe, it, expect } from 'vitest';
import { parseTimestamp, formatTimestamp, parseTranscript, transcriptToText, activeCueIndex } from '../../src/features/video/time.js';

describe('time.ts', () => {
  describe('parseTimestamp', () => {
    it('parses seconds only', () => {
      expect(parseTimestamp('90')).toBe(90);
      expect(parseTimestamp('0')).toBe(0);
      expect(parseTimestamp('5.5')).toBe(5.5);
    });
    it('parses mm:ss', () => {
      expect(parseTimestamp('1:05')).toBe(65);
      expect(parseTimestamp('0:05')).toBe(5);
      expect(parseTimestamp('10:00')).toBe(600);
    });
    it('parses hh:mm:ss', () => {
      expect(parseTimestamp('1:02:03')).toBe(3723);
      expect(parseTimestamp('0:01:05')).toBe(65);
    });
    it('rejects invalid formats', () => {
      expect(parseTimestamp('')).toBeNull();
      expect(parseTimestamp('abc')).toBeNull();
      expect(parseTimestamp('1:75')).toBeNull(); // minutes/seconds must be < 60
      expect(parseTimestamp('1:05:30.5')).toBe(3930.5); // hh:mm:ss.s -> hours*3600 + minutes*60 + seconds
      expect(parseTimestamp('1.5:05')).toBeNull(); // decimal only on last part
      expect(parseTimestamp('1:2:3:4')).toBeNull(); // too many parts
    });
    it('handles whitespace', () => {
      expect(parseTimestamp('  1:05  ')).toBe(65);
    });
  });

  describe('formatTimestamp', () => {
    it('formats seconds to mm:ss', () => {
      expect(formatTimestamp(0)).toBe('0:00');
      expect(formatTimestamp(5)).toBe('0:05');
      expect(formatTimestamp(65)).toBe('1:05');
      expect(formatTimestamp(3599)).toBe('59:59');
    });
    it('formats >= 1h to hh:mm:ss', () => {
      expect(formatTimestamp(3600)).toBe('1:00:00');
      expect(formatTimestamp(3723)).toBe('1:02:03');
      expect(formatTimestamp(7265)).toBe('2:01:05');
    });
    it('clamps negative/NaN', () => {
      expect(formatTimestamp(-10)).toBe('0:00');
      expect(formatTimestamp(NaN)).toBe('0:00');
    });
  });

  describe('parseTranscript', () => {
    it('parses mm:ss text lines', () => {
      const text = `0:00 Introduction
1:30 Main topic
2:45 Conclusion`;
      const cues = parseTranscript(text);
      expect(cues).toEqual([
        { t: 0, text: 'Introduction' },
        { t: 90, text: 'Main topic' },
        { t: 165, text: 'Conclusion' },
      ]);
    });
    it('parses timestamp-on-own-line format', () => {
      const text = `[0:00]
Introduction
[1:30]
Main topic`;
      const cues = parseTranscript(text);
      expect(cues).toEqual([
        { t: 0, text: 'Introduction' },
        { t: 90, text: 'Main topic' },
      ]);
    });
    it('parses (mm:ss) format', () => {
      const text = `(0:05) Hello
1:10 World`;
      const cues = parseTranscript(text);
      expect(cues).toEqual([
        { t: 5, text: 'Hello' },
        { t: 70, text: 'World' },
      ]);
    });
    it('parses mm:ss - text with dash', () => {
      const text = `0:00 - Hello
1:00 – World
2:00 — Test`;
      const cues = parseTranscript(text);
      expect(cues).toEqual([
        { t: 0, text: 'Hello' },
        { t: 60, text: 'World' },
        { t: 120, text: 'Test' },
      ]);
    });
    it('continues untimestamped lines to previous cue', () => {
      const text = `0:00 First line
continued line
1:00 Second`;
      const cues = parseTranscript(text);
      expect(cues).toEqual([
        { t: 0, text: 'First line continued line' },
        { t: 60, text: 'Second' },
      ]);
    });
    it('sorts by time', () => {
      const text = `2:00 Last
0:00 First
1:00 Middle`;
      const cues = parseTranscript(text);
      expect(cues.map(c => c.t)).toEqual([0, 60, 120]);
    });
    it('ignores empty lines', () => {
      const text = `0:00 A

1:00 B`;
      expect(parseTranscript(text).length).toBe(2);
    });
  });

  describe('transcriptToText', () => {
    it('round-trips with parseTranscript', () => {
      const cues = [
        { t: 0, text: 'Hello' },
        { t: 65, text: 'World' },
      ];
      const text = transcriptToText(cues);
      expect(parseTranscript(text)).toEqual(cues);
    });
  });

  describe('activeCueIndex', () => {
    const cues = [
      { t: 0, text: 'A' },
      { t: 10, text: 'B' },
      { t: 20, text: 'C' },
    ];
    it('returns -1 before first cue', () => {
      expect(activeCueIndex(cues, -1)).toBe(-1);
      expect(activeCueIndex(cues, 0)).toBe(0);
    });
    it('returns correct index at boundaries', () => {
      expect(activeCueIndex(cues, 5)).toBe(0);
      expect(activeCueIndex(cues, 10)).toBe(1);
      expect(activeCueIndex(cues, 15)).toBe(1);
      expect(activeCueIndex(cues, 20)).toBe(2);
      expect(activeCueIndex(cues, 100)).toBe(2);
    });
    it('handles empty array', () => {
      expect(activeCueIndex([], 10)).toBe(-1);
    });
  });
});