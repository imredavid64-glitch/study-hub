/**
 * Canvas/SVG renderers for each simulation.
 * Pure rendering — no game logic. requestAnimationFrame with cleanup on disconnect.
 */

import {
  ProjectileParams, ProjectileState,
  OscillatorParams, OscillatorState,
  CircuitParams, CircuitState,
  GasParams, GasState,
  LineParams, Point,
  EvolutionParams, Organism,
  Vec2,
  FIXED_DT,
  projectileStep, makeProjectileState,
  oscillatorStep, makeOscillatorState,
  solveCircuit,
  makeGasState,
  lineValue, bestFit, rSquared,
  makeInitialPopulation, evolutionStep, populationStats,
} from './physics.js';

// Re-export types needed by index.ts
export type { ProjectileParams, OscillatorParams, CircuitParams, GasParams, LineParams, Point, EvolutionParams };

// ── shared helpers ──────────────────────────────────────────────────────────

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

// ── projectile renderer ─────────────────────────────────────────────────────

export interface ProjectileRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  params: ProjectileParams;
  state: ProjectileState;
  animId: number;
  trace: Vec2[];
  running: boolean;
  lastTime: number;
  accDt: number;
}

export function createProjectileRenderer(
  canvas: HTMLCanvasElement,
  params: ProjectileParams
): ProjectileRenderer {
  const ctx = canvas.getContext('2d')!;
  const state = makeProjectileState(params);
  return { canvas, ctx, params, state, animId: 0, trace: [{ x: 0, y: 0 }], running: false, lastTime: 0, accDt: 0 };
}

function worldToScreen(w: number, h: number, p: Vec2, params: ProjectileParams): { x: number; y: number } {
  const analyticRange = Math.max(1, params.drag ? params.speed * params.speed / params.gravity : 1);
  const maxH = Math.max(1, params.speed * params.speed / (2 * params.gravity));
  const scaleX = w * 0.9 / analyticRange;
  const scaleY = h * 0.8 / maxH;
  return { x: w * 0.05 + p.x * scaleX, y: h * 0.95 - p.y * scaleY };
}

export function drawProjectile(r: ProjectileRenderer): void {
  const { ctx, canvas, state, trace, params } = r;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // ground
  ctx.strokeStyle = 'var(--color-border)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.95);
  ctx.lineTo(w, h * 0.95);
  ctx.stroke();

  // trace
  if (trace.length > 1) {
    ctx.strokeStyle = 'var(--color-accent-soft)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const start = worldToScreen(w, h, trace[0], params);
    ctx.moveTo(start.x, start.y);
    for (let i = 1; i < trace.length; i++) {
      const p = worldToScreen(w, h, trace[i], params);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  // projectile
  const sp = worldToScreen(w, h, state.pos, params);
  ctx.fillStyle = 'var(--color-accent)';
  ctx.beginPath();
  ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
  ctx.fill();

  // velocity vector (optional)
  if (!state.landed) {
    const vx = state.vel.x * 0.1;
    const vy = -state.vel.y * 0.1;
    ctx.strokeStyle = 'var(--color-muted)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y);
    ctx.lineTo(sp.x + vx, sp.y + vy);
    ctx.stroke();
  }
}

export function stepProjectile(r: ProjectileRenderer): void {
  if (!r.running || r.state.landed) return;
  r.state = projectileStep(r.state, r.params);
  r.trace.push({ x: r.state.pos.x, y: r.state.pos.y });
  if (r.state.landed) r.running = false;
}

export function runProjectileLoop(r: ProjectileRenderer): void {
  const loop = (time: number) => {
    if (!r.canvas.isConnected) return;
    r.animId = requestAnimationFrame(loop);
    const dt = (time - r.lastTime) / 1000;
    r.lastTime = time;
    r.accDt += dt;
    while (r.accDt >= FIXED_DT) {
      stepProjectile(r);
      r.accDt -= FIXED_DT;
    }
    drawProjectile(r);
  };
  r.lastTime = performance.now();
  r.animId = requestAnimationFrame(loop);
}

export function stopProjectileLoop(r: ProjectileRenderer): void {
  cancelAnimationFrame(r.animId);
  r.running = false;
}

export function resetProjectile(r: ProjectileRenderer, params: ProjectileParams): void {
  r.params = params;
  r.state = makeProjectileState(params);
  r.trace = [{ x: 0, y: 0 }];
  r.running = false;
  r.accDt = 0;
  drawProjectile(r);
}

// ── oscillator renderer (pendulum & spring) ─────────────────────────────────

export interface OscillatorRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  params: OscillatorParams;
  state: OscillatorState;
  animId: number;
  running: boolean;
  lastTime: number;
  accDt: number;
  zeroCrossings: number;
  lastPos: number;
  periodSamples: number[];
}

export function createOscillatorRenderer(
  canvas: HTMLCanvasElement,
  params: OscillatorParams
): OscillatorRenderer {
  const ctx = canvas.getContext('2d')!;
  const state = makeOscillatorState(params);
  return { canvas, ctx, params, state, animId: 0, running: false, lastTime: 0, accDt: 0, zeroCrossings: 0, lastPos: state.displacement || state.angle, periodSamples: [] };
}

function oscWorldToScreen(w: number, h: number, pos: Vec2, params: OscillatorParams): { x: number; y: number } {
  if (params.mode === 'pendulum') {
    return { x: w / 2 + pos.x * h * 0.35, y: h * 0.15 + pos.y * h * 0.35 };
  }
  return { x: w / 2 + pos.x * w * 0.3, y: h / 2 };
}

export function drawOscillator(r: OscillatorRenderer): void {
  const { ctx, canvas, state, params } = r;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const sp = oscWorldToScreen(w, h, state.pos, params);

  if (params.mode === 'pendulum') {
    // pivot
    ctx.fillStyle = 'var(--color-text)';
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.15, 4, 0, Math.PI * 2);
    ctx.fill();
    // rod
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.15);
    ctx.lineTo(sp.x, sp.y);
    ctx.stroke();
    // bob
    ctx.fillStyle = 'var(--color-accent)';
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 12, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // spring
    const restX = w / 2;
    const endX = sp.x;
    ctx.strokeStyle = 'var(--color-accent)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const coils = 10;
    const dy = (h / 2 - h * 0.2) / coils;
    ctx.moveTo(restX, h * 0.2);
    for (let i = 0; i <= coils; i++) {
      const y = h * 0.2 + i * dy;
      const x = i % 2 === 0 ? restX - 10 : endX + 10;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    // block
    ctx.fillStyle = 'var(--color-panel)';
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 2;
    const bw = 40, bh = 30;
    ctx.fillRect(endX - bw / 2, h / 2 - bh / 2, bw, bh);
    ctx.strokeRect(endX - bw / 2, h / 2 - bh / 2, bw, bh);
  }

  // energy bars (bottom)
  const barH = 12, gap = 6, maxW = w * 0.8;
  const total = state.energy.total || 1;
  const bars = [
    { label: 'K', val: state.energy.kinetic, color: 'var(--color-accent)' },
    { label: 'U', val: state.energy.potential, color: 'var(--color-warning)' },
    { label: 'E', val: total, color: 'var(--color-success)' },
  ];
  bars.forEach((b, i) => {
    const y = h - (i + 1) * (barH + gap) - gap;
    const bw = Math.min(maxW, (b.val / total) * maxW);
    ctx.fillStyle = b.color;
    ctx.fillRect(w * 0.1, y, bw, barH);
    ctx.fillStyle = 'var(--color-muted)';
    ctx.font = '10px system-ui';
    ctx.fillText(`${b.label}: ${b.val.toFixed(2)}`, w * 0.1 + bw + 4, y + barH - 2);
  });
}

export function stepOscillator(r: OscillatorRenderer): void {
  if (!r.running) return;
  r.state = oscillatorStep(r.state, r.params);

  // period detection (zero crossing from + to -)
  const currDisp = r.params.mode === 'pendulum' ? r.state.angle : r.state.displacement;
  if (r.lastPos > 0 && currDisp <= 0) {
    r.zeroCrossings++;
    if (r.zeroCrossings >= 2) {
      r.state.period = r.state.t / (r.zeroCrossings / 2);
      r.zeroCrossings = 0;
    }
  }
  r.lastPos = currDisp;
}

export function runOscillatorLoop(r: OscillatorRenderer): void {
  const loop = (time: number) => {
    if (!r.canvas.isConnected) return;
    r.animId = requestAnimationFrame(loop);
    const dt = (time - r.lastTime) / 1000;
    r.lastTime = time;
    r.accDt += dt;
    while (r.accDt >= FIXED_DT) {
      stepOscillator(r);
      r.accDt -= FIXED_DT;
    }
    drawOscillator(r);
  };
  r.lastTime = performance.now();
  r.animId = requestAnimationFrame(loop);
}

export function stopOscillatorLoop(r: OscillatorRenderer): void {
  cancelAnimationFrame(r.animId);
  r.running = false;
}

export function resetOscillator(r: OscillatorRenderer, params: OscillatorParams): void {
  r.params = params;
  r.state = makeOscillatorState(params);
  r.running = false;
  r.accDt = 0;
  r.zeroCrossings = 0;
  r.lastPos = params.mode === 'pendulum' ? r.state.angle : r.state.displacement;
  r.periodSamples = [];
  drawOscillator(r);
}

// ── circuit renderer ────────────────────────────────────────────────────────

export interface CircuitRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  params: CircuitParams;
  state: CircuitState;
}

export function createCircuitRenderer(canvas: HTMLCanvasElement, params: CircuitParams): CircuitRenderer {
  const ctx = canvas.getContext('2d')!;
  const state = solveCircuit(params);
  return { canvas, ctx, params, state };
}

export function drawCircuit(r: CircuitRenderer): void {
  const { ctx, canvas, params, state } = r;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2, cy = h / 2;

  // battery
  ctx.strokeStyle = 'var(--color-border)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 120, cy);
  ctx.lineTo(cx - 80, cy);
  ctx.stroke();
  // battery symbol
  ctx.fillStyle = 'var(--color-danger)';
  ctx.fillRect(cx - 95, cy - 10, 6, 20);
  ctx.fillRect(cx - 95, cy - 20, 12, 6);
  ctx.fillStyle = 'var(--color-text)';
  ctx.font = 'bold 14px system-ui';
  ctx.fillText(`${params.voltage}V`, cx - 95, cy - 25);

  // resistor(s)
  function drawResistor(x: number, y: number, label: string, value: number, current: number, voltage: number, power: number) {
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 40, y);
    ctx.lineTo(x - 20, y);
    // zigzag
    for (let i = 0; i < 4; i++) {
      ctx.lineTo(x - 20 + i * 10 + 5, y + (i % 2 === 0 ? -12 : 12));
    }
    ctx.lineTo(x + 20, y);
    ctx.stroke();
    ctx.fillStyle = 'var(--color-text)';
    ctx.font = '12px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(`${label}: ${value}Ω`, x, y - 20);
    ctx.font = '11px system-ui';
    ctx.fillText(`I=${current.toFixed(3)}A  V=${voltage.toFixed(2)}V  P=${power.toFixed(2)}W`, x, y + 30);
  }

  if (params.config === 'single' || params.r2 === undefined) {
    drawResistor(cx, cy, 'R1', params.r1, state.current, state.v1, state.p1);
    // wire back
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 20, cy);
    ctx.lineTo(cx + 80, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 80, cy);
    ctx.lineTo(cx + 80, cy - 60);
    ctx.lineTo(cx - 80, cy - 60);
    ctx.lineTo(cx - 80, cy);
    ctx.stroke();
  } else if (params.config === 'series') {
    drawResistor(cx - 50, cy, 'R1', params.r1, state.current, state.v1, state.p1);
    drawResistor(cx + 50, cy, 'R2', params.r2!, state.current, state.v2, state.p2);
    // wire back
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 90, cy);
    ctx.lineTo(cx + 150, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 150, cy);
    ctx.lineTo(cx + 150, cy - 60);
    ctx.lineTo(cx - 150, cy - 60);
    ctx.lineTo(cx - 150, cy);
    ctx.stroke();
  } else {
    // parallel: two branches
    const topY = cy - 80, botY = cy + 80;
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 3;
    // top wire
    ctx.beginPath();
    ctx.moveTo(cx - 80, cy);
    ctx.lineTo(cx - 80, topY);
    ctx.lineTo(cx + 80, topY);
    ctx.lineTo(cx + 80, cy);
    ctx.stroke();
    // resistors on branches
    drawResistor(cx, topY, 'R1', params.r1, state.current / 2, state.v1, state.p1);
    drawResistor(cx, botY, 'R2', params.r2!, state.current / 2, state.v2, state.p2);
    // bottom wire
    ctx.beginPath();
    ctx.moveTo(cx - 80, cy);
    ctx.lineTo(cx - 80, botY);
    ctx.lineTo(cx + 80, botY);
    ctx.lineTo(cx + 80, cy);
    ctx.stroke();
    // back to battery
    ctx.beginPath();
    ctx.moveTo(cx + 80, cy);
    ctx.lineTo(cx + 120, cy);
    ctx.lineTo(cx + 120, cy - 100);
    ctx.lineTo(cx - 120, cy - 100);
    ctx.lineTo(cx - 120, cy);
    ctx.stroke();
  }
}

export function updateCircuit(r: CircuitRenderer, params: CircuitParams): void {
  r.params = params;
  r.state = solveCircuit(params);
  drawCircuit(r);
}

// ── gas particles renderer ──────────────────────────────────────────────────

export interface GasRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  params: GasParams;
  state: GasState;
  animId: number;
  running: boolean;
}

export function createGasRenderer(canvas: HTMLCanvasElement, params: GasParams): GasRenderer {
  const ctx = canvas.getContext('2d')!;
  const state = makeGasState(params);
  return { canvas, ctx, params, state, animId: 0, running: false };
}

export function drawGas(r: GasRenderer): void {
  const { ctx, canvas, state, params } = r;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // container (volume affects width)
  const vol = Math.max(0.3, Math.min(2, params.volume));
  const cw = w * 0.6 * vol;
  const ch = h * 0.6;
  const cx = (w - cw) / 2;
  const cy = (h - ch) / 2;

  ctx.strokeStyle = 'var(--color-border)';
  ctx.lineWidth = 3;
  ctx.strokeRect(cx, cy, cw, ch);

  // piston on right
  ctx.fillStyle = 'var(--color-accent-soft)';
  ctx.fillRect(cx + cw - 8, cy - 4, 12, ch + 8);

  // particles
  ctx.fillStyle = 'var(--color-accent)';
  for (const p of state.particlePositions) {
    const x = cx + 10 + p.x * (cw - 20);
    const y = cy + 10 + p.y * (ch - 20);
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // pressure gauge (simplified)
  ctx.fillStyle = 'var(--color-text)';
  ctx.font = '14px system-ui';
  ctx.textAlign = 'left';
  ctx.fillText(`Pressure: ${state.pressure.toFixed(1)} kPa`, 20, 30);
  ctx.fillText(`Temp: ${params.temperature} K`, 20, 55);
  ctx.fillText(`Volume: ${(vol * 100).toFixed(0)}%`, 20, 80);
  ctx.fillText(`Particles: ${params.particleCount}`, 20, 105);
}

export function stepGas(r: GasRenderer): void {
  if (!r.running) return;
  const speed = r.state.avgSpeed * 0.001;
  for (const p of r.state.particlePositions) {
    p.x += (Math.random() - 0.5) * speed;
    p.y += (Math.random() - 0.5) * speed;
    // bounce
    if (p.x < 0) p.x = -p.x;
    if (p.x > 1) p.x = 2 - p.x;
    if (p.y < 0) p.y = -p.y;
    if (p.y > 1) p.y = 2 - p.y;
  }
  r.state.pressure = (8.314 * (r.params.particleCount / 100) * r.params.temperature) / (r.params.volume * 0.0224);
}

export function runGasLoop(r: GasRenderer): void {
  const loop = () => {
    if (!r.canvas.isConnected) return;
    r.animId = requestAnimationFrame(loop);
    stepGas(r);
    drawGas(r);
  };
  if (!reducedMotion()) r.animId = requestAnimationFrame(loop);
  else drawGas(r); // static if reduced motion
}

export function stopGasLoop(r: GasRenderer): void {
  cancelAnimationFrame(r.animId);
  r.running = false;
}

export function updateGas(r: GasRenderer, params: GasParams): void {
  r.params = params;
  // respawn particles if count changed
  if (r.state.particlePositions.length !== params.particleCount) {
    r.state = makeGasState(params);
  }
  drawGas(r);
}

// ── linear functions renderer ───────────────────────────────────────────────

export interface LinearRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  params: LineParams;
  points: Point[];
  showFit: boolean;
  fitLine: LineParams | null;
  draggingIdx: number | null;
}

export function createLinearRenderer(canvas: HTMLCanvasElement, params: LineParams): LinearRenderer {
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx, params, points: [], showFit: false, fitLine: null, draggingIdx: null };
}

function linearWorldToScreen(w: number, h: number, x: number, y: number): { x: number; y: number } {
  // x in [-10, 10], y in [-10, 10] by default, but auto-scale to points
  return { x: w / 2 + x * w * 0.04, y: h / 2 - y * h * 0.04 };
}

export function drawLinear(r: LinearRenderer): void {
  const { ctx, canvas, params, points, showFit, fitLine } = r;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // axes
  ctx.strokeStyle = 'var(--color-border)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();

  // grid
  ctx.strokeStyle = 'var(--color-border)';
  ctx.lineWidth = 0.5;
  for (let i = -10; i <= 10; i++) {
    const x = w / 2 + i * w * 0.04;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
    const y = h / 2 - i * h * 0.04;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // line
  ctx.strokeStyle = 'var(--color-accent)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  const x1 = -12, x2 = 12;
  const p1 = linearWorldToScreen(w, h, x1, lineValue(x1, params));
  const p2 = linearWorldToScreen(w, h, x2, lineValue(x2, params));
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  // equation label
  ctx.fillStyle = 'var(--color-text)';
  ctx.font = '14px system-ui';
  ctx.fillText(`y = ${params.slope.toFixed(2)}x + ${params.intercept.toFixed(2)}`, 15, 30);

  // points
  ctx.fillStyle = 'var(--color-warning)';
  for (const pt of points) {
    const sp = linearWorldToScreen(w, h, pt.x, pt.y);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // best fit line
  if (showFit && fitLine) {
    ctx.strokeStyle = 'var(--color-success)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    const f1 = linearWorldToScreen(w, h, x1, lineValue(x1, fitLine));
    const f2 = linearWorldToScreen(w, h, x2, lineValue(x2, fitLine));
    ctx.moveTo(f1.x, f1.y);
    ctx.lineTo(f2.x, f2.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'var(--color-success)';
    ctx.font = '13px system-ui';
    ctx.fillText(`Fit: y = ${fitLine.slope.toFixed(2)}x + ${fitLine.intercept.toFixed(2)}  R²=${rSquared(points, fitLine).toFixed(3)}`, 15, 55);
  }
}

export function updateLinear(r: LinearRenderer, params: LineParams): void {
  r.params = params;
  if (r.points.length >= 2) {
    r.fitLine = bestFit(r.points);
  }
  drawLinear(r);
}

export function addLinearPoint(r: LinearRenderer, x: number, y: number): void {
  r.points.push({ x, y });
  if (r.points.length >= 2) {
    r.fitLine = bestFit(r.points);
  }
  drawLinear(r);
}

export function clearLinearPoints(r: LinearRenderer): void {
  r.points = [];
  r.fitLine = null;
  drawLinear(r);
}

// ── evolution renderer ──────────────────────────────────────────────────────

export interface EvolutionRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  params: EvolutionParams;
  population: Organism[];
  generation: number;
  history: { gen: number; mean: number; sd: number; count: number }[];
  animId: number;
  running: boolean;
}

export function createEvolutionRenderer(canvas: HTMLCanvasElement, params: EvolutionParams): EvolutionRenderer {
  const ctx = canvas.getContext('2d')!;
  const population = makeInitialPopulation(params);
  return { canvas, ctx, params, population, generation: 0, history: [{ gen: 0, ...populationStats(population) }], animId: 0, running: false };
}

export function drawEvolution(r: EvolutionRenderer): void {
  const { ctx, canvas, population, history } = r;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // trait distribution histogram (left half)
  const bins = 20;
  const hist = new Array(bins).fill(0);
  for (const o of population) {
    const b = Math.min(bins - 1, Math.floor(o.trait * bins));
    hist[b]++;
  }
  const maxH = Math.max(...hist, 1);
  const barW = (w / 2 - 20) / bins;
  for (let i = 0; i < bins; i++) {
    const bh = (hist[i] / maxH) * (h - 60);
    const hue = (i / bins) * 120; // green to red
    ctx.fillStyle = `hsl(${hue}, 70%, 50%)`;
    ctx.fillRect(10 + i * barW, h - 30 - bh, barW - 1, bh);
  }
  ctx.fillStyle = 'var(--color-text)';
  ctx.font = '12px system-ui';
  ctx.fillText('Trait Distribution', 10, 20);

  // generations chart (right half)
  const chartX = w / 2 + 10;
  const chartW = w / 2 - 20;
  const chartH = h - 60;
  if (history.length > 1) {
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(chartX, h - 30);
    ctx.lineTo(chartX, 30);
    ctx.moveTo(chartX, h - 30);
    ctx.lineTo(w - 10, h - 30);
    ctx.stroke();

    // mean line
    ctx.strokeStyle = 'var(--color-accent)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < history.length; i++) {
      const x = chartX + (i / Math.max(1, history.length - 1)) * chartW;
      const y = h - 30 - (history[i].mean * chartH);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // ±1 SD band
    ctx.fillStyle = 'var(--color-accent-soft)';
    ctx.beginPath();
    for (let i = 0; i < history.length; i++) {
      const x = chartX + (i / Math.max(1, history.length - 1)) * chartW;
      const yTop = h - 30 - Math.max(0, (history[i].mean - history[i].sd) * chartH);
      if (i === 0) ctx.moveTo(x, yTop);
      else ctx.lineTo(x, yTop);
    }
    for (let i = history.length - 1; i >= 0; i--) {
      const x = chartX + (i / Math.max(1, history.length - 1)) * chartW;
      const yBot = h - 30 - Math.min(1, (history[i].mean + history[i].sd) * chartH);
      ctx.lineTo(x, yBot);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = 'var(--color-text)';
  ctx.font = '12px system-ui';
  ctx.fillText('Mean Trait Over Generations', chartX, 20);
  ctx.font = '14px system-ui';
  ctx.fillText(`Generation: ${r.generation}  Pop: ${population.length}  Mean: ${history[history.length - 1].mean.toFixed(3)}`, chartX, 45);
}

export function stepEvolution(r: EvolutionRenderer): void {
  if (!r.running) return;
  r.population = evolutionStep(r.population, r.params);
  r.generation++;
  const stats = populationStats(r.population);
  r.history.push({ gen: r.generation, ...stats });
  if (r.history.length > 200) r.history.shift();
}

export function runEvolutionLoop(r: EvolutionRenderer): void {
  const loop = () => {
    if (!r.canvas.isConnected) return;
    r.animId = requestAnimationFrame(loop);
    if (!reducedMotion()) {
      for (let i = 0; i < 5; i++) stepEvolution(r); // 5 gens per frame
    }
    drawEvolution(r);
  };
  r.animId = requestAnimationFrame(loop);
}

export function stopEvolutionLoop(r: EvolutionRenderer): void {
  cancelAnimationFrame(r.animId);
  r.running = false;
}

export function resetEvolution(r: EvolutionRenderer, params: EvolutionParams): void {
  r.params = params;
  r.population = makeInitialPopulation(params);
  r.generation = 0;
  r.history = [{ gen: 0, ...populationStats(r.population) }];
  r.running = false;
  drawEvolution(r);
}
