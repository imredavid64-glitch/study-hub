import { describe, it, expect } from 'vitest';
import {
  countBy,
  filterPlaces,
  formatKm,
  haversineKm,
  isExpired,
  isValidCoord,
  mapsLink,
  placesFromRows,
  typeMeta,
  type PlaceRowTuple,
} from '../../src/features/qbank/studymap.js';

const rows: PlaceRowTuple[] = [
  ['a', 'Central Library', 'library', 'Mumbai', 19.076, 72.8777, '1 Main St', '', ''],
  ['b', 'SAT Centre One', 'sat_centre', 'Mumbai', 19.1, 72.9, 'Andheri', 'SAT', '2026-11-07'],
  ['c', 'Thane Library', 'library', 'Thane', 19.2183, 72.9781, '', '', ''],
  ['d', 'London Test Hall', 'sat_centre', 'London', 51.5074, -0.1278, 'Strand', 'SAT', ''],
];
const places = placesFromRows(rows);

describe('studymap helpers', () => {
  it('maps rows to places, omitting empty optional fields', () => {
    expect(places[0].exam).toBeUndefined();
    expect(places[0].validTill).toBeUndefined();
    expect(places[1]).toMatchObject({ exam: 'SAT', validTill: '2026-11-07' });
  });

  it('computes haversine distance', () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toBe(0);
    const d = haversineKm(places[0], places[3]);
    expect(d).toBeGreaterThan(7000);
    expect(d).toBeLessThan(7300);
    expect(haversineKm(places[0], places[1])).toBeCloseTo(haversineKm(places[1], places[0]), 6);
  });

  it('builds a maps link from coordinates', () => {
    expect(mapsLink({ lat: 1.5, lng: -2.5 })).toBe('https://www.google.com/maps/search/?api=1&query=1.5,-2.5');
  });

  it('validates coordinates', () => {
    expect(isValidCoord(10, 20)).toBe(true);
    expect(isValidCoord(91, 0)).toBe(false);
    expect(isValidCoord(0, 181)).toBe(false);
    expect(isValidCoord(NaN, 0)).toBe(false);
  });

  it('detects expired validity dates', () => {
    const now = new Date('2026-12-06T12:00:00');
    expect(isExpired('2026-11-07', now)).toBe(true);
    expect(isExpired('2026-12-06', now)).toBe(false);
    expect(isExpired('2027-01-01', now)).toBe(false);
    expect(isExpired(undefined, now)).toBe(false);
    expect(isExpired('garbage', now)).toBe(false);
  });

  it('falls back for unknown types', () => {
    expect(typeMeta('nope').label).toBe('Other');
    expect(typeMeta('library').label).toBe('Library');
  });
});

describe('filterPlaces', () => {
  it('filters by type, city, exam and text', () => {
    expect(filterPlaces(places, { type: 'library' }).map(r => r.place.id).sort()).toEqual(['a', 'c']);
    expect(filterPlaces(places, { city: 'Mumbai' })).toHaveLength(2);
    expect(filterPlaces(places, { exam: 'SAT' })).toHaveLength(2);
    expect(filterPlaces(places, { query: 'thane lib' }).map(r => r.place.id)).toEqual(['c']);
    expect(filterPlaces(places, { query: 'zzz' })).toEqual([]);
  });

  it('filters to ticked places', () => {
    const ticked = new Set(['d']);
    expect(filterPlaces(places, { onlyTicked: true, ticked }).map(r => r.place.id)).toEqual(['d']);
    expect(filterPlaces(places, { onlyTicked: true })).toEqual([]);
  });

  it('sorts by distance and applies a radius from an origin', () => {
    const origin = { lat: 19.07, lng: 72.88 };
    const all = filterPlaces(places, { origin });
    expect(all.map(r => r.place.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(all[0].km).toBeLessThan(2);
    const near = filterPlaces(places, { origin, radiusKm: 50 });
    expect(near.map(r => r.place.id)).toEqual(['a', 'b', 'c']);
  });

  it('sorts by city then name without an origin', () => {
    expect(filterPlaces(places, {}).map(r => r.place.id)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('counts and formats', () => {
    expect(countBy(places, p => p.type)).toEqual([
      ['library', 2],
      ['sat_centre', 2],
    ]);
    expect(formatKm(3.14159)).toBe('3.1 km');
    expect(formatKm(123.6)).toBe('124 km');
  });
});
