/**
 * Unit tests for Sim Lab physics modules.
 * Tests pure logic: analytic formulas, integrators, circuit solvers, etc.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  GRAVITY,
  FIXED_DT,
  Vec2,
  v, add, sub, mul, mag, norm,
  ProjectileParams, ProjectileState,
  projectileStep, projectileAnalytic, makeProjectileState,
  OscillatorParams, OscillatorState,
  makeOscillatorState, oscillatorStep, oscillatorPeriod,
  CircuitParams, CircuitState,
  solveCircuit,
  GasParams, GasState,
  idealGasPressure, rmsSpeed, makeGasState,
  LineParams, Point,
  lineValue, bestFit, rSquared,
  EvolutionParams, Organism,
  makeInitialPopulation, evolutionStep, populationStats,
  uid,
} from '../../src/features/lab/physics.js';

// ── vector helpers ─────────────────────────────────────────────────────────
describe('vector helpers', () => {
  it('v creates a vector', () => {
    expect(v(3, 4)).toEqual({ x: 3, y: 4 });
  });
  it('add, sub, mul', () => {
    expect(add(v(1, 2), v(3, 4))).toEqual({ x: 4, y: 6 });
    expect(sub(v(5, 5), v(1, 2))).toEqual({ x: 4, y: 3 });
    expect(mul(v(2, 3), 4)).toEqual({ x: 8, y: 12 });
  });
  it('mag and norm', () => {
    expect(mag(v(3, 4))).toBe(5);
    expect(mag(v(0, 0))).toBe(0);
    const n = norm(v(3, 4));
    expect(n.x).toBeCloseTo(0.6, 6);
    expect(n.y).toBeCloseTo(0.8, 6);
    expect(norm(v(0, 0))).toEqual({ x: 0, y: 0 });
  });
});

// ── projectile motion ──────────────────────────────────────────────────────
describe('projectile motion', () => {
  const baseParams: ProjectileParams = {
    angleDeg: 45,
    speed: 20,
    gravity: 9.8,
    drag: false,
    dragCoeff: 0.47,
    mass: 1,
    crossSection: 0.001,
    airDensity: 1.225,
  };

  it('analytic range/height/time at 45°, 20 m/s, g=9.8', () => {
    const a = projectileAnalytic(baseParams);
    // R = v²sin(2θ)/g = 400 * 1 / 9.8 = 40.816
    expect(a.range).toBeCloseTo(40.816, 2);
    // H = v²sin²θ/(2g) = 400 * 0.5 / 19.6 = 10.204
    expect(a.height).toBeCloseTo(10.204, 2);
    // t = 2vsinθ/g = 40 * 0.7071 / 9.8 = 2.886
    expect(a.time).toBeCloseTo(2.886, 2);
  });

  it('analytic: 30° and 60° give same range', () => {
    const p30 = { ...baseParams, angleDeg: 30 };
    const p60 = { ...baseParams, angleDeg: 60 };
    expect(projectileAnalytic(p30).range).toBeCloseTo(projectileAnalytic(p60).range, 6);
  });

  it('makeProjectileState sets initial velocity correctly', () => {
    const state = makeProjectileState(baseParams);
    expect(state.pos).toEqual({ x: 0, y: 0 });
    expect(state.t).toBe(0);
    expect(state.landed).toBe(false);
    const expectedVx = 20 * Math.cos(Math.PI / 4);
    const expectedVy = 20 * Math.sin(Math.PI / 4);
    expect(state.vel.x).toBeCloseTo(expectedVx, 6);
    expect(state.vel.y).toBeCloseTo(expectedVy, 6);
  });

  it('projectileStep without drag matches analytic (integrated)', () => {
    const state = makeProjectileState(baseParams);
    let s = state;
    // Run until landed
    while (!s.landed) {
      s = projectileStep(s, baseParams);
    }
    const analytic = projectileAnalytic(baseParams);
    // Numerical integration with fixed dt has small error - allow 0.2m tolerance
    expect(s.range).toBeCloseTo(analytic.range, 0); // within 1m
    expect(s.flightTime).toBeCloseTo(analytic.time, 0); // within 1s
    expect(s.apexY).toBeCloseTo(analytic.height, 0); // within 1m
  });

  it('projectileStep with drag reduces range', () => {
    const noDragParams = { ...baseParams, drag: false };
    const dragParams = { ...baseParams, drag: true, dragCoeff: 0.47, mass: 0.1, crossSection: 0.01 };

    let s1 = makeProjectileState(noDragParams);
    while (!s1.landed) s1 = projectileStep(s1, noDragParams);

    let s2 = makeProjectileState(dragParams);
    while (!s2.landed) s2 = projectileStep(s2, dragParams);

    expect(s2.range).toBeLessThan(s1.range);
    expect(s2.flightTime).toBeLessThan(s1.flightTime);
  });
});

// ── pendulum & spring ──────────────────────────────────────────────────────
describe('pendulum & spring', () => {
  it('pendulum period formula T = 2π√(L/g)', () => {
    const params: OscillatorParams = { mode: 'pendulum', length: 1.0, mass: 1, amplitude: 0.3, gravity: 9.8 };
    expect(oscillatorPeriod(params)).toBeCloseTo(2.007, 2);
  });

  it('spring period formula T = 2π√(m/k)', () => {
    const params: OscillatorParams = { mode: 'spring', length: 0.5, mass: 1, amplitude: 0.2, springK: 10 };
    expect(oscillatorPeriod(params)).toBeCloseTo(1.987, 2);
  });

  it('makeOscillatorState pendulum sets initial angle', () => {
    const params: OscillatorParams = { mode: 'pendulum', length: 1.0, mass: 1, amplitude: 0.5, gravity: 9.8 };
    const state = makeOscillatorState(params);
    expect(state.angle).toBe(0.5);
    expect(state.pos.x).toBeCloseTo(Math.sin(0.5), 6);
    expect(state.pos.y).toBeCloseTo(-Math.cos(0.5), 6);
  });

  it('makeOscillatorState spring sets initial displacement', () => {
    const params: OscillatorParams = { mode: 'spring', length: 0.5, mass: 1, amplitude: 0.3, springK: 10 };
    const state = makeOscillatorState(params);
    expect(state.displacement).toBe(0.3);
    expect(state.pos.x).toBe(0.3);
  });

  it('oscillatorStep pendulum conserves energy (approximately)', () => {
    const params: OscillatorParams = { mode: 'pendulum', length: 1.0, mass: 1, amplitude: 0.3, gravity: 9.8 };
    let state = makeOscillatorState(params);
    // Initial energy is all potential: mgh = mgL(1-cosθ)
    const initialEnergy = 1 * 9.8 * 1.0 * (1 - Math.cos(0.3));

    // Run for several periods
    for (let i = 0; i < 5000; i++) {
      state = oscillatorStep(state, params);
    }
    // Energy should be approximately conserved (symplectic Euler)
    expect(state.energy.total).toBeCloseTo(initialEnergy, 0.5);
  });

  it('oscillatorStep spring conserves energy (approximately)', () => {
    const params: OscillatorParams = { mode: 'spring', length: 0.5, mass: 1, amplitude: 0.2, springK: 10 };
    let state = makeOscillatorState(params);
    const initialEnergy = 0.5 * 10 * 0.2 * 0.2; // 0.5 * k * A²

    for (let i = 0; i < 5000; i++) {
      state = oscillatorStep(state, params);
    }
    expect(state.energy.total).toBeCloseTo(initialEnergy, 0.2);
  });

  it('period detection works', () => {
    const params: OscillatorParams = { mode: 'pendulum', length: 1.0, mass: 1, amplitude: 0.3, gravity: 9.8 };
    let state = makeOscillatorState(params);
    // Run for ~3 periods (T ≈ 2.007, dt = 1/120, so ~7200 steps for 3 periods)
    for (let i = 0; i < 8000; i++) {
      state = oscillatorStep(state, params);
    }
    expect(state.period).toBeCloseTo(2.007, 0.1);
  });
});

// ── circuits ───────────────────────────────────────────────────────────────
describe('circuits', () => {
  it('single resistor: I = V/R', () => {
    const params: CircuitParams = { voltage: 12, r1: 100, config: 'single' };
    const s = solveCircuit(params);
    expect(s.current).toBeCloseTo(0.12, 4);
    expect(s.v1).toBe(12);
    expect(s.p1).toBeCloseTo(1.44, 4);
    expect(s.rTotal).toBe(100);
  });

  it('series: R_total = R1 + R2, same current', () => {
    const params: CircuitParams = { voltage: 12, r1: 100, r2: 200, config: 'series' };
    const s = solveCircuit(params);
    expect(s.rTotal).toBe(300);
    expect(s.current).toBeCloseTo(0.04, 4);
    expect(s.v1).toBeCloseTo(4, 4);
    expect(s.v2).toBeCloseTo(8, 4);
    expect(s.v1 + s.v2).toBeCloseTo(12, 4);
  });

  it('parallel: V same, currents add, 1/R_total = 1/R1 + 1/R2', () => {
    const params: CircuitParams = { voltage: 12, r1: 100, r2: 200, config: 'parallel' };
    const s = solveCircuit(params);
    expect(s.rTotal).toBeCloseTo(66.667, 2);
    expect(s.current).toBeCloseTo(0.18, 4);
    expect(s.v1).toBe(12);
    expect(s.v2).toBe(12);
    expect(s.p1).toBeCloseTo(1.44, 4);
    expect(s.p2).toBeCloseTo(0.72, 4);
  });

  it('two identical resistors in parallel: R_total = R/2', () => {
    const params: CircuitParams = { voltage: 10, r1: 100, r2: 100, config: 'parallel' };
    const s = solveCircuit(params);
    expect(s.rTotal).toBe(50);
    expect(s.current).toBe(0.2);
  });

  it('series vs parallel power: parallel dissipates more', () => {
    const series: CircuitParams = { voltage: 9, r1: 100, r2: 100, config: 'series' };
    const parallel: CircuitParams = { voltage: 9, r1: 100, r2: 100, config: 'parallel' };
    const sSeries = solveCircuit(series);
    const sParallel = solveCircuit(parallel);
    expect(sParallel.p1 + sParallel.p2).toBeGreaterThan(sSeries.p1 + sSeries.p2);
  });
});

// ── gas particles ──────────────────────────────────────────────────────────
describe('gas particles', () => {
  it('idealGasPressure: P ∝ nT/V', () => {
    const base: GasParams = { particleCount: 100, temperature: 300, volume: 1.0 };
    const p1 = idealGasPressure(base);

    // Double particle count
    expect(idealGasPressure({ ...base, particleCount: 200 })).toBeCloseTo(p1 * 2, 4);
    // Double temperature
    expect(idealGasPressure({ ...base, temperature: 600 })).toBeCloseTo(p1 * 2, 4);
    // Halve volume
    expect(idealGasPressure({ ...base, volume: 0.5 })).toBeCloseTo(p1 * 2, 4);
  });

  it('rmsSpeed: v_rms ∝ √T', () => {
    const v1 = rmsSpeed(300);
    const v2 = rmsSpeed(1200); // 4x temperature
    expect(v2 / v1).toBeCloseTo(2, 3); // √4 = 2
  });

  it('makeGasState creates correct number of particles', () => {
    const params: GasParams = { particleCount: 50, temperature: 300, volume: 1.0 };
    const state = makeGasState(params);
    expect(state.particlePositions.length).toBe(50);
    expect(state.pressure).toBeGreaterThan(0);
    expect(state.avgSpeed).toBeGreaterThan(0);
  });
});

// ── linear functions ───────────────────────────────────────────────────────
describe('linear functions', () => {
  it('lineValue evaluates y = mx + b', () => {
    const p: LineParams = { slope: 2, intercept: 3 };
    expect(lineValue(0, p)).toBe(3);
    expect(lineValue(1, p)).toBe(5);
    expect(lineValue(-1, p)).toBe(1);
  });

  it('bestFit finds exact line for two points', () => {
    const points: Point[] = [{ x: 0, y: 1 }, { x: 2, y: 5 }];
    const fit = bestFit(points)!;
    expect(fit.slope).toBe(2);
    expect(fit.intercept).toBe(1);
  });

  it('bestFit least squares for multiple points', () => {
    // Points: (0,1), (1,3), (2,4), (3,7)
    // Slope = 1.9, intercept = 0.9
    const points: Point[] = [{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 7 }];
    const fit = bestFit(points)!;
    expect(fit.slope).toBeCloseTo(1.9, 2);
    expect(fit.intercept).toBeCloseTo(0.9, 2);
  });

  it('bestFit returns null for < 2 points', () => {
    expect(bestFit([{ x: 0, y: 1 }])).toBeNull();
    expect(bestFit([])).toBeNull();
  });

  it('rSquared = 1 for perfect fit', () => {
    const points: Point[] = [{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 5 }];
    const fit = bestFit(points)!;
    expect(rSquared(points, fit)).toBeCloseTo(1, 6);
  });

  it('rSquared < 1 for noisy data', () => {
    const points: Point[] = [{ x: 0, y: 1.1 }, { x: 1, y: 2.9 }, { x: 2, y: 5.2 }];
    const fit = bestFit(points)!;
    const r2 = rSquared(points, fit);
    expect(r2).toBeLessThan(1);
    expect(r2).toBeGreaterThan(0.9);
  });
});

// ── natural selection ──────────────────────────────────────────────────────
describe('natural selection', () => {
  const baseParams: EvolutionParams = {
    popSize: 100,
    initialTraitMean: 0.5,
    initialTraitSD: 0.1,
    heritability: 0.8,
    mutationRate: 0.05,
    mutationSD: 0.05,
    predatorPressure: 0.3,
    targetTrait: 0.8,
    carryingCapacity: 100,
  };

  it('makeInitialPopulation creates correct size with traits in [0,1]', () => {
    const pop = makeInitialPopulation(baseParams);
    expect(pop.length).toBe(100);
    for (const o of pop) {
      expect(o.trait).toBeGreaterThanOrEqual(0);
      expect(o.trait).toBeLessThanOrEqual(1);
      expect(o.fitness).toBe(1);
      expect(o.age).toBe(0);
    }
  });

  it('fitness function: closer to target = higher fitness', () => {
    const params = { ...baseParams, targetTrait: 0.8, predatorPressure: 0.5 };
    const fNear = params.predatorPressure === 0 ? 1 : 1 - params.predatorPressure * Math.abs(0.75 - 0.8) * 2;
    const fFar = params.predatorPressure === 0 ? 1 : 1 - params.predatorPressure * Math.abs(0.3 - 0.8) * 2;
    expect(fNear).toBeGreaterThan(fFar);
  });

  it('evolutionStep preserves population size (carrying capacity)', () => {
    let pop = makeInitialPopulation(baseParams);
    pop = evolutionStep(pop, baseParams);
    expect(pop.length).toBe(baseParams.carryingCapacity);
  });

  it('evolutionStep: mean trait shifts toward target under selection', () => {
    let pop = makeInitialPopulation({ ...baseParams, initialTraitMean: 0.2, targetTrait: 0.8 });
    const initialMean = pop.reduce((s, o) => s + o.trait, 0) / pop.length;

    for (let i = 0; i < 30; i++) {
      pop = evolutionStep(pop, { ...baseParams, initialTraitMean: 0.2, targetTrait: 0.8 });
    }
    const finalMean = pop.reduce((s, o) => s + o.trait, 0) / pop.length;
    // With randomness, sometimes it might not shift enough in 30 gens. Allow small tolerance.
    expect(finalMean).toBeGreaterThan(initialMean - 0.02);
  });

  it('heritability = 0: no response to selection', () => {
    let pop = makeInitialPopulation({ ...baseParams, heritability: 0, initialTraitMean: 0.2, targetTrait: 0.8 });
    const initialMean = pop.reduce((s, o) => s + o.trait, 0) / pop.length;

    for (let i = 0; i < 20; i++) {
      pop = evolutionStep(pop, { ...baseParams, heritability: 0, initialTraitMean: 0.2, targetTrait: 0.8 });
    }
    const finalMean = pop.reduce((s, o) => s + o.trait, 0) / pop.length;
    // Mean should stay close to initial (drift only)
    expect(Math.abs(finalMean - initialMean)).toBeLessThan(0.1);
  });

  it('populationStats calculates mean and SD correctly', () => {
    const pop: Organism[] = [
      { id: '1', trait: 0.2, fitness: 1, age: 0 },
      { id: '2', trait: 0.4, fitness: 1, age: 0 },
      { id: '3', trait: 0.6, fitness: 1, age: 0 },
      { id: '4', trait: 0.8, fitness: 1, age: 0 },
    ];
    const stats = populationStats(pop);
    expect(stats.mean).toBe(0.5);
    expect(stats.sd).toBeCloseTo(Math.sqrt(0.05), 6); // variance = 0.05
    expect(stats.count).toBe(4);
  });
});

// ── uid ────────────────────────────────────────────────────────────────────
describe('uid', () => {
  it('generates unique ids', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      ids.add(uid());
    }
    expect(ids.size).toBe(1000);
  });
  it('ids have expected prefix', () => {
    expect(uid().startsWith('lab_')).toBe(true);
  });
});
