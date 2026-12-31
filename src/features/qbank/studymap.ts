/**
 * Pure Study Map logic. The data is a directory of real-world study places (exam centres, libraries,
 * government offices, airports). Filtering, searching, distance and link helpers live here; no DOM.
 */

export type PlaceType =
  | 'sat_centre'
  | 'library'
  | 'gov_offices'
  | 'airport'
  | 'foreign_lang_exam_centre'
  | 'other_places';

export interface Place {
  id: string;
  name: string;
  type: PlaceType | string;
  city: string;
  lat: number;
  lng: number;
  address: string;
  /** Exam the centre serves (e.g. "SAT"), if known. */
  exam?: string;
  /** ISO date until which the listing is valid, if known. */
  validTill?: string;
}

export type PlaceRowTuple = readonly [
  id: string,
  name: string,
  type: string,
  city: string,
  lat: number,
  lng: number,
  address: string,
  exam: string,
  validTill: string,
];

export interface TypeMeta {
  label: string;
  icon: string;
  color: string;
}

export const TYPE_META: Record<PlaceType, TypeMeta> = {
  sat_centre: { label: 'Exam centre', icon: '🎓', color: '#8b5cf6' },
  library: { label: 'Library', icon: '📚', color: '#2563eb' },
  foreign_lang_exam_centre: { label: 'Language exam centre', icon: '🌍', color: '#0d9488' },
  gov_offices: { label: 'Government office', icon: '🏛️', color: '#dc2626' },
  airport: { label: 'Airport', icon: '✈️', color: '#ea580c' },
  other_places: { label: 'Other', icon: '📍', color: '#64748b' },
};

export function typeMeta(type: string): TypeMeta {
  return (TYPE_META as Record<string, TypeMeta>)[type] ?? TYPE_META.other_places;
}

export function placesFromRows(rows: readonly PlaceRowTuple[]): Place[] {
  return rows.map(([id, name, type, city, lat, lng, address, exam, validTill]) => {
    const p: Place = { id, name, type, city, lat, lng, address };
    if (exam) p.exam = exam;
    if (validTill) p.validTill = validTill;
    return p;
  });
}

/** Google Maps link built from coordinates (the old per-place links were unreliable placeholders). */
export function mapsLink(p: Pick<Place, 'lat' | 'lng'>): string {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

export function isValidCoord(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** Great-circle distance in kilometres. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (d: number): number => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** True when a validity date (YYYY-MM-DD) is in the past relative to `now`. */
export function isExpired(validTill: string | undefined, now: Date = new Date()): boolean {
  if (!validTill) return false;
  const t = Date.parse(validTill + 'T23:59:59');
  return Number.isFinite(t) && t < now.getTime();
}

export interface PlaceFilter {
  query?: string;
  type?: string;
  city?: string;
  exam?: string;
  /** Only places the user has ticked. */
  onlyTicked?: boolean;
  ticked?: ReadonlySet<string>;
  /** If set, restrict to this radius (km) around `origin`. */
  radiusKm?: number;
  origin?: { lat: number; lng: number };
}

export interface PlaceResult {
  place: Place;
  /** Distance from origin in km, when an origin was supplied. */
  km?: number;
}

export function filterPlaces(places: readonly Place[], f: PlaceFilter): PlaceResult[] {
  const words = (f.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const out: PlaceResult[] = [];
  for (const place of places) {
    if (f.type && place.type !== f.type) continue;
    if (f.city && place.city !== f.city) continue;
    if (f.exam && place.exam !== f.exam) continue;
    if (f.onlyTicked && !f.ticked?.has(place.id)) continue;
    if (words.length) {
      const hay = `${place.name} ${place.city} ${place.address} ${place.exam ?? ''} ${typeMeta(place.type).label}`.toLowerCase();
      if (!words.every(w => hay.includes(w))) continue;
    }
    const res: PlaceResult = { place };
    if (f.origin) {
      res.km = haversineKm(f.origin, place);
      if (f.radiusKm !== undefined && res.km > f.radiusKm) continue;
    }
    out.push(res);
  }
  if (f.origin) out.sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
  else out.sort((a, b) => a.place.city.localeCompare(b.place.city) || a.place.name.localeCompare(b.place.name));
  return out;
}

export function countBy<T>(items: readonly T[], key: (t: T) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + 1);
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function formatKm(km: number): string {
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}
