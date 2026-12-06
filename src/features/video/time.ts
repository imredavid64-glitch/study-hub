/** Timestamp helpers and transcript parsing. Pure. */
import type { Cue } from './types.js';

/**
 * "1:05" -> 65, "1:02:03" -> 3723, "90" -> 90, "1:05.5" -> 65.5.
 * Returns null for anything that is not a sensible timestamp.
 */
export function parseTimestamp(input: string): number | null {
  const s = input.trim();
  if (!s) return null;
  const parts = s.split(':');
  if (parts.length > 3) return null;
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    if (!/^\d+(\.\d+)?$/.test(p)) return null;
    const n = parseFloat(p);
    const isLast = i === parts.length - 1;
    // Seconds and minutes below an hour/minute part must be < 60 ("1:75" is a typo, not 2:15).
    if (parts.length > 1 && i > 0 && n >= 60) return null;
    if (!isLast && p.includes('.')) return null;
    total = total * 60 + n;
  }
  return Math.round(total * 100) / 100;
}

/** 65 -> "1:05", 3723 -> "1:02:03". Negative / NaN clamp to 0:00. */
export function formatTimestamp(sec: number): string {
  const s = Math.floor(Number.isFinite(sec) && sec > 0 ? sec : 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const rr = String(r).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rr}` : `${m}:${rr}`;
}

const TS = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?`;
// "[0:12] text", "(0:12) text", "0:12 - text", "0:12 text"
const LINE_WITH_TEXT = new RegExp(String.raw`^[\[(]?(${TS})[\])]?(?:\s*[-–—:|]\s*|\s+)(\S.*)$`);
const LINE_ONLY_TS = new RegExp(String.raw`^[\[(]?(${TS})[\])]?$`);

/**
 * Parses pasted transcripts. Accepts `mm:ss text` lines and the "timestamp on
 * its own line, text on the next" layout YouTube's transcript panel copies as.
 * Untimestamped lines continue the previous cue. Result is sorted by time.
 */
export function parseTranscript(text: string): Cue[] {
  const cues: Cue[] = [];
  let pendingTs: number | null = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const only = line.match(LINE_ONLY_TS);
    if (only) {
      pendingTs = parseTimestamp(only[1]);
      continue;
    }
    const withText = line.match(LINE_WITH_TEXT);
    const ts = withText ? parseTimestamp(withText[1]) : null;
    if (withText && ts !== null) {
      cues.push({ t: ts, text: withText[2].trim() });
      pendingTs = null;
    } else if (pendingTs !== null) {
      cues.push({ t: pendingTs, text: line });
      pendingTs = null;
    } else if (cues.length) {
      cues[cues.length - 1].text += ` ${line}`;
    }
  }
  return cues.sort((a, b) => a.t - b.t);
}

/** Inverse of parseTranscript, for editing. */
export function transcriptToText(cues: Cue[]): string {
  return cues.map(c => `${formatTimestamp(c.t)} ${c.text}`).join('\n');
}

/** Index of the cue being spoken at time t (last cue starting <= t), or -1. Binary search. */
export function activeCueIndex(cues: Cue[], t: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
