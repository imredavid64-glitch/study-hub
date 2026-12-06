/**
 * Tiny chart helper for trial data. Canvas-based scatter/line chart.
 * No dependencies, accessible, responsive.
 */

export interface ChartPoint {
  x: number;
  y: number;
  label?: string;
}

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  points: ChartPoint[];
  type: 'scatter' | 'line';
}

export interface ChartOptions {
  xLabel: string;
  yLabel: string;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  showGrid?: boolean;
  showLegend?: boolean;
  bestFit?: boolean;
}

export interface ChartRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  series: ChartSeries[];
  options: ChartOptions;
  fitLine: { slope: number; intercept: number; r2: number } | null;
}

export function createChartRenderer(
  canvas: HTMLCanvasElement,
  options: ChartOptions
): ChartRenderer {
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx, series: [], options, fitLine: null };
}

function niceRange(min: number, max: number): { min: number; max: number; step: number } {
  if (max === min) max = min + 1;
  const range = max - min;
  const rawStep = range / 5;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let step: number;
  if (normalized < 1.5) step = 1 * magnitude;
  else if (normalized < 3) step = 2 * magnitude;
  else if (normalized < 7) step = 5 * magnitude;
  else step = 10 * magnitude;
  const nMin = Math.floor(min / step) * step;
  const nMax = Math.ceil(max / step) * step;
  return { min: nMin, max: nMax, step };
}

function dataToScreen(
  w: number, h: number,
  padding: { left: number; right: number; top: number; bottom: number },
  xMin: number, xMax: number, yMin: number, yMax: number,
  x: number, y: number
): { x: number; y: number } {
  return {
    x: padding.left + ((x - xMin) / (xMax - xMin)) * (w - padding.left - padding.right),
    y: padding.top + (h - padding.top - padding.bottom) - ((y - yMin) / (yMax - yMin)) * (h - padding.top - padding.bottom),
  };
}

export function drawChart(r: ChartRenderer): void {
  const { ctx, canvas, series, options, fitLine } = r;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Collect all points for auto-ranging
  let allX: number[] = [], allY: number[] = [];
  for (const s of series) {
    for (const p of s.points) {
      allX.push(p.x);
      allY.push(p.y);
    }
  }
  if (fitLine) {
    // add fit line endpoints
    allX.push(options.xMin ?? 0, options.xMax ?? 1);
    allY.push(fitLine.intercept, fitLine.slope * (options.xMax ?? 1) + fitLine.intercept);
  }

  const xMin = options.xMin ?? (allX.length ? Math.min(...allX) : 0);
  const xMax = options.xMax ?? (allX.length ? Math.max(...allX) : 1);
  const yMin = options.yMin ?? (allY.length ? Math.min(...allY) : 0);
  const yMax = options.yMax ?? (allY.length ? Math.max(...allY) : 1);

  const pad = { left: 60, right: 20, top: 20, bottom: 40 };

  // Grid & axes
  if (options.showGrid !== false) {
    const xRange = niceRange(xMin, xMax);
    const yRange = niceRange(yMin, yMax);

    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 0.5;
    ctx.font = '10px system-ui';
    ctx.fillStyle = 'var(--color-muted)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    // Vertical grid lines
    for (let x = xRange.min; x <= xRange.max + 1e-9; x += xRange.step) {
      const sx = dataToScreen(w, h, pad, xMin, xMax, yMin, yMax, x, 0).x;
      ctx.beginPath();
      ctx.moveTo(sx, pad.top);
      ctx.lineTo(sx, h - pad.bottom);
      ctx.stroke();
      ctx.fillText(x.toFixed(xRange.step < 1 ? 1 : 0), sx, h - pad.bottom + 4);
    }

    // Horizontal grid lines
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let y = yRange.min; y <= yRange.max + 1e-9; y += yRange.step) {
      const sy = dataToScreen(w, h, pad, xMin, xMax, yMin, yMax, 0, y).y;
      ctx.beginPath();
      ctx.moveTo(pad.left, sy);
      ctx.lineTo(w - pad.right, sy);
      ctx.stroke();
      ctx.fillText(y.toFixed(yRange.step < 1 ? 1 : 0), pad.left - 6, sy);
    }

    // Axis lines
    ctx.strokeStyle = 'var(--color-border)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, h - pad.bottom);
    ctx.lineTo(w - pad.right, h - pad.bottom);
    ctx.stroke();
  }

  // Axis labels
  ctx.fillStyle = 'var(--color-text)';
  ctx.font = '12px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(options.xLabel, w / 2, h - 8);
  ctx.save();
  ctx.translate(12, h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(options.yLabel, 0, 0);
  ctx.restore();

  // Series
  for (const s of series) {
    if (s.type === 'line' && s.points.length > 1) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < s.points.length; i++) {
        const sp = dataToScreen(w, h, pad, xMin, xMax, yMin, yMax, s.points[i].x, s.points[i].y);
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      }
      ctx.stroke();
    }

    ctx.fillStyle = s.color;
    for (const p of s.points) {
      const sp = dataToScreen(w, h, pad, xMin, xMax, yMin, yMax, p.x, p.y);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Best fit line
  if (options.bestFit && fitLine) {
    ctx.strokeStyle = 'var(--color-success)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    const x1 = xMin;
    const x2 = xMax;
    const y1 = fitLine.slope * x1 + fitLine.intercept;
    const y2 = fitLine.slope * x2 + fitLine.intercept;
    const p1 = dataToScreen(w, h, pad, xMin, xMax, yMin, yMax, x1, y1);
    const p2 = dataToScreen(w, h, pad, xMin, xMax, yMin, yMax, x2, y2);
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // R² label
    ctx.fillStyle = 'var(--color-success)';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(`y = ${fitLine.slope.toFixed(3)}x + ${fitLine.intercept.toFixed(3)}  R² = ${fitLine.r2.toFixed(3)}`, pad.left + 5, pad.top + 15);
  }

  // Legend
  if (options.showLegend && series.length > 1) {
    ctx.font = '11px system-ui';
    ctx.textAlign = 'left';
    let lx = w - pad.right - 120;
    const ly = pad.top + 10;
    for (let i = series.length - 1; i >= 0; i--) {
      const s = series[i];
      ctx.fillStyle = s.color;
      ctx.fillRect(lx, ly + i * 18, 12, 12);
      ctx.fillStyle = 'var(--color-text)';
      ctx.fillText(s.label, lx + 16, ly + i * 18 + 10);
    }
  }
}

export function updateChartData(
  r: ChartRenderer,
  series: ChartSeries[],
  fitLine: { slope: number; intercept: number; r2: number } | null = null
): void {
  r.series = series;
  r.fitLine = fitLine;
  drawChart(r);
}

export function computeBestFit(points: ChartPoint[]): { slope: number; intercept: number; r2: number } | null {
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

  // R²
  const meanY = sumY / n;
  let ssTot = 0, ssRes = 0;
  for (const p of points) {
    const pred = slope * p.x + intercept;
    ssTot += (p.y - meanY) ** 2;
    ssRes += (p.y - pred) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  return { slope, intercept, r2 };
}

export function chartToCSV(r: ChartRenderer): string {
  let csv = 'Series,X,Y\n';
  for (const s of r.series) {
    for (const p of s.points) {
      csv += `${s.label},${p.x},${p.y}\n`;
    }
  }
  return csv;
}
