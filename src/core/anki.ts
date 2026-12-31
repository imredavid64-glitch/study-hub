/**
 * Anki .apkg import/export for Study Hub library sets.
 *
 * .apkg = ZIP containing:
 *   - collection.anki2 (SQLite DB, schema v11): tables col, notes, cards, revlog, graves
 *   - media (JSON map of filename -> media index)
 *   - optional media files (named by index)
 *
 * Import: read zip, open SQLite, read notes (fields separated by \x1f),
 * map model fields to StudyItem fields, handle basic/reversed/cloze,
 * strip/convert simple HTML, map deck names to separate sets.
 * Export: generate valid collection.anki2 + media + zip.
 *
 * Dependencies loaded dynamically: sql.js (wasm), fflate (zip).
 */
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { default as initSqlJs, type SqlJsStatic, type Database } from "sql.js";
import { newItem, type StudySet, type StudyItem } from './library.js';

export const STUDY_HUB_MODEL_ID = 1689345600000; // Fixed model ID for "Study Hub Basic" (ms timestamp)

export interface AnkiImportOptions {
  sql?: SqlJsStatic;
  /** Pick a single deck by name; if omitted, all decks become separate sets. */
  deckName?: string;
}

export interface AnkiExportOptions {
  sql?: SqlJsStatic;
  /** Unix ms timestamp for deterministic output (used in tests). */
  now?: number;
}

export interface AnkiImportResult {
  /** Parsed decks (each becomes a StudySet when imported). */
  decks: Array<{ name: string; items: StudyItem[] }>;
  /** Flat list of all imported items (across decks). */
  items: StudyItem[];
  /** Number of items skipped. */
  skipped: number;
  /** Detailed report. */
  report: AnkiImportReport;
}

export interface AnkiImportReport {
  notes: number;
  imported: number;
  skipped: number;
  skippedReasons: Record<string, number>;
  clozeNotes: number;
  reversedNotes: number;
  mediaFiles: number;
  mediaReferencesDropped: number;
  emptyDecks: string[];
}

export interface AnkiExportResult {
  /** ZIP bytes ready to save as .apkg. */
  bytes: Uint8Array;
  /** Number of notes exported. */
  exported: number;
  /** Number of items skipped (empty front/back). */
  skipped: number;
  /** Number of items with images (media not embedded). */
  skippedImages: number;
}

export class AnkiImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnkiImportError';
  }
}

/** SHA-1 hex digest (for checksums / GUIDs). Correct RFC 3174 implementation with proper unsigned 32-bit handling. */
export function sha1Hex(s: string): string {
  function rotl(n: number, b: number): number {
    return ((n << b) | (n >>> (32 - b))) & 0xffffffff;
  }

  const utf8 = new TextEncoder().encode(s);
  const len = utf8.length * 8;
  // Need 1 byte for 0x80 + 8 bytes for length = 9 bytes of padding overhead
  const padded = new Uint8Array(((utf8.length + 9 + 63) >> 6) << 6);
  padded.set(utf8);
  padded[utf8.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, len, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  for (let i = 0; i < padded.length; i += 64) {
    const w = new Uint32Array(80);
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 80; j++) w[j] = rotl(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let j = 0; j < 80; j++) {
      let f: number;
      let k: number;
      if (j < 20) {
        // (~b) must be treated as unsigned 32-bit
        f = (b & c) | ((~b & 0xffffffff) & d);
        k = 0x5a827999;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const t = (rotl(a, 5) + f + e + k + w[j]) & 0xffffffff;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = t;
    }
    h0 = (h0 + a) & 0xffffffff;
    h1 = (h1 + b) & 0xffffffff;
    h2 = (h2 + c) & 0xffffffff;
    h3 = (h3 + d) & 0xffffffff;
    h4 = (h4 + e) & 0xffffffff;
  }

  return [h0, h1, h2, h3, h4].map((x) => ((x >>> 0).toString(16).padStart(8, '0'))).join('');
}

/** Anki field checksum: first 8 hex digits of SHA-1 of the tag-stripped first field, as unsigned 32-bit int. */
export function fieldChecksum(firstField: string): number {
  const stripped = stripHtml(firstField);
  return parseInt(sha1Hex(stripped).slice(0, 8), 16);
}

/** Anki GUID: base91-encoded SHA-1 of a namespace + ':' + unique string, 8-11 chars. */
export function ankiGuid(namespace: string): string {
  const hash = sha1Hex(namespace);
  // Take first 64 bits (16 hex chars = 8 bytes), encode in base91 (printable ASCII minus space/quote/backslash)
  const bytes = new Uint8Array(8);
  for (let i = 0; i < 8; i++) bytes[i] = parseInt(hash.slice(i * 2, i * 2 + 2), 16);
  const base91 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~';
  let out = '';
  let val = 0;
  let bits = 0;
  for (const b of bytes) {
    val |= b << bits;
    bits += 8;
    while (bits >= 13) {
      const v = val & 8191;
      val >>= 13;
      bits -= 13;
      out += base91[v % 91];
      out += base91[Math.floor(v / 91)];
    }
  }
  if (bits) {
    const v = val & 8191;
    out += base91[v % 91];
    if (bits > 7 || v > 90) out += base91[Math.floor(v / 91)];
  }
  return out.slice(0, 11);
}

/** Strip HTML tags, decode entities, convert <br> to \n, <li> to "- ", etc. */
export function htmlToText(html: string, stats: { images: number; sounds: number } = { images: 0, sounds: 0 }): string {
  if (!html) return '';
  let t = html;
  // Count and remove images
  t = t.replace(/<img[^>]*>/gi, () => { stats.images++; return ''; });
  // Count and remove [sound:...]
  t = t.replace(/\[sound:[^\]]+\]/gi, () => { stats.sounds++; return ''; });
  // <br> -> \n
  t = t.replace(/<br\s*\/?>/gi, '\n');
  // </p> <div> </li> -> \n
  t = t.replace(/<\/(p|div|li|ul|ol)>/gi, '\n');
  // <li> -> "- "
  t = t.replace(/<li[^>]*>/gi, '- ');
  // Strip all other tags
  t = t.replace(/<[^>]+>/g, '');
  // Decode common entities
  t = t
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
  // Collapse whitespace - don't add extra blank lines, just trim
  t = t.replace(/\n{2,}/g, '\n').replace(/[ \t]+/g, ' ').trim();
  return t;
}

/** Strip HTML tags for checksum/sort field (no entity decoding, no <br> conversion). */
function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
}

/** Parse an .apkg file (Uint8Array ZIP) into decks of StudyItems. */
export async function parseApkg(bytes: Uint8Array, opts: AnkiImportOptions = {}): Promise<AnkiImportResult> {
  const SQL = opts.sql ?? (await initSqlJs({ locateFile: () => 'sql-wasm.wasm' }));
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(bytes);
  } catch {
    throw new AnkiImportError('Not a valid .apkg zip file');
  }

  // Check for unsupported collection.anki21b first
  if (zip['collection.anki21b']) throw new AnkiImportError('Support older Anki versions: collection.anki21b not supported');

  // Prefer collection.anki21 (Anki 2.1+) over collection.anki2
  const dbBytes = zip['collection.anki21'] ?? zip['collection.anki2'];
  if (!dbBytes) throw new AnkiImportError('No collection.anki2 or collection.anki21 found in package');

  const mediaMap: Record<string, string> = {};
  if (zip.media) {
    try {
      Object.assign(mediaMap, JSON.parse(strFromU8(zip.media)));
    } catch {
      /* ignore malformed media */
    }
  }

  let db: Database;
  try {
    db = new SQL.Database(dbBytes);
  } catch {
    throw new AnkiImportError('Invalid SQLite database in package');
  }
  const report: AnkiImportReport = {
    notes: 0,
    imported: 0,
    skipped: 0,
    skippedReasons: {},
    clozeNotes: 0,
    reversedNotes: 0,
    mediaFiles: Object.keys(mediaMap).length,
    mediaReferencesDropped: 0,
    emptyDecks: [],
  };

  // Read col: models, decks, dconf, conf
  let col;
  try {
    col = db.exec('SELECT models, decks, dconf, conf FROM col');
  } catch {
    throw new AnkiImportError('Invalid SQLite database in package');
  }
  if (!col.length) throw new AnkiImportError('Invalid collection (no col table)');
  const [modelsJson, decksJson] = col[0].values[0].slice(0, 2).map((v: unknown) => JSON.parse(String(v)));

  // Build deck name -> did map
  const decks: Record<string, { name: string; desc?: string }> = {};
  for (const [did, deck] of Object.entries(decksJson)) {
    decks[did] = deck as { name: string; desc?: string };
  }

  // Read all notes
  const notesResult = db.exec('SELECT id, guid, mid, tags, flds, sfld, csum FROM notes ORDER BY id');
  const notes = notesResult.length ? notesResult[0].values : [];

  // Read all cards
  const cardsResult = db.exec('SELECT id, nid, did, ord FROM cards ORDER BY id');
  const cards = cardsResult.length ? cardsResult[0].values : [];

  // Group cards by nid
  const cardsByNid = new Map<number, Array<{ did: number; ord: number }>>();
  for (const [, nid, did, ord] of cards) {
    if (!cardsByNid.has(Number(nid))) cardsByNid.set(Number(nid), []);
    cardsByNid.get(Number(nid))!.push({ did: Number(did), ord: Number(ord) });
  }

  // If deckName filter, find its did
  let targetDid: number | null = null;
  if (opts.deckName) {
    for (const [did, deck] of Object.entries(decks)) {
      if (deck.name === opts.deckName) {
        targetDid = Number(did);
        break;
      }
    }
    if (targetDid === null) {
      throw new AnkiImportError(`Deck "${opts.deckName}" not found`);
    }
  }

  // Process notes into per-deck items
  const deckItems = new Map<number, StudyItem[]>();
  const deckNames = new Map<number, string>();

  for (const [id, , mid, tags, flds] of notes) {
    report.notes++;
    const midNum = Number(mid);
    const model = modelsJson[String(midNum)];
    if (!model) {
      report.skipped++;
      report.skippedReasons['unknown model'] = (report.skippedReasons['unknown model'] ?? 0) + 1;
      continue;
    }

    const fields = String(flds).split('\x1f');
    const fieldNames = model.flds.map((f: { name: string }) => f.name);
    const fieldMap = Object.fromEntries(fieldNames.map((name: string, i: number) => [name, fields[i] ?? '']));

    // Determine deck for this note (from its first card)
    const noteCards = cardsByNid.get(Number(id)) ?? [];
    if (noteCards.length === 0) {
      // Note has no cards - skip in main loop, will be handled in "Imported" section below
      continue;
    }
    let did = noteCards[0]!.did;
    if (targetDid !== null && did !== targetDid) {
      report.skipped++;
      report.skippedReasons['wrong deck'] = (report.skippedReasons['wrong deck'] ?? 0) + 1;
      continue;
    }

    const deckName = decks[String(did)]?.name ?? 'Default';
    deckNames.set(did, deckName);
    if (!deckItems.has(did)) deckItems.set(did, []);

    // Handle different model types
    if (model.type === 1) {
      // Cloze model
      report.clozeNotes++;
      const text = fieldMap[fieldNames[0]] ?? '';
      const extra = fieldMap[fieldNames[1]] ?? '';
      const stats = { images: 0, sounds: 0 };
      const extraText = htmlToText(extra, stats);
      report.mediaReferencesDropped += stats.images + stats.sounds;

      // Extract all cloze deletions - capture everything between :: and }}
      const clozeMatches = [...text.matchAll(/\{\{c(\d+)::([^}]+)\}\}/g)];
      if (clozeMatches.length === 0) {
        report.skipped++;
        report.skippedReasons['cloze without deletions'] = (report.skippedReasons['cloze without deletions'] ?? 0) + 1;
        continue;
      }

      // Group by cloze number
      const byCloze = new Map<string, { answers: string[]; hints: string[] }>();
      for (const [, num, ans] of clozeMatches) {
        if (!byCloze.has(num)) byCloze.set(num, { answers: [], hints: [] });
        const parts = ans.split('::');
        byCloze.get(num)!.answers.push(parts[0]);
        if (parts[1]) byCloze.get(num)!.hints.push(parts[1]);
      }

      // Create one item per cloze
      for (const [num, data] of byCloze) {
        const prompt = text.replace(/\{\{c(\d+)::([^}]+)\}\}/g, (_m: string, n: string, content: string) => {
          const ans = content.split('::')[0];
          return n === num && data.answers.includes(ans) ? '_____' : ans;
        });
        const tagsList = String(tags).trim() ? String(tags).split(/\s+/).filter(Boolean) : undefined;
        // For cloze, use the hint from the cloze deletion (::hint part)
        const hint = data.hints[0] || undefined;
        const item = newItem({
          prompt: htmlToText(prompt, { images: 0, sounds: 0 }),
          answer: data.answers.join(' / '),
          hint: hint || undefined,
          explanation: extraText || undefined,
          tags: tagsList,
        });
        deckItems.get(did)!.push(item);
        report.imported++;
      }
    } else if (model.tmpls.length >= 2) {
      // Basic (and reversed card) - two templates, but we only import the first card
      report.reversedNotes++;
      const front = fieldMap[fieldNames[0]] ?? '';
      const back = fieldMap[fieldNames[1]] ?? '';
      const stats = { images: 0, sounds: 0 };
      const prompt = htmlToText(front, stats);
      const answer = htmlToText(back, stats);
      report.mediaReferencesDropped += stats.images + stats.sounds;

      if (!prompt.trim() || !answer.trim()) {
        report.skipped++;
        report.skippedReasons['empty front or back'] = (report.skippedReasons['empty front or back'] ?? 0) + 1;
      } else {
        // Anki stores tags with leading/trailing space and spaces replaced by underscores
        const tagsList = String(tags).trim() ? String(tags).split(/\s+/).map(t => t.replace(/ /g, '_')).filter(Boolean) : undefined;
        // Only import first card (front->back), ignore reversed
        const item = newItem({
          prompt,
          answer,
          tags: tagsList,
        });
        deckItems.get(did)!.push(item);
        report.imported++;
      }
    } else {
      // Basic or other single-template models
      const front = fieldMap[fieldNames[0]] ?? '';
      const back = fieldMap[fieldNames[1]] ?? '';
      // Use field names to determine special fields, not position
      const exampleField = fieldNames.find((n: string) => n.toLowerCase() === 'example');
      const hintField = fieldNames.find((n: string) => n.toLowerCase() === 'hint');
      const explanationField = fieldNames.find((n: string) => n.toLowerCase() === 'explanation');
      const example = exampleField ? fieldMap[exampleField] : '';
      const hint = hintField ? fieldMap[hintField] : '';
      const explanation = explanationField ? fieldMap[explanationField] : '';

      const stats = { images: 0, sounds: 0 };
      const prompt = htmlToText(front, stats);
      const answer = htmlToText(back, stats);
      const exampleText = example ? htmlToText(example, stats) : '';
      const hintText = hint ? htmlToText(hint, stats) : '';
      const explanationText = explanation ? htmlToText(explanation, stats) : '';
      report.mediaReferencesDropped += stats.images + stats.sounds;

      if (!prompt.trim() || !answer.trim()) {
        report.skipped++;
        report.skippedReasons['empty front or back'] = (report.skippedReasons['empty front or back'] ?? 0) + 1;
      } else {
        const tagsList = String(tags).trim() ? String(tags).split(/\s+/).filter(Boolean) : undefined;
        const item = newItem({
          prompt,
          answer,
          example: exampleText || undefined,
          hint: hintText || undefined,
          explanation: explanationText || undefined,
          tags: tagsList,
        });
        deckItems.get(did)!.push(item);
        report.imported++;
      }
    }
  }

  // Collect decks that have items
  const resultDecks: Array<{ name: string; items: StudyItem[] }> = [];
  const didsWithItems = new Set<number>();

  for (const [did, items] of deckItems) {
    if (items.length > 0) {
      const name = deckNames.get(did) ?? 'Default';
      // Convert "Deck::Subdeck" to "Deck / Subdeck"
      const displayName = name.replace(/::/g, ' / ');
      resultDecks.push({ name: displayName, items });
      didsWithItems.add(did);
    }
  }

  // Handle notes without cards - put in "Imported" deck
  let importedDeckItems: StudyItem[] = [];
  for (const [id, , mid, _tags, flds] of notes) {
    const noteCards = cardsByNid.get(Number(id)) ?? [];
    if (noteCards.length === 0) {
      // This note has no cards - need to process it
      const midNum = Number(mid);
      const model = modelsJson[String(midNum)];
      if (model) {
        // Process this note similarly
        const fields = String(flds).split('\x1f');
        const fieldNames = model.flds.map((f: { name: string }) => f.name);
        const fieldMap = Object.fromEntries(fieldNames.map((name: string, i: number) => [name, fields[i] ?? '']));
        const stats = { images: 0, sounds: 0 };
        const front = fieldMap[fieldNames[0]] ?? '';
        const back = fieldMap[fieldNames[1]] ?? '';
        const prompt = htmlToText(front, stats);
        const answer = htmlToText(back, stats);
        if (prompt.trim() && answer.trim()) {
          importedDeckItems.push(newItem({ prompt, answer }));
          report.imported++;
        }
      }
    }
  }

  // If there are items without cards, add an "Imported" deck
  if (importedDeckItems.length > 0) {
    resultDecks.unshift({ name: 'Imported', items: importedDeckItems });
  }

  // Check for empty decks (decks in the package that have no notes/cards)
  for (const [did, deck] of Object.entries(decks)) {
    if (!didsWithItems.has(Number(did)) && Number(did) !== 1) {
      report.emptyDecks.push(deck.name.replace(/::/g, ' / '));
    }
  }

  // Flatten all items
  const allItems = resultDecks.flatMap((d) => d.items);

  db.close();

  return { decks: resultDecks, items: allItems, skipped: report.skipped, report };
}

/** Describe an import report as human-readable lines. */
export function describeAnkiReport(report: AnkiImportReport): string[] {
  const lines: string[] = [];
  lines.push(`Notes in file: ${report.notes}`);
  lines.push(`Imported as cards: ${report.imported}`);
  if (report.skipped) lines.push(`Skipped ${report.skipped} (${Object.entries(report.skippedReasons).map(([k, v]) => `${k}: ${v}`).join(', ')})`);
  if (report.clozeNotes) lines.push(`Cloze notes expanded: ${report.clozeNotes}`);
  if (report.reversedNotes) lines.push(`Reversed notes (2 cards each): ${report.reversedNotes}`);
  if (report.mediaFiles) lines.push(`Media files in package: ${report.mediaFiles} (not imported — Media is not imported, references are dropped)`);
  if (report.mediaReferencesDropped) lines.push(`Media references dropped: ${report.mediaReferencesDropped}`);
  if (report.emptyDecks.length) lines.push(`Empty decks skipped: ${report.emptyDecks.join(', ')}`);
  return lines;
}

/** Export a StudySet as an .apkg (Uint8Array ZIP). */
export async function exportApkg(set: StudySet, opts: AnkiExportOptions = {}): Promise<AnkiExportResult> {
  const SQL = opts.sql ?? (await initSqlJs({ locateFile: () => 'sql-wasm.wasm' }));
  const now = opts.now ?? Date.now();
  const db = new SQL.Database();

  // Create schema (Anki 2.1 / schema v11)
  db.run(`
    CREATE TABLE col (
      id integer primary key, crt integer not null, mod integer not null,
      scm integer not null, ver integer not null, dty integer not null,
      usn integer not null, ls integer not null, conf text not null,
      models text not null, decks text not null, dconf text not null, tags text not null
    )
  `);
  db.run(`
    CREATE TABLE notes (
      id integer primary key, guid text not null, mid integer not null,
      mod integer not null, usn integer not null, tags text not null,
      flds text not null, sfld integer not null, csum integer not null,
      flags integer not null, data text not null
    )
  `);
  db.run(`
    CREATE TABLE cards (
      id integer primary key, nid integer not null, did integer not null,
      ord integer not null, mod integer not null, usn integer not null,
      type integer not null, queue integer not null, due integer not null,
      ivl integer not null, factor integer not null, reps integer not null,
      lapses integer not null, left integer not null, odue integer not null,
      odid integer not null, flags integer not null, data text not null
    )
  `);
  db.run(`
    CREATE TABLE revlog (
      id integer primary key, cid integer not null, usn integer not null,
      ease integer not null, ivl integer not null, lastIvl integer not null,
      factor integer not null, time integer not null, type integer not null
    )
  `);
  db.run(`
    CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null)
  `);

  // Model: Study Hub Basic (5 fields: Front, Back, Example, Hint, Explanation)
  const model = {
    name: 'Study Hub Basic',
    type: 0, // standard
    flds: [
      { name: 'Front', ord: 0, sticky: false, rtl: false, font: 'Arial', size: 20, description: '', plainText: false, collapsed: false, excludeFromSearch: false, tag: '' },
      { name: 'Back', ord: 1, sticky: false, rtl: false, font: 'Arial', size: 20, description: '', plainText: false, collapsed: false, excludeFromSearch: false, tag: '' },
      { name: 'Example', ord: 2, sticky: false, rtl: false, font: 'Arial', size: 20, description: '', plainText: false, collapsed: false, excludeFromSearch: false, tag: '' },
      { name: 'Hint', ord: 3, sticky: false, rtl: false, font: 'Arial', size: 20, description: '', plainText: false, collapsed: false, excludeFromSearch: false, tag: '' },
      { name: 'Explanation', ord: 4, sticky: false, rtl: false, font: 'Arial', size: 20, description: '', plainText: false, collapsed: false, excludeFromSearch: false, tag: '' },
    ],
    tmpls: [
      {
        name: 'Card 1',
        ord: 0,
        qfmt: '{{Front}}',
        afmt: '{{FrontSide}}<hr id=answer>{{Back}}{{#Example}}<br><br><i>{{Example}}</i>{{/Example}}{{#Hint}}<br><br><b>Hint:</b> {{Hint}}{{/Hint}}{{#Explanation}}<br><br><b>Explanation:</b> {{Explanation}}{{/Explanation}}',
        bqfmt: '',
        bafmt: '',
        did: null,
        bfont: 'Arial',
        bsize: 20,
      },
    ],
    css: '.card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; } .card.night { color: white; background-color: #2a2a2a; } hr#answer { border: 0; border-bottom: 1px solid #ccc; margin: 15px 0; }',
    latexPre: '\\documentclass[12pt]{article}\\special{papersize=3in,5in}\\usepackage[utf8]{inputenc}\\usepackage{amssymb,amsmath}\\pagestyle{empty}\\setlength{\\parindent}{0in}\\begin{document}',
    latexPost: '\\end{document}',
    req: [[0, 'all', 0]],
    sortf: 0,
    usn: 0,
  };

  // Default deck config
  const dconf = {
    '1': {
      name: 'Default',
      new: { del: 10, ord: 1, sep: 3, bury: true, mix: 0, perDay: 20, perSession: 20, initialFactor: 2500, lapses: { del: 10, mult: 0, minInt: 1, leechFails: 8, leechAction: 0 } },
      rev: { perDay: 100, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, bury: true },
      lapses: { del: 10, mult: 0, minInt: 1, leechFails: 8, leechAction: 0 },
      timer: 0,
      autocorrect: 0,
      dyn: false,
      maxTaken: 60,
      usn: 0,
    },
  };

  // Decks: Default (id 1) + our set's deck
  const deckId = Math.floor(Math.random() * 0x7fffffff) | 0x80000000; // Negative for dynamic decks
  const decks = {
    '1': { name: 'Default', desc: '', conf: 1, dyn: 0, collapsed: false, browserCollapsed: false, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0], newTodayFiltered: 0, revTodayFiltered: 0, lrnTodayFiltered: 0, filteredPct: 1.0, usn: 0, extendNew: 0, extendRev: 0, mod: now },
    [String(deckId)]: { name: set.title, desc: set.description ?? '', conf: 1, dyn: 0, collapsed: false, browserCollapsed: false, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0], newTodayFiltered: 0, revTodayFiltered: 0, lrnTodayFiltered: 0, filteredPct: 1.0, usn: 0, extendNew: 0, extendRev: 0, mod: now },
  };

  // Insert col - conf needs curModel set to our model ID
  const conf = { curModel: String(STUDY_HUB_MODEL_ID) };
  db.run(
    "INSERT INTO col VALUES (1, ?, ?, 0, 11, 0, 0, 0, ?, ?, ?, ?, '{}')",
    [now, now, JSON.stringify(conf), JSON.stringify({ [STUDY_HUB_MODEL_ID]: model }), JSON.stringify(decks), JSON.stringify(dconf)]
  );

  // Insert notes and cards - only for items with both prompt and answer
  let noteId = 1;
  let cardId = 1;
  let exported = 0;
  let skipped = 0;
  let skippedImages = 0;

  for (const item of set.items) {
    const prompt = item.prompt ?? '';
    const answer = item.answer ?? '';
    const example = item.example ?? '';
    const hint = item.hint ?? '';
    const explanation = item.explanation ?? '';

    // Skip empty front/back
    if (!prompt.trim()) {
      // If it has an image but no prompt, count as skippedImages but still skip
      if (item.imageId) skippedImages++;
      skipped++;
      continue;
    }
    if (!answer.trim()) {
      if (item.imageId) skippedImages++;
      skipped++;
      continue;
    }
    if (item.imageId) skippedImages++;

    // Prepare fields (escape for Anki: HTML is stored as-is, but we ensure safe content)
    const fields = [
      escapeHtml(prompt),
      escapeHtml(answer),
      escapeHtml(example),
      escapeHtml(hint),
      escapeHtml(explanation),
    ];
    const flds = fields.join('\x1f');
    const sfld = stripHtml(fields[0]);
    const csum = fieldChecksum(sfld);
    // Anki stores tags with leading/trailing space and spaces replaced by underscores
    const tags = item.tags?.length ? ' ' + item.tags.map(t => t.replace(/ /g, '_')).join(' ') + ' ' : '';
    const guid = ankiGuid(`${set.id}:${item.id}`);

    db.run(
      'INSERT INTO notes VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, \'\')',
      [noteId, guid, STUDY_HUB_MODEL_ID, now, tags, flds, sfld, csum]
    );

    // One card per note (ord 0)
    db.run(
      'INSERT INTO cards VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, 0, 2500, 0, 0, 0, 0, 0, 0, \'\')',
      [cardId, noteId, deckId, 0, now, exported + 1] // due = 1-based position for new cards
    );

    noteId++;
    cardId++;
    exported++;
  }

  // Export DB and zip
  const dbBytes = db.export();
  db.close();

  const zip = zipSync({
    'collection.anki2': dbBytes,
    media: strToU8(JSON.stringify({})),
  });

  return { bytes: zip, exported, skipped, skippedImages };
}

/** Escape text for safe HTML storage in Anki fields. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // Don't escape " - Anki stores it as-is in fields
    .replace(/'/g, '&#39;')
    .replace(/\n/g, '<br>');
}