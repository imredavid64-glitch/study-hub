/**
 * Physics & math pure logic for Sim Lab simulations.
 * Fixed-timestep integrators, analytic checks, zero DOM, zero deps.
 */

// ── constants ──────────────────────────────────────────────────────────────
export const GRAVITY = { Earth: 9.80665, Moon: 1.62, Mars: 3.71 } as const;
export const FIXED_DT = 1 / 120; // 120 Hz fixed step for determinism

// ── vector helpers ─────────────────────────────────────────────────────────
export interface Vec2 { x: number; y: number }
export const v = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => v(a.x + b.x, a.y + b.y);
export const sub = (a: Vec2, b: Vec2): Vec2 => v(a.x - b.x, a.y - b.y);
export const mul = (a: Vec2, s: number): Vec2 => v(a.x * s, a.y * s);
export const mag = (a: Vec2): number => Math.hypot(a.x, a.y);
export const norm = (a: Vec2): Vec2 => { const m = mag(a); return m ? mul(a, 1 / m) : v(0, 0); };

// ── projectile motion (analytic + numeric) ─────────────────────────────────
export interface ProjectileParams {
  angleDeg: number;
  speed: number;
  gravity: number;
  drag: boolean;
  dragCoeff: number;
  mass: number;
  crossSection: number;
  airDensity: number;
}

export interface ProjectileState {
  pos: Vec2;
  vel: Vec2;
  t: number;
  landed: boolean;
  apexY: number;
  range: number;
  flightTime: number;
}

function dragForce(vel: Vec2, params: ProjectileParams): Vec2 {
  const speed = mag(vel);
  if (speed === 0) return v(0, 0);
  const k = 0.5 * params.airDensity * params.dragCoeff * params.crossSection;
  const f = -k * speed * speed / params.mass;
  return mul(norm(vel), f);
}

export function projectileStep(state: ProjectileState, params: ProjectileParams, dt = FIXED_DT): ProjectileState {
  const { pos, vel, t, landed, apexY } = state;
  if (landed) return state;
  const a = params.drag ? add(v(0, -params.gravity), dragForce(vel, params)) : v(0, -params.gravity);
  const nv = add(vel, mul(a, dt));
  const np = add(pos, mul(add(vel, nv), 0.5 * dt));
  const nApexY = Math.max(apexY, np.y);
  const nLanded = np.y <= 0;
  return {
    pos: nLanded ? v(np.x, 0) : np,
    vel: nLanded ? v(nv.x, 0) : nv,
    t: t + dt,
    landed: nLanded,
    apexY: nApexY,
    range: nLanded ? np.x : 0,
    flightTime: nLanded ? t + dt : 0,
  };
}

export function projectileAnalytic(params: ProjectileParams): { range: number; height: number; time: number } {
  const th = params.angleDeg * Math.PI / 180;
  const v0 = params.speed;
  const g = params.gravity;
  const time = 2 * v0 * Math.sin(th) / g;
  const range = v0 * v0 * Math.sin(2 * th) / g;
  const height = (v0 * v0 * Math.sin(th) * Math.sin(th)) / (2 * g);
  return { range, height, time };
}

export function makeProjectileState(params: ProjectileParams): ProjectileState {
  const th = params.angleDeg * Math.PI / 180;
  return { pos: v(0, 0), vel: v(params.speed * Math.cos(th), params.speed * Math.sin(th)), t: 0, landed: false, apexY: 0, range: 0, flightTime: 0 };
}

// ── pendulum & spring (energy-conserving symplectic Euler) ────────────────
export interface OscillatorParams {
  mode: 'pendulum' | 'spring';
  length: number;      // pendulum length or spring rest length
  mass: number;
  amplitude: number;   // initial angle (rad) or initial displacement (m)
  springK?: number;    // spring constant (N/m)
  gravity?: number;
}

export interface OscillatorState {
  pos: Vec2;           // bob/end position
  vel: Vec2;
  angle: number;       // for pendulum
  displacement: number;// for spring
  t: number;
  period: number;
  // For period detection (internal)
  lastAngle: number;
  lastZeroCrossingTime: number;
  energy: { kinetic: number; potential: number; total: number };
}

export function makeOscillatorState(params: OscillatorParams): OscillatorState {
  if (params.mode === 'pendulum') {
    const x = params.length * Math.sin(params.amplitude);
    const y = -params.length * Math.cos(params.amplitude);
    // vel.x = angular velocity (rad/s), vel.y = tangential speed
    return { pos: v(x, y), vel: v(0, 0), angle: params.amplitude, displacement: 0, t: 0, period: 0, lastAngle: params.amplitude, lastZeroCrossingTime: 0, energy: { kinetic: 0, potential: 0, total: 0 } };
  }
  // vel.x = velocity, vel.y unused
  return { pos: v(params.amplitude, 0), vel: v(0, 0), angle: 0, displacement: params.amplitude, t: 0, period: 0, lastAngle: 0, lastZeroCrossingTime: 0, energy: { kinetic: 0, potential: 0, total: 0 } };
}

function energy(params: OscillatorParams, s: OscillatorState): OscillatorState['energy'] {
  const g = params.gravity ?? GRAVITY.Earth;
  if (params.mode === 'pendulum') {
    const h = params.length * (1 - Math.cos(s.angle));
    const pot = params.mass * g * h;
    // vel.x = angular velocity (rad/s), tangential speed = omega * L
    const kin = 0.5 * params.mass * (s.vel.x * params.length) ** 2;
    return { kinetic: kin, potential: pot, total: kin + pot };
  }
  const disp = s.displacement;
  const pot = 0.5 * (params.springK ?? 10) * disp ** 2;
  const kin = 0.5 * params.mass * s.vel.x ** 2;
  return { kinetic: kin, potential: pot, total: kin + pot };
}

export function oscillatorStep(state: OscillatorState, params: OscillatorParams, dt = FIXED_DT): OscillatorState {
  const g = params.gravity ?? GRAVITY.Earth;
  let angle = state.angle;
  let disp = state.displacement;
  let vel = state.vel;
  let pos = state.pos;
  let lastAngle = state.lastAngle;
  let lastZeroCrossingTime = state.lastZeroCrossingTime;

  if (params.mode === 'pendulum') {
    // Symplectic (semi-implicit) Euler for pendulum
    // vel.x = angular velocity (rad/s)
    const omega = state.vel.x;
    const alpha = -g / params.length * Math.sin(angle);
    const omegaNew = omega + alpha * dt;
    angle += omegaNew * dt;
    // Tangential velocity components
    const vt = omegaNew * params.length;
    vel = v(omegaNew, vt * Math.cos(angle)); // x=angular velocity, y=tangential speed
    pos = v(params.length * Math.sin(angle), -params.length * Math.cos(angle));

    // Period detection: zero crossing of angle (from positive to negative)
    if (lastAngle > 0 && angle <= 0) {
      const now = state.t;
      if (lastZeroCrossingTime > 0) {
        // Time between consecutive positive-to-negative crossings = period
        state.period = now - lastZeroCrossingTime;
      }
      lastZeroCrossingTime = now;
    }
    lastAngle = angle;
  } else {
    const k = params.springK ?? 10;
    // Symplectic Euler for spring
    const a = -k / params.mass * disp;
    const vNew = vel.x + a * dt;
    disp += vNew * dt;
    pos = v(disp, 0);
    vel = v(vNew, 0);

    // Period detection for spring: zero crossing of displacement
    if (lastAngle > 0 && disp <= 0) {
      const now = state.t;
      if (lastZeroCrossingTime > 0) {
        state.period = now - lastZeroCrossingTime;
      }
      lastZeroCrossingTime = now;
    }
    lastAngle = disp;
  }

  const e = energy(params, { ...state, pos, vel, angle, displacement: disp });
  return { pos, vel, angle, displacement: disp, t: state.t + dt, period: state.period, lastAngle, lastZeroCrossingTime, energy: e };
}

export function oscillatorPeriod(params: OscillatorParams): number {
  if (params.mode === 'pendulum') return 2 * Math.PI * Math.sqrt(params.length / (params.gravity ?? GRAVITY.Earth));
  return 2 * Math.PI * Math.sqrt(params.mass / (params.springK ?? 10));
}

// ── circuits (Ohm's law, series/parallel) ──────────────────────────────────
export interface CircuitParams {
  voltage: number;
  r1: number;
  r2?: number;
  config: 'single' | 'series' | 'parallel';
}

export interface CircuitState {
  current: number;
  v1: number;
  v2: number;
  p1: number;
  p2: number;
  rTotal: number;
}

export function solveCircuit(p: CircuitParams): CircuitState {
  let rTotal: number;
  if (p.config === 'single' || p.r2 === undefined) {
    rTotal = p.r1;
    const i = p.voltage / rTotal;
    return { current: i, v1: p.voltage, v2: 0, p1: i * p.voltage, p2: 0, rTotal };
  }
  if (p.config === 'series') {
    rTotal = p.r1 + p.r2;
    const i = p.voltage / rTotal;
    return { current: i, v1: i * p.r1, v2: i * p.r2, p1: i * i * p.r1, p2: i * i * p.r2, rTotal };
  }
  // parallel
  rTotal = (p.r1 * p.r2) / (p.r1 + p.r2);
  const iTotal = p.voltage / rTotal;
  const i1 = p.voltage / p.r1;
  const i2 = p.voltage / p.r2;
  return { current: iTotal, v1: p.voltage, v2: p.voltage, p1: p.voltage * i1, p2: p.voltage * i2, rTotal };
}

// ── gas particles (Boyle/Charles) ──────────────────────────────────────────
export interface GasParams {
  particleCount: number;
  temperature: number; // Kelvin
  volume: number;      // relative 0.5–2.0
}

export interface GasState {
  pressure: number;
  avgSpeed: number;
  particlePositions: Vec2[]; // normalized 0..1
}

export function idealGasPressure(params: GasParams): number {
  // P = nRT/V, scaled so Earth-like values at defaults
  const R = 8.314;
  const n = params.particleCount / 100; // arbitrary scaling
  return (n * R * params.temperature) / (params.volume * 0.0224); // ~kPa
}

export function rmsSpeed(temperature: number, molarMass = 0.028): number {
  // v_rms = sqrt(3RT/M) for N2-like gas
  return Math.sqrt(3 * 8.314 * temperature / molarMass);
}

export function makeGasState(params: GasParams): GasState {
  const positions: Vec2[] = [];
  for (let i = 0; i < params.particleCount; i++) {
    positions.push(v(Math.random(), Math.random()));
  }
  return {
    pressure: idealGasPressure(params),
    avgSpeed: rmsSpeed(params.temperature),
    particlePositions: positions,
  };
}

// ── linear functions (slope-intercept, best-fit) ───────────────────────────
export interface LineParams {
  slope: number;
  intercept: number;
}

export function lineValue(x: number, p: LineParams): number {
  return p.slope * x + p.intercept;
}

export interface Point { x: number; y: number }

export function bestFit(points: Point[]): LineParams | null {
  if (points.length < 2) return null;
  const n = points.length;
  const sumX = points.reduce((s, p) => s + p.x, 0);
  const sumY = points.reduce((s, p) => s + p.y, 0);
  const sumXY = points.reduce((s, p) => s + p.x * p.y, 0);
  const sumXX = points.reduce((s, p) => s + p.x * p.x, 0);
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-12) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

export function rSquared(points: Point[], line: LineParams): number {
  if (points.length < 2) return 0;
  const meanY = points.reduce((s, p) => s + p.y, 0) / points.length;
  let ssTot = 0, ssRes = 0;
  for (const p of points) {
    const pred = lineValue(p.x, line);
    ssTot += (p.y - meanY) ** 2;
    ssRes += (p.y - pred) ** 2;
  }
  return ssTot === 0 ? 1 : 1 - ssRes / ssTot;
}

// ── natural selection (population genetics) ────────────────────────────────
export interface Organism {
  id: string;
  trait: number;      // 0..1 continuous heritable trait
  fitness: number;    // relative
  age: number;
  parentId?: string;
}

export interface EvolutionParams {
  popSize: number;
  initialTraitMean: number;
  initialTraitSD: number;
  heritability: number;     // 0..1 how much trait passes to offspring
  mutationRate: number;     // per offspring
  mutationSD: number;
  predatorPressure: number; // 0..1 selection strength
  targetTrait: number;      // optimal trait value (predator prefers this)
  carryingCapacity: number;
}

export function makeInitialPopulation(params: EvolutionParams): Organism[] {
  const pop: Organism[] = [];
  for (let i = 0; i < params.popSize; i++) {
    let trait = params.initialTraitMean + (Math.random() - 0.5) * 2 * params.initialTraitSD;
    trait = Math.max(0, Math.min(1, trait));
    pop.push({ id: uid(), trait, fitness: 1, age: 0 });
  }
  return pop;
}

function fitness(trait: number, params: EvolutionParams): number {
  const dist = Math.abs(trait - params.targetTrait);
  return Math.max(0.01, 1 - params.predatorPressure * dist * 2);
}

export function evolutionStep(pop: Organism[], params: EvolutionParams): Organism[] {
  // Age and calculate fitness
  for (const o of pop) {
    o.age++;
    o.fitness = fitness(o.trait, params);
  }
  // Selection: weighted sampling with replacement up to carrying capacity
  const totalFit = pop.reduce((s, o) => s + o.fitness, 0);
  const next: Organism[] = [];
  while (next.length < params.carryingCapacity) {
    let r = Math.random() * totalFit;
    let parent: Organism = pop[0];
    for (const o of pop) {
      r -= o.fitness;
      if (r <= 0) { parent = o; break; }
    }
    // Inherit trait with mutation
    let trait = parent.trait * params.heritability + (1 - params.heritability) * params.initialTraitMean;
    if (Math.random() < params.mutationRate) {
      trait += (Math.random() - 0.5) * 2 * params.mutationSD;
    }
    trait = Math.max(0, Math.min(1, trait));
    next.push({ id: uid(), trait, fitness: 1, age: 0, parentId: parent.id });
  }
  return next;
}

export function populationStats(pop: Organism[]): { mean: number; sd: number; count: number } {
  if (!pop.length) return { mean: 0, sd: 0, count: 0 };
  const mean = pop.reduce((s, o) => s + o.trait, 0) / pop.length;
  const variance = pop.reduce((s, o) => s + (o.trait - mean) ** 2, 0) / pop.length;
  return { mean, sd: Math.sqrt(variance), count: pop.length };
}

// ── tiny uid for this module ───────────────────────────────────────────────
let _uidCtr = 0;
export function uid(): string {
  return `lab_${Date.now().toString(36)}_${(_uidCtr++).toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}
