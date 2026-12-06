/**
 * Sim Lab — Interactive Science & Math Simulations with Guided Inquiry.
 * Main feature entry point. Lazy-loaded via router.
 */

import { router } from '../../core/router.js';
import { db } from '../../core/db.js';
import { progress } from '../../core/progress.js';
import { esc, uid } from '../../core/util.js';
import { icons, pageHeader, toastSuccess } from '../../ui/kit.js';
import { createProjectileRenderer, drawProjectile, runProjectileLoop, stopProjectileLoop, resetProjectile, stepProjectile, type ProjectileRenderer } from './renderers.js';
import { createOscillatorRenderer, drawOscillator, runOscillatorLoop, stopOscillatorLoop, resetOscillator, type OscillatorRenderer } from './renderers.js';
import { createCircuitRenderer, drawCircuit, updateCircuit, type CircuitRenderer } from './renderers.js';
import { createGasRenderer, drawGas, runGasLoop, stopGasLoop, updateGas, type GasRenderer } from './renderers.js';
import { createLinearRenderer, drawLinear, updateLinear, type LinearRenderer } from './renderers.js';
import { createEvolutionRenderer, drawEvolution, runEvolutionLoop, stopEvolutionLoop, resetEvolution, type EvolutionRenderer } from './renderers.js';
import { createTrialTable, type TrialRow, type TrialTableAPI } from './table.js';
import { createChartRenderer, updateChartData, chartToCSV, computeBestFit, type ChartRenderer, type ChartSeries } from './chart.js';
import { createInquirySheet } from './inquiry.js';
import type { LabSim } from '../../data/lab-types.js';
import { projectileMotion, pendulumSpring, circuits, gasParticles, linearFunctions, naturalSelection } from '../../data/lab-physics.js';
import type { ProjectileParams, OscillatorParams, CircuitParams, GasParams, LineParams, EvolutionParams } from './renderers.js';

// ── simulation registry ────────────────────────────────────────────────────

const SIMS: LabSim[] = [
  projectileMotion,
  pendulumSpring,
  circuits,
  gasParticles,
  linearFunctions,
  naturalSelection,
];

const SIMS_BY_ID = new Map(SIMS.map(s => [s.id, s]));

// ── types ──────────────────────────────────────────────────────────────────

interface SimInstance {
  sim: LabSim;
  renderer: ProjectileRenderer | OscillatorRenderer | CircuitRenderer | GasRenderer | LinearRenderer | EvolutionRenderer | null;
  canvas: HTMLCanvasElement;
  params: ProjectileParams | OscillatorParams | CircuitParams | GasParams | LineParams | EvolutionParams;
  trialColumns: { id: string; label: string; unit?: string }[];
  trialData: TrialRow[];
  chartRenderer: ChartRenderer | null;
  chartCanvas: HTMLCanvasElement;
  currentXAxis: string;
  currentYAxis: string;
  showBestFit: boolean;
}

// ── main feature ───────────────────────────────────────────────────────────

export function labFeature(): HTMLElement {
  const root = document.createElement('div');
  root.id = 'lab-feature';
  root.className = 'space-y-6 animate-fade-in h-full';

  // Check URL for specific sim
  const params = router.getCurrentParams();
  const initialSimId = params.sim ?? SIMS[0].id;

  root.innerHTML = `
    ${pageHeader('Sim Lab', 'Interactive science & math simulations with guided inquiry, data recording, and lab notebook.', `
      <button type="button" id="lab-home-btn" class="btn-ghost btn-sm hidden"><i data-lucide="home" class="w-4 h-4 mr-1"></i>All Simulations</button>
    `)}

    <!-- Lab Home (grid of sim cards) -->
    <section id="lab-home" class="hidden" aria-label="Simulation library">
      <div id="sim-grid" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"></div>
    </section>

    <!-- Individual Simulation View -->
    <section id="sim-view" class="hidden space-y-6" aria-label="Simulation workspace">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="sim-title" class="text-xl font-semibold text-[var(--color-text)]"></h2>
          <p id="sim-blurb" class="text-sm text-[var(--color-muted)] mt-1"></p>
        </div>
        <div class="flex items-center gap-2">
          <select id="sim-select" class="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]"></select>
        </div>
      </div>

      <div class="grid gap-6 lg:grid-cols-[1fr_380px]">
        <!-- Left: Simulation + Controls -->
        <div class="space-y-4 min-w-0">
          <div class="card p-4 space-y-4" id="sim-canvas-wrap">
            <canvas id="sim-canvas" class="w-full h-[400px] bg-[var(--color-bg)] rounded-lg" aria-label="Simulation visualization"></canvas>
            <div id="sim-readouts" class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 mt-3 text-sm"></div>
          </div>

          <div class="card p-4 space-y-4" id="sim-controls">
            <h3 class="font-semibold text-[var(--color-text)]">Controls</h3>
            <div id="control-grid" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"></div>
            <div class="flex flex-wrap gap-2 pt-2 border-t border-[var(--color-border)]">
              <button type="button" id="btn-run" class="btn-primary"><i data-lucide="play" class="w-4 h-4 mr-1"></i>Run</button>
              <button type="button" id="btn-pause" class="btn-secondary"><i data-lucide="pause" class="w-4 h-4 mr-1"></i>Pause</button>
              <button type="button" id="btn-step" class="btn-secondary"><i data-lucide="skip-forward" class="w-4 h-4 mr-1"></i>Step</button>
              <button type="button" id="btn-reset" class="btn-ghost"><i data-lucide="rotate-ccw" class="w-4 h-4 mr-1"></i>Reset</button>
              <button type="button" id="btn-record" class="btn-primary"><i data-lucide="database" class="w-4 h-4 mr-1"></i>Record Trial</button>
            </div>
          </div>
        </div>

        <!-- Right: Tabs for Data, Graph, Inquiry -->
        <div class="space-y-4 min-w-0" id="side-panel">
          <div id="side-tabs" class="flex gap-1 border-b border-[var(--color-border)]" role="tablist"></div>
          <div id="tab-data" class="hidden" role="tabpanel"></div>
          <div id="tab-graph" class="hidden" role="tabpanel">
            <div class="card p-4 space-y-3">
              <div class="grid gap-2 sm:grid-cols-3">
                <select id="graph-x" class="px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]"></select>
                <select id="graph-y" class="px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]"></select>
                <label class="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" id="graph-fit" class="w-4 h-4 accent-[var(--color-accent)]">
                  <span class="text-sm text-[var(--color-text)]">Best-fit line</span>
                </label>
              </div>
              <canvas id="graph-canvas" class="w-full h-[300px] bg-[var(--color-bg)] rounded-lg" aria-label="Data chart"></canvas>
              <div class="flex gap-2">
                <button type="button" id="btn-copy-csv" class="btn-secondary btn-sm"><i data-lucide="copy" class="w-3 h-3 mr-1"></i>Copy CSV</button>
                <button type="button" id="btn-download-csv" class="btn-ghost btn-sm"><i data-lucide="download" class="w-3 h-3 mr-1"></i>Download CSV</button>
              </div>
            </div>
          </div>
          <div id="tab-inquiry" class="hidden" role="tabpanel"></div>
        </div>
      </div>
    </section>
  `;

  // ── elements ────────────────────────────────────────────────────────────
  const labHome = root.querySelector('#lab-home')!;
  const simView = root.querySelector('#sim-view')!;
  const simGrid = root.querySelector('#sim-grid')!;
  const homeBtn = root.querySelector('#lab-home-btn')!;
  const simSelect = root.querySelector<HTMLSelectElement>('#sim-select')!;
  const simTitle = root.querySelector('#sim-title')!;
  const simBlurb = root.querySelector('#sim-blurb')!;
  const canvas = root.querySelector<HTMLCanvasElement>('#sim-canvas')!;
  const readouts = root.querySelector('#sim-readouts')!;
  const controlGrid = root.querySelector('#control-grid')!;
  const btnRun = root.querySelector<HTMLButtonElement>('#btn-run')!;
  const btnPause = root.querySelector<HTMLButtonElement>('#btn-pause')!;
  const btnStep = root.querySelector<HTMLButtonElement>('#btn-step')!;
  const btnReset = root.querySelector<HTMLButtonElement>('#btn-reset')!;
  const btnRecord = root.querySelector<HTMLButtonElement>('#btn-record')!;
  const sideTabs = root.querySelector('#side-tabs')!;
  const tabData = root.querySelector('#tab-data')!;
  const tabGraph = root.querySelector('#tab-graph')!;
  const tabInquiry = root.querySelector('#tab-inquiry')!;
  const graphX = root.querySelector<HTMLSelectElement>('#graph-x')!;
  const graphY = root.querySelector<HTMLSelectElement>('#graph-y')!;
  const graphFit = root.querySelector<HTMLInputElement>('#graph-fit')!;
  const btnCopyCsv = root.querySelector<HTMLButtonElement>('#btn-copy-csv')!;
  const btnDownloadCsv = root.querySelector<HTMLButtonElement>('#btn-download-csv')!;

  // ── state ───────────────────────────────────────────────────────────────
  let currentSim: SimInstance | null = null;
  let mounted = true;
  let inquirySheet: HTMLElement | null = null;
  let tableAPI: TrialTableAPI | null = null;

  // ── simulation factory ──────────────────────────────────────────────────

  function createSimInstance(sim: LabSim): SimInstance {
    const trialColumns = sim.columns.map(id => ({ id, label: formatLabel(id), unit: getUnit(id) }));
    const chartCanvas = document.createElement('canvas');
    chartCanvas.className = 'w-full h-[300px] bg-[var(--color-bg)] rounded-lg';
    const chartRenderer = createChartRenderer(chartCanvas, {
      xLabel: trialColumns[0]?.label ?? 'X',
      yLabel: trialColumns[1]?.label ?? 'Y',
      showGrid: true,
      showLegend: true,
      bestFit: false,
    });

    let renderer: SimInstance['renderer'] = null;
    const typedParams = getDefaultParams(sim);
    switch (sim.id) {
      case 'projectile':
        renderer = createProjectileRenderer(canvas, typedParams as ProjectileParams);
        break;
      case 'pendulum-spring':
        renderer = createOscillatorRenderer(canvas, typedParams as OscillatorParams);
        break;
      case 'circuits':
        renderer = createCircuitRenderer(canvas, typedParams as CircuitParams);
        break;
      case 'gas':
        renderer = createGasRenderer(canvas, typedParams as GasParams);
        break;
      case 'linear':
        renderer = createLinearRenderer(canvas, typedParams as LineParams);
        break;
      case 'evolution':
        renderer = createEvolutionRenderer(canvas, typedParams as EvolutionParams);
        break;
    }

    return {
      sim,
      renderer,
      canvas,
      params: typedParams,
      trialColumns,
      trialData: [],
      chartRenderer,
      chartCanvas,
      currentXAxis: trialColumns[0]?.id ?? '',
      currentYAxis: trialColumns[1]?.id ?? '',
      showBestFit: false,
    };
  }

  function getDefaultParams(sim: LabSim): ProjectileParams | OscillatorParams | CircuitParams | GasParams | LineParams | EvolutionParams {
    switch (sim.id) {
      case 'projectile':
        return { angleDeg: 45, speed: 20, gravity: 9.8, drag: false, dragCoeff: 0.47, mass: 1, crossSection: 0.001, airDensity: 1.225 };
      case 'pendulum-spring':
        return { mode: 'pendulum', length: 1.0, mass: 1.0, amplitude: 0.3, springK: 10, gravity: 9.8 };
      case 'circuits':
        return { voltage: 9, r1: 100, r2: 200, config: 'single' };
      case 'gas':
        return { particleCount: 100, temperature: 300, volume: 1.0 };
      case 'linear':
        return { slope: 1, intercept: 0 };
      case 'evolution':
        return { popSize: 200, initialTraitMean: 0.3, initialTraitSD: 0.15, heritability: 0.8, mutationRate: 0.05, mutationSD: 0.05, predatorPressure: 0.5, targetTrait: 0.8, carryingCapacity: 200 };
      default:
        return {} as any;
    }
  }

  function formatLabel(id: string): string {
    return id.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
  }

  function getUnit(id: string): string | undefined {
    const units: Record<string, string> = {
      range: 'm', height: 'm', time: 's', flightTime: 's',
      period: 's', energy: 'J', kinetic: 'J', potential: 'J', total: 'J',
      current: 'A', v1: 'V', v2: 'V', p1: 'W', p2: 'W', rTotal: 'Ω',
      pressure: 'kPa', avgSpeed: 'm/s',
      predictedY: '', residual: '',
      meanTrait: '', sdTrait: '', popSize: '',
    };
    return units[id];
  }

  // ── rendering ───────────────────────────────────────────────────────────

  function renderLabHome() {
    simGrid.innerHTML = SIMS.map(sim => `
      <button type="button" data-sim="${esc(sim.id)}" class="card p-5 h-full flex flex-col hover:border-[var(--color-accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
        <div class="flex items-center gap-3 mb-3">
          <div class="w-12 h-12 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0"><i data-lucide="${sim.icon}" class="w-6 h-6 text-[var(--color-accent)]"></i></div>
          <div class="min-w-0"><h3 class="font-semibold text-[var(--color-text)] truncate">${esc(sim.title)}</h3><p class="text-xs text-[var(--color-muted)]">${esc(sim.subject)} · ${esc(sim.difficulty)}</p></div>
        </div>
        <p class="text-sm text-[var(--color-muted)] flex-1">${esc(sim.blurb)}</p>
        <div class="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-[var(--color-border)]">
          <span class="badge badge-sm">${esc(`${sim.minutes} min`)}</span>
          <span class="badge badge-sm ${sim.difficulty === 'Intro' ? 'badge-success' : sim.difficulty === 'Core' ? 'badge-warning' : 'badge-danger'}">${esc(sim.difficulty)}</span>
        </div>
      </button>
    `).join('');
    icons();
    simGrid.querySelectorAll<HTMLButtonElement>('[data-sim]').forEach(btn => {
      btn.addEventListener('click', () => showSim(btn.dataset.sim!));
    });
  }

  function renderSimSelect() {
    simSelect.innerHTML = SIMS.map(s => `<option value="${esc(s.id)}" ${s.id === currentSim?.sim.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('');
  }

  function showSim(simId: string) {
    const sim = SIMS_BY_ID.get(simId);
    if (!sim) return;

    // Clean up previous sim
    if (currentSim) {
      stopCurrentSim();
    }

    currentSim = createSimInstance(sim);
    currentSim.canvas = canvas; // use shared canvas

    // Update UI
    labHome.classList.add('hidden');
    simView.classList.remove('hidden');
    homeBtn.classList.remove('hidden');
    simTitle.textContent = sim.title;
    simBlurb.textContent = sim.blurb;
    renderSimSelect();

    // Build controls
    buildControls(sim);

    // Initialize renderer
    initRenderer(sim);

    // Set up side tabs
    setupSideTabs();

    // Initialize table
    initTable();

    // Load trial data from storage
    loadTrials(sim.id);

    // Update graph axis selectors
    updateGraphAxes();

    // Record time
    progress.minutes(0.1); // small initial award
  }

  function showLabHome() {
    stopCurrentSim();
    currentSim = null;
    simView.classList.add('hidden');
    labHome.classList.remove('hidden');
    homeBtn.classList.add('hidden');
    renderLabHome();
  }

  function buildControls(sim: LabSim) {
    controlGrid.innerHTML = '';

    const paramDefs = getParamDefs(sim);
    const params = currentSim!.params;

    for (const def of paramDefs) {
      const wrapper = document.createElement('div');
      wrapper.className = 'space-y-1';

      if (def.type === 'select') {
        const opts = def.options ?? [];
        const currentVal = (params as unknown as Record<string, unknown>)[def.id] as string | number;
        wrapper.innerHTML = `
          <label class="text-xs font-medium text-[var(--color-muted)]">${esc(def.label)}</label>
          <select data-param="${esc(def.id)}" class="w-full px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]">
            ${opts.map(o => `<option value="${esc(o.value)}" ${o.value === currentVal ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select>
        `;
        wrapper.querySelector('select')!.addEventListener('change', e => {
          const target = e.target as HTMLSelectElement;
          applyParam(def.id, target.value);
        });
      } else if (def.type === 'boolean') {
        const currentVal = (params as unknown as Record<string, unknown>)[def.id] as boolean;
        wrapper.innerHTML = `
          <label class="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" data-param="${esc(def.id)}" class="w-4 h-4 accent-[var(--color-accent)]" ${currentVal ? 'checked' : ''}>
            <span class="text-sm text-[var(--color-text)]">${esc(def.label)}</span>
          </label>
        `;
        wrapper.querySelector('input')!.addEventListener('change', e => {
          const target = e.target as HTMLInputElement;
          applyParam(def.id, target.checked);
        });
      } else {
        // number/slider
        const currentVal = (params as unknown as Record<string, unknown>)[def.id] as number;
        wrapper.innerHTML = `
          <label class="flex items-center justify-between text-xs">
            <span class="font-medium text-[var(--color-muted)]">${esc(def.label)}</span>
            <span data-value class="font-mono text-[var(--color-text)]">${formatValue(currentVal, def)}</span>
          </label>
          <div class="flex items-center gap-2">
            <input type="range" data-param="${esc(def.id)}" min="${def.min}" max="${def.max}" step="${def.step}" value="${currentVal}" class="flex-1 accent-[var(--color-accent)]" aria-valuetext="${formatValue(currentVal, def)}">
            <input type="number" data-param-num="${esc(def.id)}" min="${def.min}" max="${def.max}" step="${def.step}" value="${currentVal}" class="w-20 px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]">
          </div>
        `;
        const range = wrapper.querySelector<HTMLInputElement>('input[type="range"]')!;
        const num = wrapper.querySelector<HTMLInputElement>('input[type="number"]')!;
        const valueEl = wrapper.querySelector('[data-value]')!;
        const update = () => {
          const val = parseFloat(range.value);
          (params as unknown as Record<string, unknown>)[def.id] = val;
          num.value = String(val);
          valueEl.textContent = formatValue(val, def);
          range.setAttribute('aria-valuetext', formatValue(val, def));
          applyParamLive(def.id);
        };
        range.addEventListener('input', update);
        num.addEventListener('change', () => {
          const val = clamp(parseFloat(num.value), def.min ?? -Infinity, def.max ?? Infinity);
          range.value = String(val);
          update();
        });
      }

      controlGrid.appendChild(wrapper);
    }
  }

  function getParamDefs(sim: LabSim): Array<{ id: string; label: string; type: 'number' | 'select' | 'boolean'; min?: number; max?: number; step?: number; options?: Array<{ value: string | number; label: string }> }> {
    switch (sim.id) {
      case 'projectile':
        return [
          { id: 'angleDeg', label: 'Launch Angle', type: 'number', min: 0, max: 90, step: 1 },
          { id: 'speed', label: 'Launch Speed (m/s)', type: 'number', min: 1, max: 50, step: 0.5 },
          { id: 'gravity', label: 'Gravity', type: 'select', options: [
            { value: 9.80665, label: 'Earth (9.81 m/s²)' },
            { value: 1.62, label: 'Moon (1.62 m/s²)' },
            { value: 3.71, label: 'Mars (3.71 m/s²)' },
            { value: 24.79, label: 'Jupiter (24.79 m/s²)' },
          ]},
          { id: 'drag', label: 'Air Drag', type: 'boolean' },
          { id: 'dragCoeff', label: 'Drag Coefficient', type: 'number', min: 0.1, max: 2.0, step: 0.01 },
        ];
      case 'pendulum-spring':
        return [
          { id: 'mode', label: 'Mode', type: 'select', options: [
            { value: 'pendulum', label: 'Pendulum' },
            { value: 'spring', label: 'Mass-Spring' },
          ]},
          { id: 'length', label: 'Length / Rest Length (m)', type: 'number', min: 0.1, max: 5, step: 0.05 },
          { id: 'mass', label: 'Mass (kg)', type: 'number', min: 0.1, max: 10, step: 0.1 },
          { id: 'amplitude', label: 'Amplitude (rad / m)', type: 'number', min: 0.05, max: 1.5, step: 0.01 },
          { id: 'springK', label: 'Spring Constant (N/m)', type: 'number', min: 1, max: 100, step: 1 },
          { id: 'gravity', label: 'Gravity (m/s²)', type: 'number', min: 1, max: 30, step: 0.1 },
        ];
      case 'circuits':
        return [
          { id: 'voltage', label: 'Battery Voltage (V)', type: 'number', min: 1, max: 24, step: 0.5 },
          { id: 'config', label: 'Configuration', type: 'select', options: [
            { value: 'single', label: 'Single Resistor' },
            { value: 'series', label: 'Series' },
            { value: 'parallel', label: 'Parallel' },
          ]},
          { id: 'r1', label: 'R₁ (Ω)', type: 'number', min: 1, max: 1000, step: 1 },
          { id: 'r2', label: 'R₂ (Ω)', type: 'number', min: 1, max: 1000, step: 1 },
        ];
      case 'gas':
        return [
          { id: 'particleCount', label: 'Particle Count', type: 'number', min: 10, max: 500, step: 10 },
          { id: 'temperature', label: 'Temperature (K)', type: 'number', min: 50, max: 1000, step: 10 },
          { id: 'volume', label: 'Volume (relative)', type: 'number', min: 0.3, max: 2.0, step: 0.05 },
        ];
      case 'linear':
        return [
          { id: 'slope', label: 'Slope (m)', type: 'number', min: -5, max: 5, step: 0.1 },
          { id: 'intercept', label: 'Y-Intercept (b)', type: 'number', min: -10, max: 10, step: 0.1 },
        ];
      case 'evolution':
        return [
          { id: 'popSize', label: 'Population Size', type: 'number', min: 50, max: 500, step: 10 },
          { id: 'initialTraitMean', label: 'Initial Mean Trait', type: 'number', min: 0, max: 1, step: 0.01 },
          { id: 'initialTraitSD', label: 'Initial Trait SD', type: 'number', min: 0.01, max: 0.5, step: 0.01 },
          { id: 'heritability', label: 'Heritability (h²)', type: 'number', min: 0, max: 1, step: 0.05 },
          { id: 'mutationRate', label: 'Mutation Rate', type: 'number', min: 0, max: 0.5, step: 0.01 },
          { id: 'mutationSD', label: 'Mutation SD', type: 'number', min: 0.01, max: 0.2, step: 0.01 },
          { id: 'predatorPressure', label: 'Predator Pressure', type: 'number', min: 0, max: 1, step: 0.05 },
          { id: 'targetTrait', label: 'Predator Target Trait', type: 'number', min: 0, max: 1, step: 0.01 },
          { id: 'carryingCapacity', label: 'Carrying Capacity', type: 'number', min: 50, max: 1000, step: 10 },
        ];
      default:
        return [];
    }
  }

  function formatValue(val: unknown, def: { min?: number; max?: number; step?: number }): string {
    if (typeof val === 'boolean') return val ? 'On' : 'Off';
    if (typeof val === 'number') {
      if (def.step && def.step < 1) return val.toFixed(2);
      return val.toFixed(val % 1 === 0 ? 0 : 2);
    }
    return String(val);
  }

  function clamp(n: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, n));
  }

  function applyParam(id: string, value: unknown) {
    if (!currentSim) return;
    (currentSim.params as unknown as Record<string, unknown>)[id] = value;
    applyParamLive(id);
  }

  function applyParamLive(id: string) {
    if (!currentSim || !currentSim.renderer) return;
    const { sim, renderer, params } = currentSim;

    switch (sim.id) {
      case 'projectile':
        if (id === 'angleDeg' || id === 'speed' || id === 'gravity' || id === 'drag' || id === 'dragCoeff') {
          resetProjectile(renderer as ProjectileRenderer, params as ProjectileParams);
        }
        break;
      case 'pendulum-spring':
        if (id === 'mode' || id === 'length' || id === 'mass' || id === 'amplitude' || id === 'springK' || id === 'gravity') {
          resetOscillator(renderer as OscillatorRenderer, params as OscillatorParams);
        }
        break;
      case 'circuits':
        updateCircuit(renderer as CircuitRenderer, params as CircuitParams);
        break;
      case 'gas':
        updateGas(renderer as GasRenderer, params as GasParams);
        break;
      case 'linear':
        updateLinear(renderer as LinearRenderer, params as LineParams);
        break;
      case 'evolution':
        resetEvolution(renderer as EvolutionRenderer, params as EvolutionParams);
        break;
    }
    updateReadouts();
  }

  function initRenderer(sim: LabSim) {
    if (!currentSim || !currentSim.renderer) return;
    const { renderer } = currentSim;

    switch (sim.id) {
      case 'projectile':
        drawProjectile(renderer as ProjectileRenderer);
        break;
      case 'pendulum-spring':
        drawOscillator(renderer as OscillatorRenderer);
        break;
      case 'circuits':
        drawCircuit(renderer as CircuitRenderer);
        break;
      case 'gas':
        drawGas(renderer as GasRenderer);
        break;
      case 'linear':
        drawLinear(renderer as LinearRenderer);
        break;
      case 'evolution':
        drawEvolution(renderer as EvolutionRenderer);
        break;
    }
    updateReadouts();
  }

  function updateReadouts() {
    if (!currentSim) return;
    const { sim, renderer, params } = currentSim;
    let html = '';

    switch (sim.id) {
      case 'projectile': {
        const r = renderer as ProjectileRenderer;
        const p = params as ProjectileParams;
        const analytic = { range: 0, height: 0, time: 0 };
        if (!p.drag) {
          const th = p.angleDeg * Math.PI / 180;
          const v0 = p.speed;
          const g = p.gravity;
          analytic.range = v0 * v0 * Math.sin(2 * th) / g;
          analytic.height = (v0 * v0 * Math.sin(th) * Math.sin(th)) / (2 * g);
          analytic.time = 2 * v0 * Math.sin(th) / g;
        }
        html = `
          <div><span class="text-[var(--color-muted)]">Range</span><br><span class="font-mono font-semibold">${r.state.landed ? r.state.range.toFixed(2) : (r.state.pos.x).toFixed(2)} m</span> ${!p.drag ? `<span class="text-xs text-[var(--color-muted)]">(theory: ${analytic.range.toFixed(2)})</span>` : ''}</div>
          <div><span class="text-[var(--color-muted)]">Max Height</span><br><span class="font-mono font-semibold">${r.state.apexY.toFixed(2)} m</span> ${!p.drag ? `<span class="text-xs text-[var(--color-muted)]">(theory: ${analytic.height.toFixed(2)})</span>` : ''}</div>
          <div><span class="text-[var(--color-muted)]">Time</span><br><span class="font-mono font-semibold">${r.state.landed ? r.state.flightTime.toFixed(2) : r.state.t.toFixed(2)} s</span> ${!p.drag ? `<span class="text-xs text-[var(--color-muted)]">(theory: ${analytic.time.toFixed(2)})</span>` : ''}</div>
          <div><span class="text-[var(--color-muted)]">Status</span><br><span class="font-mono font-semibold">${r.state.landed ? 'Landed' : 'In flight'}</span></div>
        `;
        break;
      }
      case 'pendulum-spring': {
        const r = renderer as OscillatorRenderer;
        const p = params as OscillatorParams;
        const theoryPeriod = (p.mode === 'pendulum')
          ? 2 * Math.PI * Math.sqrt(p.length / p.gravity!)
          : 2 * Math.PI * Math.sqrt(p.mass / (p.springK ?? 10));
        html = `
          <div><span class="text-[var(--color-muted)]">Period</span><br><span class="font-mono font-semibold">${r.state.period.toFixed(3) || '—'} s</span> <span class="text-xs text-[var(--color-muted)]">(theory: ${theoryPeriod.toFixed(3)})</span></div>
          <div><span class="text-[var(--color-muted)]">Kinetic</span><br><span class="font-mono font-semibold">${r.state.energy.kinetic.toFixed(3)} J</span></div>
          <div><span class="text-[var(--color-muted)]">Potential</span><br><span class="font-mono font-semibold">${r.state.energy.potential.toFixed(3)} J</span></div>
          <div><span class="text-[var(--color-muted)]">Total</span><br><span class="font-mono font-semibold">${r.state.energy.total.toFixed(3)} J</span></div>
        `;
        break;
      }
      case 'circuits': {
        const r = renderer as CircuitRenderer;
        const p = params as CircuitParams;
        html = `
          <div><span class="text-[var(--color-muted)]">Current</span><br><span class="font-mono font-semibold">${r.state.current.toFixed(4)} A</span></div>
          <div><span class="text-[var(--color-muted)]">R Total</span><br><span class="font-mono font-semibold">${r.state.rTotal.toFixed(1)} Ω</span></div>
          <div><span class="text-[var(--color-muted)]">Power Total</span><br><span class="font-mono font-semibold">${(r.state.p1 + r.state.p2).toFixed(3)} W</span></div>
          <div><span class="text-[var(--color-muted)]">Config</span><br><span class="font-mono font-semibold">${p.config}</span></div>
        `;
        break;
      }
      case 'gas': {
        const r = renderer as GasRenderer;
        const p = params as GasParams;
        html = `
          <div><span class="text-[var(--color-muted)]">Pressure</span><br><span class="font-mono font-semibold">${r.state.pressure.toFixed(1)} kPa</span></div>
          <div><span class="text-[var(--color-muted)]">Avg Speed</span><br><span class="font-mono font-semibold">${r.state.avgSpeed.toFixed(1)} m/s</span></div>
          <div><span class="text-[var(--color-muted)]">Particles</span><br><span class="font-mono font-semibold">${p.particleCount}</span></div>
          <div><span class="text-[var(--color-muted)]">Volume</span><br><span class="font-mono font-semibold">${(p.volume * 100).toFixed(0)}%</span></div>
        `;
        break;
      }
      case 'linear': {
        const r = renderer as LinearRenderer;
        const p = params as LineParams;
        html = `
          <div><span class="text-[var(--color-muted)]">Slope</span><br><span class="font-mono font-semibold">${p.slope.toFixed(2)}</span></div>
          <div><span class="text-[var(--color-muted)]">Intercept</span><br><span class="font-mono font-semibold">${p.intercept.toFixed(2)}</span></div>
          <div><span class="text-[var(--color-muted)]">Points</span><br><span class="font-mono font-semibold">${r.points.length}</span></div>
          <div><span class="text-[var(--color-muted)]">R²</span><br><span class="font-mono font-semibold">${r.fitLine ? rSquared(r.points, r.fitLine).toFixed(3) : '—'}</span></div>
        `;
        break;
      }
      case 'evolution': {
        const r = renderer as EvolutionRenderer;
        const stats = { mean: 0, sd: 0, count: r.population.length };
        if (r.population.length) {
          stats.mean = r.population.reduce((s, o) => s + o.trait, 0) / r.population.length;
          stats.sd = Math.sqrt(r.population.reduce((s, o) => s + (o.trait - stats.mean) ** 2, 0) / r.population.length);
        }
        html = `
          <div><span class="text-[var(--color-muted)]">Generation</span><br><span class="font-mono font-semibold">${r.generation}</span></div>
          <div><span class="text-[var(--color-muted)]">Mean Trait</span><br><span class="font-mono font-semibold">${stats.mean.toFixed(3)}</span></div>
          <div><span class="text-[var(--color-muted)]">Trait SD</span><br><span class="font-mono font-semibold">${stats.sd.toFixed(3)}</span></div>
          <div><span class="text-[var(--color-muted)]">Population</span><br><span class="font-mono font-semibold">${r.population.length}</span></div>
        `;
        break;
      }
    }
    readouts.innerHTML = html;
  }

  // ── simulation control ──────────────────────────────────────────────────

  function stopCurrentSim() {
    if (!currentSim || !currentSim.renderer) return;
    const { sim, renderer } = currentSim;
    switch (sim.id) {
      case 'projectile': stopProjectileLoop(renderer as ProjectileRenderer); break;
      case 'pendulum-spring': stopOscillatorLoop(renderer as OscillatorRenderer); break;
      case 'gas': stopGasLoop(renderer as GasRenderer); break;
      case 'evolution': stopEvolutionLoop(renderer as EvolutionRenderer); break;
    }
  }

  function startCurrentSim() {
    if (!currentSim || !currentSim.renderer) return;
    const { sim, renderer } = currentSim;
    switch (sim.id) {
      case 'projectile': runProjectileLoop(renderer as ProjectileRenderer); break;
      case 'pendulum-spring': runOscillatorLoop(renderer as OscillatorRenderer); break;
      case 'gas': runGasLoop(renderer as GasRenderer); break;
      case 'evolution': runEvolutionLoop(renderer as EvolutionRenderer); break;
      case 'circuits': case 'linear': break; // static
    }
    updateButtonStates(true);
  }

  function pauseCurrentSim() {
    if (!currentSim || !currentSim.renderer) return;
    const { sim, renderer } = currentSim;
    switch (sim.id) {
      case 'projectile': stopProjectileLoop(renderer as ProjectileRenderer); break;
      case 'pendulum-spring': stopOscillatorLoop(renderer as OscillatorRenderer); break;
      case 'gas': stopGasLoop(renderer as GasRenderer); break;
      case 'evolution': stopEvolutionLoop(renderer as EvolutionRenderer); break;
    }
    updateButtonStates(false);
  }

  function stepCurrentSim() {
    if (!currentSim || !currentSim.renderer) return;
    const { sim, renderer } = currentSim;
    switch (sim.id) {
      case 'projectile': stepProjectile(renderer as ProjectileRenderer); drawProjectile(renderer as ProjectileRenderer); break;
      case 'pendulum-spring': (renderer as OscillatorRenderer).state = (renderer as any).state; break; // step handled in loop
    }
    updateReadouts();
  }

  function resetCurrentSim() {
    if (!currentSim || !currentSim.renderer) return;
    const { sim, renderer, params } = currentSim;
    switch (sim.id) {
      case 'projectile': resetProjectile(renderer as ProjectileRenderer, params as ProjectileParams); break;
      case 'pendulum-spring': resetOscillator(renderer as OscillatorRenderer, params as OscillatorParams); break;
      case 'circuits': updateCircuit(renderer as CircuitRenderer, params as CircuitParams); break;
      case 'gas': updateGas(renderer as GasRenderer, params as GasParams); break;
      case 'linear': updateLinear(renderer as LinearRenderer, params as LineParams); break;
      case 'evolution': resetEvolution(renderer as EvolutionRenderer, params as EvolutionParams); break;
    }
    updateButtonStates(false);
    updateReadouts();
  }

  function updateButtonStates(running: boolean) {
    btnRun.disabled = running;
    btnPause.disabled = !running;
    btnStep.disabled = running;
  }

  // ── trial recording ─────────────────────────────────────────────────────

  function getTrialRow(): TrialRow {
    if (!currentSim) return { id: uid(), data: {} };
    const { sim, renderer, params } = currentSim;
    const data: Record<string, number | string | boolean> = { ...params } as Record<string, number | string | boolean>;

    switch (sim.id) {
      case 'projectile': {
        const r = renderer as ProjectileRenderer;
        data.range = r.state.landed ? r.state.range : r.state.pos.x;
        data.height = r.state.apexY;
        data.time = r.state.landed ? r.state.flightTime : r.state.t;
        break;
      }
      case 'pendulum-spring': {
        const r = renderer as OscillatorRenderer;
        data.period = r.state.period;
        data.energy = r.state.energy.total;
        data.kinetic = r.state.energy.kinetic;
        data.potential = r.state.energy.potential;
        break;
      }
      case 'circuits': {
        const r = renderer as CircuitRenderer;
        data.current = r.state.current;
        data.v1 = r.state.v1;
        data.v2 = r.state.v2;
        data.p1 = r.state.p1;
        data.p2 = r.state.p2;
        data.rTotal = r.state.rTotal;
        break;
      }
      case 'gas': {
        const r = renderer as GasRenderer;
        data.pressure = r.state.pressure;
        data.avgSpeed = r.state.avgSpeed;
        break;
      }
      case 'linear': {
        // record current x,y if a point was added
        break;
      }
      case 'evolution': {
        const r = renderer as EvolutionRenderer;
        const stats = r.population.length ? {
          mean: r.population.reduce((s, o) => s + o.trait, 0) / r.population.length,
          sd: Math.sqrt(r.population.reduce((s, o) => s + (o.trait - (r.population.reduce((a, b) => a + b.trait, 0) / r.population.length)) ** 2, 0) / r.population.length),
        } : { mean: 0, sd: 0 };
        data.meanTrait = stats.mean;
        data.sdTrait = stats.sd;
        data.popSize = r.population.length;
        break;
      }
    }

    return { id: uid('trial'), data };
  }

  async function loadTrials(simId: string) {
    if (!currentSim) return;
    const stored = await db.get<TrialRow[]>('misc', `lab:trials:${simId}`);
    if (stored) {
      currentSim.trialData = stored;
      if (tableAPI) {
        for (const r of currentSim.trialData) {
          tableAPI.addRow(r);
        }
      }
    }
    updateChart();
  }

  async function saveTrials(simId: string) {
    if (!currentSim) return;
    await db.put('misc', `lab:trials:${simId}`, currentSim.trialData);
  }

  function initTable() {
    if (!currentSim) return;
    tableAPI = createTrialTable(
      currentSim.trialColumns,
      {
        onRecord: () => {
          if (!currentSim || !tableAPI) return;
          const row = getTrialRow();
          currentSim.trialData.push(row);
          tableAPI.addRow(row);
          saveTrials(currentSim.sim.id);
          updateChart();
          toastSuccess('Trial recorded.');
          progress.award(5, 'lab');
        },
        onDelete: (id) => {
          if (!currentSim) return;
          currentSim.trialData = currentSim.trialData.filter(r => r.id !== id);
          saveTrials(currentSim.sim.id);
          updateChart();
        },
        onClear: () => {
          if (!currentSim) return;
          currentSim.trialData = [];
          saveTrials(currentSim.sim.id);
          updateChart();
        },
        onExportCSV: () => {
          if (!currentSim) return;
          const csv = trialToCSV(currentSim.trialColumns, currentSim.trialData);
          navigator.clipboard.writeText(csv);
          toastSuccess('Trial data CSV copied.');
        },
      }
    );
  }

  function trialToCSV(columns: { id: string; label: string }[], rows: TrialRow[]): string {
    let csv = columns.map(c => c.label).join(',') + '\n';
    for (const row of rows) {
      csv += columns.map(c => {
        const val = row.data[c.id];
        return typeof val === 'number' ? val.toFixed(4) : `"${String(val ?? '').replace(/"/g, '""')}"`;
      }).join(',') + '\n';
    }
    return csv;
  }

  // ── chart ───────────────────────────────────────────────────────────────

  function updateGraphAxes() {
    if (!currentSim) return;
    const cols = currentSim.trialColumns;
    const cs = currentSim;
    graphX.innerHTML = cols.map(c => `<option value="${esc(c.id)}" ${c.id === cs.currentXAxis ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
    graphY.innerHTML = cols.map(c => `<option value="${esc(c.id)}" ${c.id === cs.currentYAxis ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  }

  function updateChart() {
    if (!currentSim || !currentSim.chartRenderer) return;
    const { trialData, currentXAxis, currentYAxis, showBestFit, chartRenderer } = currentSim;

    if (trialData.length === 0) {
      updateChartData(chartRenderer, []);
      return;
    }

    const series: ChartSeries = {
      id: 'trials',
      label: 'Trials',
      color: 'var(--color-accent)',
      points: trialData.map((row, i) => ({
        x: Number(row.data[currentXAxis]) || 0,
        y: Number(row.data[currentYAxis]) || 0,
        label: `Trial ${i + 1}`,
      })),
      type: 'scatter',
    };

    let fitLine = null;
    if (showBestFit && trialData.length >= 2) {
      fitLine = computeBestFit(series.points);
    }

    updateChartData(chartRenderer, [series], fitLine);
  }

  // ── side tabs ───────────────────────────────────────────────────────────

  function setupSideTabs() {
    const tabs = [
      { id: 'data', label: 'Data', icon: 'table', panel: tabData },
      { id: 'graph', label: 'Graph', icon: 'bar-chart-2', panel: tabGraph },
      { id: 'inquiry', label: 'Inquiry', icon: 'book-open', panel: tabInquiry },
    ];

    sideTabs.innerHTML = tabs.map(t => `
      <button type="button" role="tab" data-tab="${t.id}" class="px-3 py-2 text-sm font-medium text-[var(--color-muted)] hover:text-[var(--color-text)] border-b-2 border-transparent hover:border-[var(--color-accent)] flex items-center gap-1">
        <i data-lucide="${t.icon}" class="w-4 h-4"></i>${t.label}
      </button>
    `).join('');

    icons();

    sideTabs.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab!));
    });

    switchTab('data');
  }

  function switchTab(tabId: string) {
    sideTabs.querySelectorAll<HTMLElement>('[data-tab]').forEach(btn => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle('text-[var(--color-accent)]', active);
      btn.classList.toggle('border-[var(--color-accent)]', active);
      btn.classList.toggle('text-[var(--color-muted)]', !active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    [tabData, tabGraph, tabInquiry].forEach(p => p.classList.add('hidden'));
    const activePanel = root.querySelector(`#tab-${tabId}`);
    activePanel?.classList.remove('hidden');

    if (tabId === 'data') {
      renderDataTab();
    } else if (tabId === 'graph') {
      // chart canvas already in place
      if (currentSim?.chartCanvas) {
        const existing = tabGraph.querySelector('canvas');
        if (!existing) {
          tabGraph.querySelector('.card')?.prepend(currentSim.chartCanvas);
        }
      }
      updateChart();
    } else if (tabId === 'inquiry') {
      renderInquiryTab();
    }
  }

  function renderDataTab() {
    if (!currentSim || !tableAPI) return;
    tabData.innerHTML = '';
    tabData.appendChild(tableAPI as unknown as HTMLElement);
  }

  function renderInquiryTab() {
    if (!currentSim) return;
    const sim = currentSim.sim;
    const trialData = currentSim.trialData;
    if (inquirySheet) {
      inquirySheet.remove();
    }
    inquirySheet = createInquirySheet(
      sim,
      () => trialData.map(r => r.data),
      () => { /* activity completed */ }
    );
    tabInquiry.innerHTML = '';
    tabInquiry.appendChild(inquirySheet);
  }

  // ── event listeners ─────────────────────────────────────────────────────

  homeBtn.addEventListener('click', showLabHome);
  simSelect.addEventListener('change', () => showSim(simSelect.value));

  btnRun.addEventListener('click', startCurrentSim);
  btnPause.addEventListener('click', pauseCurrentSim);
  btnStep.addEventListener('click', stepCurrentSim);
  btnReset.addEventListener('click', resetCurrentSim);
  btnRecord.addEventListener('click', () => { if (tableAPI) tableAPI.addRow(getTrialRow()); });

  graphX.addEventListener('change', () => {
    if (!currentSim) return;
    currentSim.currentXAxis = graphX.value;
    updateChart();
  });
  graphY.addEventListener('change', () => {
    if (!currentSim) return;
    currentSim.currentYAxis = graphY.value;
    updateChart();
  });
  graphFit.addEventListener('change', () => {
    if (!currentSim) return;
    currentSim.showBestFit = graphFit.checked;
    updateChart();
  });

  btnCopyCsv.addEventListener('click', () => {
    if (!currentSim || !currentSim.chartRenderer) return;
    const csv = chartToCSV(currentSim.chartRenderer);
    navigator.clipboard.writeText(csv);
    toastSuccess('Chart CSV copied.');
  });
  btnDownloadCsv.addEventListener('click', () => {
    if (!currentSim || !currentSim.chartRenderer) return;
    const csv = chartToCSV(currentSim.chartRenderer);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentSim.sim.id}-data.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Handle setup event from inquiry sheet
  window.addEventListener('lab:setup', ((e: Event) => {
    if (!currentSim) return;
    const setup = (e as CustomEvent).detail as Record<string, unknown>;
    for (const [key, value] of Object.entries(setup)) {
      (currentSim.params as unknown as Record<string, unknown>)[key] = value;
      applyParamLive(key);
    }
    // Update control inputs
    buildControls(currentSim.sim);
  }) as EventListener);

  // Initial render
  if (SIMS_BY_ID.has(initialSimId)) {
    showSim(initialSimId);
  } else {
    renderLabHome();
  }

  // Cleanup on unmount
  const observer = new MutationObserver(() => {
    if (!root.isConnected && mounted) {
      mounted = false;
      stopCurrentSim();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return root;
}

// Helper for linear functions R²
function rSquared(points: { x: number; y: number }[], line: { slope: number; intercept: number }): number {
  if (points.length < 2) return 0;
  const meanY = points.reduce((s, p) => s + p.y, 0) / points.length;
  let ssTot = 0, ssRes = 0;
  for (const p of points) {
    const pred = line.slope * p.x + line.intercept;
    ssTot += (p.y - meanY) ** 2;
    ssRes += (p.y - pred) ** 2;
  }
  return ssTot === 0 ? 1 : 1 - ssRes / ssTot;
}
