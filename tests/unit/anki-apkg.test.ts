// @vitest-environment node
/**
 * Anki .apkg import/export: round trip, independent structural check of the
 * exported file, and parsing of a hand-built fixture deck.
 */
import { createHash } from 'node:crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import initSqlJs from 'sql.js';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import {
  exportApkg,
  parseApkg,
  describeAnkiReport,
  sha1Hex,
  fieldChecksum,
  ankiGuid,
  htmlToText,
  AnkiImportError,
  STUDY_HUB_MODEL_ID,
} from '../../src/core/anki.js';
import { newItem, type StudySet } from '../../src/core/library.js';

let SQL: Awaited<ReturnType<typeof initSqlJs>>;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function makeSet(items: ReturnType<typeof newItem>[], extra: Partial<StudySet> = {}): StudySet {
  return { id: 'set_test1', title: 'Spanish Basics', type: 'vocab', items, source: 'manual', createdAt: 1, updatedAt: 1, ...extra };
}

const nodeSha1 = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex');
const strip = <T extends { id: string }>(items: T[]) => items.map(({ id: _id, ...rest }) => rest);

describe('sha1 / guid / checksum helpers', () => {
  it('sha1Hex matches node crypto for varied inputs', () => {
    for (const s of ['', 'abc', 'hello world', 'ü€😀 unicode', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000)]) {
      expect(sha1Hex(s)).toBe(nodeSha1(s));
    }
  });

  it('fieldChecksum is the first 8 hex digits of sha1 of the tag-stripped field', () => {
    expect(fieldChecksum('<b>hello</b> &amp; co')).toBe(parseInt(nodeSha1('hello & co').slice(0, 8), 16));
  });

  it('ankiGuid is stable, base91-only and non-empty', () => {
    const g = ankiGuid('a:b');
    expect(g).toBe(ankiGuid('a:b'));
    expect(g).not.toBe(ankiGuid('a:c'));
    expect(g).toMatch(/^[A-Za-z0-9!#$%&()*+,\-./:;<=>?@[\]^_`{|}~]{8,11}$/);
  });

  it('htmlToText converts simple html and counts dropped media', () => {
    const stats = { images: 0, sounds: 0 };
    const t = htmlToText('<div>one<br>two</div><p>a &amp; b&nbsp;c &lt;3</p><ul><li>x</li><li>y</li></ul><img src="a.png">[sound:a.mp3]<b>bold</b>', stats);
    expect(t).toBe('one\ntwo\na & b c <3\n- x\n- y\nbold');
    expect(stats).toEqual({ images: 1, sounds: 1 });
  });
});

describe('exportApkg', () => {
  const items = [
    newItem({ prompt: 'hola', answer: 'hello', example: 'Hola, ¿qué tal?', hint: 'greeting', explanation: 'informal', tags: ['greetings', 'unit one'] }),
    newItem({ prompt: 'a < b & "c"', answer: 'line1\nline2' }),
    newItem({ prompt: '', answer: 'image only', imageId: 'img_1' }),
    newItem({ prompt: 'empty answer', answer: '  ' }),
  ];
  const set = makeSet(items, { description: 'Test deck' });

  it('writes a structurally valid package (independent check via sql.js)', async () => {
    const r = await exportApkg(set, { sql: SQL, now: 1_760_000_000_000 });
    expect(r.exported).toBe(2);
    expect(r.skipped).toBe(2);
    expect(r.skippedImages).toBe(1);

    const files = unzipSync(r.bytes);
    expect(Object.keys(files).sort()).toEqual(['collection.anki2', 'media']);
    expect(JSON.parse(strFromU8(files.media))).toEqual({});

    const db = new SQL.Database(files['collection.anki2']);
    const one = (q: string) => db.exec(q)[0].values[0][0];
    expect(one('SELECT count(*) FROM notes')).toBe(2);
    expect(one('SELECT count(*) FROM cards')).toBe(2);
    expect(one('SELECT count(*) FROM col')).toBe(1);
    expect(one('SELECT count(*) FROM revlog')).toBe(0);
    expect(one('SELECT count(*) FROM graves')).toBe(0);
    expect(one('SELECT ver FROM col')).toBe(11);
    // Ids must be real integers (sql.js binds big JS numbers as doubles; column affinity must fix that).
    expect(one('SELECT typeof(id) || typeof(mid) || typeof(csum) FROM notes LIMIT 1')).toBe('integerintegerinteger');
    expect(one('SELECT typeof(id) || typeof(nid) || typeof(did) FROM cards LIMIT 1')).toBe('integerintegerinteger');
    expect(one('SELECT count(DISTINCT id) FROM notes')).toBe(2);
    expect(one('SELECT count(DISTINCT guid) FROM notes')).toBe(2);
    expect(one('SELECT count(*) FROM cards c JOIN notes n ON n.id = c.nid')).toBe(2);

    const col = db.exec('SELECT models, decks, dconf, conf FROM col')[0].values[0].map(v => JSON.parse(String(v)));
    const [models, decks, dconf, conf] = col;
    expect(Object.keys(models)).toEqual([String(STUDY_HUB_MODEL_ID)]);
    expect(models[STUDY_HUB_MODEL_ID].flds.map((f: { name: string }) => f.name)).toEqual(['Front', 'Back', 'Example', 'Hint', 'Explanation']);
    expect(models[STUDY_HUB_MODEL_ID].tmpls).toHaveLength(1);
    expect(dconf['1']).toBeTruthy();
    const deckIds = Object.keys(decks);
    expect(deckIds).toContain('1');
    expect(deckIds).toHaveLength(2);
    const did = deckIds.find(k => k !== '1')!;
    expect(decks[did].name).toBe('Spanish Basics');
    expect(decks[did].desc).toBe('Test deck');
    expect(one('SELECT DISTINCT did FROM cards')).toBe(Number(did));
    expect(conf.curModel).toBe(String(STUDY_HUB_MODEL_ID));

    // Every note: 5 fields, correct csum (sha1 of stripped first field), guid shape, model id.
    const rows = db.exec('SELECT guid, mid, tags, flds, sfld, csum FROM notes ORDER BY id')[0].values;
    for (const [guid, mid, , flds, sfld, csum] of rows) {
      expect(String(flds).split('\x1f')).toHaveLength(5);
      expect(mid).toBe(STUDY_HUB_MODEL_ID);
      expect(String(guid).length).toBeGreaterThanOrEqual(8);
      expect(csum).toBe(parseInt(nodeSha1(String(sfld)).slice(0, 8), 16));
    }
    expect(rows[0][2]).toBe(' greetings unit_one ');
    expect(String(rows[0][3]).split('\x1f')).toEqual(['hola', 'hello', 'Hola, ¿qué tal?', 'greeting', 'informal']);
    // HTML-escaped, newline as <br>; sort field is the stripped/decoded first field.
    expect(String(rows[1][3]).split('\x1f').slice(0, 2)).toEqual(['a &lt; b &amp; "c"', 'line1<br>line2']);
    expect(rows[1][4]).toBe('a < b & "c"');
    // All cards are new, due is a 1-based position.
    expect(db.exec('SELECT type, queue, ivl, reps, due FROM cards ORDER BY id')[0].values).toEqual([
      [0, 0, 0, 0, 1],
      [0, 0, 0, 0, 2],
    ]);
    db.close();
  });

  it('is deterministic for the same set and clock (stable guids so re-import updates in Anki)', async () => {
    const a = await exportApkg(set, { sql: SQL, now: 1_760_000_000_000 });
    const b = await exportApkg(set, { sql: SQL, now: 1_760_000_000_000 });
    const dbA = new SQL.Database(unzipSync(a.bytes)['collection.anki2']);
    const dbB = new SQL.Database(unzipSync(b.bytes)['collection.anki2']);
    const q = 'SELECT guid, csum FROM notes ORDER BY id';
    expect(dbA.exec(q)[0].values).toEqual(dbB.exec(q)[0].values);
  });

  it('round trips: export -> import gives the same cards', async () => {
    const original = [
      newItem({ prompt: 'hola', answer: 'hello', example: 'Hola, ¿qué tal?', hint: 'greeting', explanation: 'informal', tags: ['greetings', 'unit_one'] }),
      newItem({ prompt: 'a < b & "c"', answer: 'line1\nline2' }),
      newItem({ prompt: 'ñandú', answer: 'rhea 🦤' }),
    ];
    const { bytes } = await exportApkg(makeSet(original), { sql: SQL });
    const back = await parseApkg(bytes, { sql: SQL });
    expect(back.decks).toHaveLength(1);
    expect(back.decks[0].name).toBe('Spanish Basics');
    expect(back.skipped).toBe(0);
    expect(strip(back.items)).toEqual(strip(original));
  });

  it('exports an empty set as a valid empty package', async () => {
    const r = await exportApkg(makeSet([]), { sql: SQL });
    expect(r.exported).toBe(0);
    const back = await parseApkg(r.bytes, { sql: SQL });
    expect(back.items).toEqual([]);
    expect(back.decks).toEqual([]);
    expect(back.report.emptyDecks).toEqual(['Spanish Basics']);
  });
});

// ── hand-built fixture deck ────────────────────────────────────────────────────

const FIXTURE_SCHEMA = [
  'CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null)',
  'CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null)',
  'CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null)',
  'CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null)',
  'CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null)',
];

const MODELS = {
  '100': { name: 'Basic', type: 0, flds: [{ name: 'Front' }, { name: 'Back' }], tmpls: [{}] },
  '101': { name: 'Basic (and reversed card)', type: 0, flds: [{ name: 'Front' }, { name: 'Back' }], tmpls: [{}, {}] },
  '102': { name: 'Cloze', type: 1, flds: [{ name: 'Text' }, { name: 'Back Extra' }], tmpls: [{}] },
  '103': { name: 'Vocab', type: 0, flds: [{ name: 'Word' }, { name: 'Meaning' }, { name: 'Example' }, { name: 'Add Reverse' }], tmpls: [{}] },
};

interface FixtureNote {
  id: number;
  mid: number;
  flds: string[];
  tags?: string;
  cards: { did: number; ord: number }[];
}

function buildCollection(notes: FixtureNote[], decks: Record<string, { name: string }>): Uint8Array {
  const db = new FIXTURE_SQL.Database();
  FIXTURE_SCHEMA.forEach(s => db.run(s));
  db.run("INSERT INTO col VALUES (1, 0, 0, 0, 11, 0, 0, 0, '{}', ?, ?, '{}', '{}')", [JSON.stringify(MODELS), JSON.stringify(decks)]);
  let cardId = 5000;
  for (const n of notes) {
    db.run("INSERT INTO notes VALUES (?, ?, ?, 0, 0, ?, ?, '', 0, 0, '')", [n.id, `g${n.id}`, n.mid, n.tags ?? '', n.flds.join('\x1f')]);
    for (const c of n.cards) db.run("INSERT INTO cards VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '')", [cardId++, n.id, c.did, c.ord]);
  }
  const bytes = db.export();
  db.close();
  return bytes;
}

let FIXTURE_SQL: Awaited<ReturnType<typeof initSqlJs>>;
beforeAll(async () => {
  FIXTURE_SQL = await initSqlJs();
});

function buildPackage(notes: FixtureNote[], decks: Record<string, { name: string }>): Uint8Array {
  return zipSync({
    'collection.anki2': buildCollection(notes, decks),
    media: strToU8(JSON.stringify({ '0': 'cat.png', '1': 'meow.mp3' })),
    '0': new Uint8Array([1, 2, 3]),
    '1': new Uint8Array([4, 5, 6]),
  });
}

describe('parseApkg fixture', () => {
  const decks = { '1': { name: 'Default' }, '10': { name: 'Biology::Cells' }, '20': { name: 'Languages' }, '30': { name: 'Unused' } };
  let pkg: Uint8Array;

  beforeAll(() => {
    pkg = buildPackage(
      [
        { id: 1, mid: 100, flds: ['<b>Mitochondria</b>', '<div>Powerhouse of the cell</div><div>makes ATP&nbsp;&amp; heat</div>'], tags: ' bio  cells ', cards: [{ did: 10, ord: 0 }] },
        { id: 2, mid: 101, flds: ['perro', 'dog'], cards: [{ did: 20, ord: 0 }, { did: 20, ord: 1 }] },
        {
          id: 3,
          mid: 102,
          flds: ['The {{c1::nucleus::organelle}} holds {{c2::DNA}}.', '<i>extra info</i>'],
          cards: [{ did: 10, ord: 0 }, { did: 10, ord: 1 }],
        },
        { id: 4, mid: 103, flds: ['gato', 'cat<br>(animal)', 'El gato duerme.', 'y'], cards: [{ did: 20, ord: 0 }] },
        { id: 5, mid: 100, flds: ['<img src="cat.png">', 'a cat picture'], cards: [{ did: 20, ord: 0 }] },
        { id: 6, mid: 100, flds: ['only front', ''], cards: [{ did: 20, ord: 0 }] },
        { id: 7, mid: 100, flds: ['sound [sound:meow.mp3]', 'meow'], cards: [{ did: 20, ord: 0 }] },
      ],
      decks,
    );
  });

  it('maps notes, cloze, html, tags and decks', async () => {
    const r = await parseApkg(pkg, { sql: SQL });
    expect(r.decks.map(d => d.name)).toEqual(['Biology / Cells', 'Languages']);

    expect(strip(r.decks[0].items)).toEqual([
      { prompt: 'Mitochondria', answer: 'Powerhouse of the cell\nmakes ATP & heat', tags: ['bio', 'cells'] },
      { prompt: 'The _____ holds DNA.', answer: 'nucleus', hint: 'organelle', explanation: 'extra info' },
      { prompt: 'The nucleus holds _____.', answer: 'DNA', explanation: 'extra info' },
    ]);

    expect(strip(r.decks[1].items)).toEqual([
      { prompt: 'perro', answer: 'dog' }, // reversed note imported once
      { prompt: 'gato', answer: 'cat\n(animal)', example: 'El gato duerme.' }, // "Add Reverse" ignored
      { prompt: 'sound', answer: 'meow' }, // [sound:] reference removed
    ]);
  });

  it('reports counts, skips and dropped media honestly', async () => {
    const r = await parseApkg(pkg, { sql: SQL });
    const rep = r.report;
    expect(rep.notes).toBe(7);
    expect(rep.imported).toBe(6);
    expect(rep.skipped).toBe(2);
    expect(rep.skippedReasons).toEqual({ 'empty front or back': 2 });
    expect(rep.clozeNotes).toBe(1);
    expect(rep.reversedNotes).toBe(1);
    expect(rep.mediaFiles).toBe(2);
    expect(rep.mediaReferencesDropped).toBe(2);
    expect(rep.emptyDecks).toEqual(['Unused']);
    expect(r.skipped).toBe(2);
    expect(r.items).toHaveLength(6);
    const text = describeAnkiReport(rep).join(' ');
    expect(text).toMatch(/Media is not imported/);
    expect(text).toMatch(/Skipped 2/);
  });

  it('handles an empty deck (no notes)', async () => {
    const r = await parseApkg(buildPackage([], { '1': { name: 'Default' } }), { sql: SQL });
    expect(r.items).toEqual([]);
    expect(r.decks).toEqual([]);
    expect(r.report.notes).toBe(0);
    expect(r.report.imported).toBe(0);
  });

  it('puts notes without cards in an "Imported" group', async () => {
    const r = await parseApkg(buildPackage([{ id: 1, mid: 100, flds: ['q', 'a'], cards: [] }], { '1': { name: 'Default' } }), { sql: SQL });
    expect(r.decks.map(d => d.name)).toEqual(['Imported']);
  });

  it('prefers collection.anki21 over a placeholder collection.anki2', async () => {
    const note = (front: string): FixtureNote[] => [{ id: 1, mid: 100, flds: [front, 'x'], cards: [{ did: 1, ord: 0 }] }];
    const d = { '1': { name: 'Default' } };
    const zip = zipSync({ 'collection.anki2': buildCollection(note('dummy'), d), 'collection.anki21': buildCollection(note('real'), d), media: strToU8('{}') });
    const r = await parseApkg(zip, { sql: SQL });
    expect(r.items[0].prompt).toBe('real');
  });

  it('gives clear errors for bad input', async () => {
    await expect(parseApkg(strToU8('not a zip'), { sql: SQL })).rejects.toBeInstanceOf(AnkiImportError);
    await expect(parseApkg(zipSync({ media: strToU8('{}') }), { sql: SQL })).rejects.toThrow(/No collection/);
    await expect(parseApkg(zipSync({ 'collection.anki21b': new Uint8Array([1, 2, 3]), media: strToU8('{}') }), { sql: SQL })).rejects.toThrow(/Support older Anki versions/);
    await expect(parseApkg(zipSync({ 'collection.anki2': strToU8('garbage, not sqlite at all, definitely'), media: strToU8('{}') }), { sql: SQL })).rejects.toBeInstanceOf(AnkiImportError);
  });
});
