import { describe, it, expect } from 'vitest';
import { CURATED_BANKS } from '../../src/data/qbank-curated.js';
import { STUDYMAP_ROWS } from '../../src/data/studymap-places.js';
import { bankFromSeed, normalizeQuestion } from '../../src/features/qbank/banks.js';
import { isValidCoord, placesFromRows, TYPE_META } from '../../src/features/qbank/studymap.js';

describe('curated question banks: whole data set', () => {
  it('has the expected shape and size', () => {
    expect(CURATED_BANKS.length).toBe(25);
    const total = CURATED_BANKS.reduce((n, b) => n + b.questions.length, 0);
    expect(total).toBe(569);
  });

  it('has unique, well-formed bank ids and metadata', () => {
    const ids = CURATED_BANKS.map(b => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of CURATED_BANKS) {
      expect(b.id, 'id').toMatch(/^[a-z0-9-]+$/);
      expect(b.name.trim(), `${b.id} name`).not.toBe('');
      expect(b.exam.trim(), `${b.id} exam`).not.toBe('');
      expect(b.subject.trim(), `${b.id} subject`).not.toBe('');
      expect(b.questions.length, `${b.id} questions`).toBeGreaterThan(0);
    }
  });

  for (const bank of CURATED_BANKS) {
    describe(bank.id, () => {
      it('every question is self-consistent', () => {
        const problems: string[] = [];
        bank.questions.forEach((x, i) => {
          const tag = `#${i + 1} "${x.q.slice(0, 40)}"`;
          if (!x.q.trim()) problems.push(`${tag}: empty question`);
          if (!x.a.trim()) problems.push(`${tag}: empty answer`);
          if (!x.o) { problems.push(`${tag}: no options`); return; }
          const trimmed = x.o.map(o => o.trim());
          if (trimmed.some(o => !o)) problems.push(`${tag}: blank option`);
          if (new Set(trimmed).size !== trimmed.length) problems.push(`${tag}: duplicate options`);
          if (trimmed.length < 3) problems.push(`${tag}: fewer than 3 options`);
          const hits = trimmed.filter(o => o === x.a.trim()).length;
          if (hits !== 1) problems.push(`${tag}: answer "${x.a}" appears ${hits} times among options`);
        });
        expect(problems).toEqual([]);
      });

      it('has no duplicate questions within the bank', () => {
        const qs = bank.questions.map(x => x.q.trim().toLowerCase());
        expect(new Set(qs).size).toBe(qs.length);
      });

      it('survives normalisation unchanged (nothing would be dropped at load)', () => {
        const b = bankFromSeed(bank);
        b.questions.forEach((q, i) => {
          const res = normalizeQuestion({ q: q.q, o: q.o, a: q.a });
          expect(res.question, `${bank.id} #${i + 1}`).toBeDefined();
          expect(res.question!.a).toBe(q.a);
          expect(res.question!.o).toEqual(q.o);
        });
      });
    });
  }
});

describe('study map places data', () => {
  const places = placesFromRows(STUDYMAP_ROWS);

  it('has 328 places with unique ids', () => {
    expect(places.length).toBe(328);
    expect(new Set(places.map(p => p.id)).size).toBe(places.length);
  });

  it('has valid coordinates, names and known types', () => {
    for (const p of places) {
      expect(p.name.trim(), p.id).not.toBe('');
      expect(p.city.trim(), p.id).not.toBe('');
      expect(isValidCoord(p.lat, p.lng), p.id).toBe(true);
      expect(Object.keys(TYPE_META), p.id).toContain(p.type);
      if (p.validTill) expect(p.validTill).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
