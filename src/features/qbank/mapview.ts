/**
 * Study Map panel: a searchable directory of exam centres, libraries and other study places.
 * Offline-first: no map tiles. Each place links out to a maps app, can be ticked off, and
 * "Near me" sorts by distance using the browser's location (only when the user asks).
 */
import { esc, debounce } from '../../core/util.js';
import { icons, emptyState, toastError, toastInfo } from '../../ui/kit.js';
import { qbankStore } from './store.js';
import {
  countBy,
  filterPlaces,
  formatKm,
  isExpired,
  mapsLink,
  placesFromRows,
  typeMeta,
  type Place,
} from './studymap.js';

const INPUT = 'w-full p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]';
const PAGE = 40;
const NEAR_RADIUS_KM = 50;

export async function renderMap(host: HTMLElement): Promise<void> {
  host.innerHTML = '<p class="text-sm text-[var(--color-muted)]" role="status">Loading places...</p>';
  let places: Place[];
  let ticks: Set<string>;
  try {
    const [mod, t] = await Promise.all([import('../../data/studymap-places.js'), qbankStore.loadTicks()]);
    places = placesFromRows(mod.STUDYMAP_ROWS);
    ticks = t;
  } catch {
    host.innerHTML = emptyState('map-pin', 'Could not load the map data', 'Reload the page and try again.');
    icons();
    return;
  }

  const types = countBy(places, p => p.type);
  const cities = countBy(places, p => p.city).map(([c]) => c).sort((a, b) => a.localeCompare(b));
  const exams = countBy(places.filter(p => p.exam), p => p.exam as string).map(([e]) => e);
  let origin: { lat: number; lng: number } | undefined;
  let shown = PAGE;

  host.innerHTML = `
    <div class="space-y-4">
      <p class="text-sm text-[var(--color-muted)]">${places.length} places: exam centres, libraries and other useful spots. Tick the ones you have visited or want to remember. Listings may be out of date, so check dates and opening hours before travelling.</p>
      <div class="flex flex-wrap gap-2" data-legend aria-label="Place types"></div>
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <input type="search" data-q class="${INPUT}" placeholder="Search name, city or address" aria-label="Search places">
        <select data-type class="${INPUT}" aria-label="Type"><option value="">All types</option>${types.map(([t, n]) => `<option value="${esc(t)}">${esc(typeMeta(t).label)} (${n})</option>`).join('')}</select>
        <select data-city class="${INPUT}" aria-label="City"><option value="">All cities</option>${cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
        ${exams.length > 0 ? `<select data-exam class="${INPUT}" aria-label="Exam"><option value="">All exams</option>${exams.map(e => `<option value="${esc(e)}">${esc(e)}</option>`).join('')}</select>` : ''}
      </div>
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <button class="btn-secondary btn-sm" data-near><i data-lucide="map-pin" class="w-4 h-4"></i> Near me (${NEAR_RADIUS_KM} km)</button>
        <button class="btn-ghost btn-sm" data-clear-near hidden>Clear location</button>
        <label class="flex items-center gap-2 text-[var(--color-text)]"><input type="checkbox" data-ticked> Only ticked (<span data-tickcount>0</span>)</label>
      </div>
      <p class="text-xs text-[var(--color-muted)]" data-count role="status"></p>
      <div data-list class="grid gap-3 sm:grid-cols-2"></div>
      <div data-more class="text-center"></div>
    </div>`;

  const $ = <T extends HTMLElement>(sel: string): T => host.querySelector<T>(sel)!;
  const q = $<HTMLInputElement>('[data-q]');
  const typeSel = $<HTMLSelectElement>('[data-type]');
  const citySel = $<HTMLSelectElement>('[data-city]');
  const examSel = host.querySelector<HTMLSelectElement>('[data-exam]');
  const tickedBox = $<HTMLInputElement>('[data-ticked]');
  const list = $('[data-list]');
  const more = $('[data-more]');
  const count = $('[data-count]');
  const clearNear = $<HTMLButtonElement>('[data-clear-near]');

  $('[data-legend]').innerHTML = types
    .map(([t, n]) => {
      const m = typeMeta(t);
      return `<span class="badge badge-sm" style="border-color:${m.color}"><span aria-hidden="true">${m.icon}</span> ${esc(m.label)} ${n}</span>`;
    })
    .join('');

  const draw = (): void => {
    $('[data-tickcount]').textContent = String(ticks.size);
    const results = filterPlaces(places, {
      query: q.value,
      type: typeSel.value,
      city: citySel.value,
      exam: examSel?.value,
      onlyTicked: tickedBox.checked,
      ticked: ticks,
      origin,
      radiusKm: origin ? NEAR_RADIUS_KM : undefined,
    });
    count.textContent = `${results.length} place${results.length === 1 ? '' : 's'}${origin ? ` within ${NEAR_RADIUS_KM} km of you` : ''}`;
    if (!results.length) {
      list.innerHTML = `<div class="sm:col-span-2">${emptyState('map-pin', 'No places found', origin ? 'Nothing within 50 km. Clear your location to browse everywhere.' : 'Try a different search or clear the filters.')}</div>`;
      more.innerHTML = '';
      icons();
      return;
    }
    const slice = results.slice(0, shown);
    list.innerHTML = slice
      .map(({ place: p, km }) => {
        const m = typeMeta(p.type);
        const expired = isExpired(p.validTill);
        const on = ticks.has(p.id);
        return `
        <div class="card p-4 space-y-2">
          <div class="flex items-start gap-3">
            <div class="text-xl shrink-0" aria-hidden="true">${m.icon}</div>
            <div class="min-w-0 flex-1">
              <h3 class="font-medium text-[var(--color-text)] break-words">${esc(p.name)}</h3>
              <p class="text-xs text-[var(--color-muted)] break-words">${esc(p.city)}${p.address ? ` - ${esc(p.address)}` : ''}</p>
            </div>
            ${km !== undefined ? `<span class="text-xs text-[var(--color-muted)] shrink-0">${esc(formatKm(km))}</span>` : ''}
          </div>
          <div class="flex flex-wrap gap-1">
            <span class="badge badge-sm">${esc(m.label)}</span>
            ${p.exam ? `<span class="badge badge-sm">${esc(p.exam)}</span>` : ''}
            ${expired ? `<span class="badge badge-sm badge-warning" title="Listing was valid until ${esc(p.validTill)}">dates may be out of date</span>` : p.validTill ? `<span class="badge badge-sm">valid to ${esc(p.validTill)}</span>` : ''}
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label class="flex items-center gap-2 text-sm text-[var(--color-text)]"><input type="checkbox" data-tick="${esc(p.id)}" ${on ? 'checked' : ''}> ${on ? 'Ticked' : 'Tick off'}</label>
            <a class="btn-secondary btn-sm" href="${esc(mapsLink(p))}" target="_blank" rel="noopener noreferrer">Open in maps</a>
          </div>
        </div>`;
      })
      .join('');
    more.innerHTML =
      results.length > shown
        ? `<button class="btn-secondary" data-showmore>Show more (${results.length - shown} left)</button>`
        : '';
    more.querySelector('[data-showmore]')?.addEventListener('click', () => {
      shown += PAGE;
      draw();
    });
    list.querySelectorAll<HTMLInputElement>('[data-tick]').forEach(cb =>
      cb.addEventListener('change', () => {
        const id = cb.dataset.tick!;
        if (cb.checked) ticks.add(id);
        else ticks.delete(id);
        void qbankStore.saveTicks(ticks);
        // Only re-render when the ticked-only view would change.
        if (tickedBox.checked) draw();
        else {
          $('[data-tickcount]').textContent = String(ticks.size);
          const label = cb.parentElement;
          if (label) label.lastChild!.textContent = cb.checked ? ' Ticked' : ' Tick off';
        }
      }),
    );
    icons();
  };

  const redraw = (): void => {
    shown = PAGE;
    draw();
  };
  q.addEventListener('input', debounce(redraw, 150));
  [typeSel, citySel, examSel, tickedBox].forEach(el => el?.addEventListener('change', redraw));

  $('[data-near]').addEventListener('click', () => {
    if (!navigator.geolocation) {
      toastError('Location is not available in this browser');
      return;
    }
    toastInfo('Asking for your location...');
    navigator.geolocation.getCurrentPosition(
      pos => {
        origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        clearNear.hidden = false;
        redraw();
      },
      () => toastError('Could not get your location. Check browser permissions.'),
      { timeout: 10000, maximumAge: 300000 },
    );
  });
  clearNear.addEventListener('click', () => {
    origin = undefined;
    clearNear.hidden = true;
    redraw();
  });

  draw();
}
