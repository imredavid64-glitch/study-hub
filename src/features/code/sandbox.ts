/**
 * Sandboxed code execution using iframe (for HTML/CSS) and Web Worker (for JS/Canvas).
 * Communicates via postMessage. No eval in main thread.
 */

export interface SandboxMessage {
  type: 'run' | 'result' | 'error' | 'console' | 'test' | 'testResult' | 'shapes' | 'canvasSnapshot';
  payload?: any;
  id?: string;
}

export interface ConsoleMessage {
  type: 'log' | 'error' | 'warn' | 'info';
  args: any[];
  line?: number;
}

export interface TestResult {
  name: string;
  passed: boolean;
  expected?: any;
  actual?: any;
  message?: string;
}

export interface RunResult {
  console: ConsoleMessage[];
  tests: TestResult[];
  error?: { message: string; line?: number; stack?: string };
  shapes?: any[]; // For Canvas Studio
  canvasDataUrl?: string; // For visual comparison
}

const WORKER_TIMEOUT = 3000; // 3 seconds max for JS execution
const IFRAME_TIMEOUT = 5000; // 5 seconds for iframe

let iframe: HTMLIFrameElement | null = null;
let worker: Worker | null = null;
let pendingCallbacks = new Map<string, (result: RunResult) => void>();

/**
 * Initialize the sandbox iframe (created once, reused).
 */
function getIframe(): HTMLIFrameElement {
  if (iframe) return iframe;

  iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;';
  iframe.sandbox = 'allow-scripts'; // No same-origin, no forms, no popups
  document.body.appendChild(iframe);

  iframe.contentWindow!.addEventListener('message', handleIframeMessage);
  return iframe;
}

/**
 * Initialize the Web Worker for JS execution (created once, reused).
 */
function getWorker(): Worker {
  if (worker) return worker;

  const workerCode = `
    let timeoutId = 0;
    let consoleBuffer = [];
    let testResults = [];
    let shapes = [];
    let canvasSnapshot = null;

    // Override console
    const originalConsole = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    ['log','error','warn','info'].forEach(level => {
      console[level] = (...args) => {
        consoleBuffer.push({ type: level, args: args.map(a => serialize(a)) });
        originalConsole[level].apply(console, args);
      };
    });

    function serialize(obj) {
      try {
        return JSON.parse(JSON.stringify(obj, (k, v) => {
          if (typeof v === 'function') return '[Function]';
          if (v instanceof CanvasRenderingContext2D) return '[CanvasContext]';
          if (v instanceof CanvasGradient) return '[CanvasGradient]';
          if (v instanceof HTMLCanvasElement) return '[Canvas]';
          return v;
        }));
      } catch {
        return String(obj);
      }
    }

    // Canvas shapes API
    const shapeRegistry = [];
    const ctx = {
      shapes: shapeRegistry,
      width: 400,
      height: 300,
      onStep: null,
      onMousePress: null,
      onKeyPress: null,
      Rect: (opts) => shapeRegistry.push({ type: 'Rect', ...opts }),
      Circle: (opts) => shapeRegistry.push({ type: 'Circle', ...opts }),
      Line: (opts) => shapeRegistry.push({ type: 'Line', ...opts }),
      Polygon: (opts) => shapeRegistry.push({ type: 'Polygon', ...opts }),
      Label: (opts) => shapeRegistry.push({ type: 'Label', ...opts }),
      Group: (opts) => { const g = { type: 'Group', children: [], ...opts }; shapeRegistry.push(g); return g; },
    };

    // Shape classes for user code
    class Rect { constructor(opts) { ctx.shapes.push({ type: 'Rect', ...opts }); } }
    class Circle { constructor(opts) { ctx.shapes.push({ type: 'Circle', ...opts }); } }
    class Line { constructor(opts) { ctx.shapes.push({ type: 'Line', ...opts }); } }
    class Polygon { constructor(opts) { ctx.shapes.push({ type: 'Polygon', ...opts }); } }
    class Label { constructor(opts) { ctx.shapes.push({ type: 'Label', ...opts }); } }
    class Group { constructor(opts) { const g = { type: 'Group', children: [], ...opts }; ctx.shapes.push(g); return g; } }

    // Test runner
    function assertEqual(actual, expected, name) {
      const passed = JSON.stringify(actual) === JSON.stringify(expected);
      testResults.push({ name, passed, expected, actual, message: passed ? '' : \`Expected \${JSON.stringify(expected)}, got \${JSON.stringify(actual)}\` });
      if (!passed) console.error(\`✗ \${name}\`, { expected, actual });
      else console.log(\`✓ \${name}\`);
    }

    function assertTrue(actual, name) {
      testResults.push({ name, passed: !!actual, expected: true, actual, message: actual ? '' : \`Expected truthy, got \${actual}\` });
    }

    function assertFalse(actual, name) {
      testResults.push({ name, passed: !actual, expected: false, actual, message: actual ? \`Expected falsy, got \${actual}\` : '' });
    }

    function assertThrows(fn, name) {
      try { fn(); testResults.push({ name, passed: false, message: 'Expected to throw' }); }
      catch { testResults.push({ name, passed: true }); }
    }

    // Expose to user code
    self.test = { assertEqual, assertTrue, assertFalse, assertThrows };
    self.shapes = ctx;
    self.Rect = Rect; self.Circle = Circle; self.Line = Line;
    self.Polygon = Polygon; self.Label = Label; self.Group = Group;
    self.app = { width: 400, height: 300 };

    self.onmessage = async (e) => {
      const { type, payload, id } = e.data;
      if (type !== 'run') return;

      consoleBuffer = [];
      testResults = [];
      shapes = [];
      canvasSnapshot = null;

      // Clear timeout from previous run
      clearTimeout(timeoutId);

      // Set new timeout
      timeoutId = setTimeout(() => {
        postResult(id, { error: { message: 'Execution timed out (infinite loop protection)', line: 0 } });
      }, ${WORKER_TIMEOUT});

      try {
        // Create a function from user code
        const fn = new Function('test', 'shapes', 'Rect', 'Circle', 'Line', 'Polygon', 'Label', 'Group', 'app', \`
          // Reset shapes
          shapes = [];
          \${payload.code}
        \`);
        fn(test, ctx, Rect, Circle, Line, Polygon, Label, Group, { width: 400, height: 300 });

        // If there's an onStep, run a few frames
        if (ctx.onStep) {
          for (let i = 0; i < 10; i++) {
            ctx.onStep(i);
          }
        }

        clearTimeout(timeoutId);
        postResult(id, { console: consoleBuffer, tests: testResults, shapes: ctx.shapes });
      } catch (err) {
        clearTimeout(timeoutId);
        // Extract line number from stack
        let line = 0;
        const stack = err.stack || '';
        const match = stack.match(/<anonymous>:(\\d+):/);
        if (match) line = parseInt(match[1], 10);
        postResult(id, { error: { message: err.message, line, stack }, console: consoleBuffer, tests: testResults });
      }
    };

    function postResult(id, result) {
      self.postMessage({ type: 'result', payload: result, id });
    }
  `;

  const blob = new Blob([workerCode], { type: 'application/javascript' });
  worker = new Worker(URL.createObjectURL(blob));
  worker.addEventListener('message', handleWorkerMessage);
  return worker;
}

function handleIframeMessage(event: MessageEvent): void {
  const { type, payload, id } = event.data;
  if (type === 'result' && pendingCallbacks.has(id)) {
    const cb = pendingCallbacks.get(id)!;
    pendingCallbacks.delete(id);
    cb(payload);
  }
}

function handleWorkerMessage(event: MessageEvent): void {
  const { type, payload, id } = event.data;
  if (type === 'result' && pendingCallbacks.has(id)) {
    const cb = pendingCallbacks.get(id)!;
    pendingCallbacks.delete(id);
    cb(payload);
  }
}

/**
 * Run HTML/CSS code in sandboxed iframe.
 */
export function runHTMLCSS(
  html: string,
  css: string,
  js: string
): Promise<RunResult> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const frame = getIframe();

    // Build the full HTML document
    const fullHTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 10px; font-family: system-ui, sans-serif; background: #fff; }
    ${css}
  </style>
</head>
<body>
  ${html}
  <script>
    // Capture console
    const consoleBuffer = [];
    ['log','error','warn','info'].forEach(level => {
      const orig = console[level];
      console[level] = (...args) => {
        consoleBuffer.push({ type: level, args: args.map(a => {
          try { return JSON.parse(JSON.stringify(a)); } catch { return String(a); }
        }) });
        orig.apply(console, args);
      };
    });

    // Test runner
    const testResults = [];
    function assertEqual(actual, expected, name) {
      const passed = JSON.stringify(actual) === JSON.stringify(expected);
      testResults.push({ name, passed, expected, actual, message: passed ? '' : \`Expected \${JSON.stringify(expected)}, got \${JSON.stringify(actual)}\` });
    }
    function assertTrue(actual, name) { testResults.push({ name, passed: !!actual, expected: true, actual }); }
    function assertFalse(actual, name) { testResults.push({ name, passed: !actual, expected: false, actual }); }

    window.test = { assertEqual, assertTrue, assertFalse };
    window.shapes = [];

    try {
      ${js}
    } catch (err) {
      parent.postMessage({ type: 'result', payload: { error: { message: err.message, line: err.lineNumber || 0, stack: err.stack }, console: consoleBuffer, tests: testResults }, id: '${id}' }, '*');
    }

    // Give time for async code
    setTimeout(() => {
      parent.postMessage({ type: 'result', payload: { console: consoleBuffer, tests: testResults, shapes: window.shapes }, id: '${id}' }, '*');
    }, 100);
  <\/script>
</body>
</html>`;

    pendingCallbacks.set(id, resolve);
    frame.srcdoc = fullHTML;

    // Timeout fallback
    setTimeout(() => {
      if (pendingCallbacks.has(id)) {
        pendingCallbacks.delete(id);
        resolve({ console: [], tests: [], error: { message: 'Iframe execution timed out', line: 0 } });
      }
    }, IFRAME_TIMEOUT);
  });
}

/**
 * Run JavaScript/Canvas code in Web Worker.
 */
export function runJS(
  code: string,
  isCanvas = false
): Promise<RunResult> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const w = getWorker();
    pendingCallbacks.set(id, resolve);
    w.postMessage({ type: 'run', payload: { code, isCanvas }, id });
  });
}

/**
 * Terminate worker (for cleanup).
 */
export function terminateSandbox(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  if (iframe) {
    iframe.remove();
    iframe = null;
  }
  pendingCallbacks.clear();
}

/**
 * Compare two canvases visually (returns similarity 0-1).
 */
export function compareCanvases(canvas1: HTMLCanvasElement, canvas2: HTMLCanvasElement): number {
  const ctx1 = canvas1.getContext('2d')!;
  const ctx2 = canvas2.getContext('2d')!;
  const w = Math.min(canvas1.width, canvas2.width);
  const h = Math.min(canvas1.height, canvas2.height);
  const d1 = ctx1.getImageData(0, 0, w, h).data;
  const d2 = ctx2.getImageData(0, 0, w, h).data;
  let same = 0;
  const total = w * h;
  for (let i = 0; i < d1.length; i += 4) {
    const r1 = d1[i], g1 = d1[i+1], b1 = d1[i+2], a1 = d1[i+3];
    const r2 = d2[i], g2 = d2[i+1], b2 = d2[i+2], a2 = d2[i+3];
    if (r1 === r2 && g1 === g2 && b1 === b2 && a1 === a2) same++;
  }
  return same / total;
}