/**
 * Whiteboard (Jamboard-inspired).
 * Multi-frame boards with infinite canvas, pan/zoom, drawing tools, shapes,
 * text, sticky notes, images, undo/redo, templates, PNG export.
 */
import { db } from '../../core/db.js';
import { media } from '../../core/media.js';
import { uid, esc } from '../../core/util.js';
import { confirmDialog, icons } from '../../ui/kit.js';
import {
  createBoard,
  createSlide,
  findClickedElement,
  UndoStack,
  type BoardDoc,
  type BoardSlide,
  type BoardElement,
  type ToolType,
  type BackgroundTemplate,
  BG_TEMPLATES,
} from './board-model.js';

const STORAGE_KEY = 'board:docs';

const TOOLS: Array<{ id: ToolType; label: string; icon: string; shortcut?: string }> = [
  { id: 'select', label: 'Select', icon: 'mouse-pointer-2', shortcut: 'V' },
  { id: 'pen', label: 'Pen', icon: 'pen-tool', shortcut: 'P' },
  { id: 'highlighter', label: 'Highlighter', icon: 'highlighter', shortcut: 'H' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser', shortcut: 'E' },
  { id: 'rect', label: 'Rectangle', icon: 'square', shortcut: 'R' },
  { id: 'ellipse', label: 'Ellipse', icon: 'circle', shortcut: 'O' },
  { id: 'line', label: 'Line', icon: 'minus', shortcut: 'L' },
  { id: 'arrow', label: 'Arrow', icon: 'arrow-right', shortcut: 'A' },
  { id: 'text', label: 'Text', icon: 'type', shortcut: 'T' },
  { id: 'sticky', label: 'Sticky', icon: 'sticky-note', shortcut: 'S' },
  { id: 'image', label: 'Image', icon: 'image', shortcut: 'I' },
];

const COLORS = ['#1f2937', '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
const LINE_WIDTHS = [1, 2, 3, 5, 8, 12];

const BG_PREVIEWS: Record<BackgroundTemplate, string> = {
  blank: '',
  grid: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Cpath d='M20 0H0V20' fill='none' stroke='%23e5e7eb' stroke-width='0.5'/%3E%3C/svg%3E\")",
  dot: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Ccircle cx='10' cy='10' r='1' fill='%239ca3af'/%3E%3C/svg%3E\")",
  lined: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100%' height='30'%3E%3Cline x1='0' y1='30' x2='100%25' y2='30' stroke='%23e5e7eb' stroke-width='0.5'/%3E%3C/svg%3E\")",
  cornell: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100%' height='100%'%3E%3Cline x1='30%25' y1='0' x2='30%25' y2='100%25' stroke='%23e5e7eb' stroke-width='1'/%3E%3Cline x1='0' y1='70%25' x2='100%25' y2='70%25' stroke='%23e5e7eb' stroke-width='1'/%3E%3C/svg%3E\")",
  matrix: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100%' height='100%'%3E%3Cline x1='50%25' y1='0' x2='50%25' y2='100%25' stroke='%23e5e7eb' stroke-width='1'/%3E%3Cline x1='0' y1='50%25' x2='100%25' y2='50%25' stroke='%23e5e7eb' stroke-width='1'/%3E%3C/svg%3E\")",
};

function loadBoards(): Promise<BoardDoc[]> {
  return db.get<BoardDoc[]>('workspace', STORAGE_KEY).then(arr => arr ?? []);
}

async function saveBoards(boards: BoardDoc[]): Promise<void> {
  await db.put('workspace', STORAGE_KEY, boards);
}

function drawBackground(ctx: CanvasRenderingContext2D, template: BackgroundTemplate, width: number, height: number, scale: number): void {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#ffffff';
  ctx.fillRect(0, 0, width / scale, height / scale);

  // Draw template pattern
  const pattern = BG_PREVIEWS[template];
  if (pattern) {
    // For simplicity, draw programmatically
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-border').trim() || '#e5e7eb';
    ctx.lineWidth = 0.5 / scale;

    if (template === 'grid') {
      const spacing = 20;
      for (let x = 0; x <= width / scale; x += spacing) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height / scale);
        ctx.stroke();
      }
      for (let y = 0; y <= height / scale; y += spacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width / scale, y);
        ctx.stroke();
      }
    } else if (template === 'dot') {
      const spacing = 20;
      for (let x = 10; x <= width / scale; x += spacing) {
        for (let y = 10; y <= height / scale; y += spacing) {
          ctx.beginPath();
          ctx.arc(x, y, 1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (template === 'lined') {
      const spacing = 30;
      for (let y = 30; y <= height / scale; y += spacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width / scale, y);
        ctx.stroke();
      }
    } else if (template === 'cornell') {
      const w = width / scale;
      const h = height / scale;
      ctx.beginPath();
      ctx.moveTo(w * 0.3, 0);
      ctx.lineTo(w * 0.3, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, h * 0.7);
      ctx.lineTo(w, h * 0.7);
      ctx.stroke();
    } else if (template === 'matrix') {
      const w = width / scale;
      const h = height / scale;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, 0);
      ctx.lineTo(w * 0.5, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, h * 0.5);
      ctx.lineTo(w, h * 0.5);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawElement(ctx: CanvasRenderingContext2D, el: BoardElement, scale: number, isSelected: boolean): void {
  ctx.save();
  ctx.translate(el.x * scale, el.y * scale);

  const color = el.color || COLORS[0];
  const lineWidth = (el.lineWidth || 2) * scale;

  switch (el.type) {
    case 'path': {
      if (!el.points || el.points.length < 2) break;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(el.points[0].x * scale, el.points[0].y * scale);
      for (let i = 1; i < el.points.length - 1; i++) {
        const xc = (el.points[i].x + el.points[i + 1].x) / 2 * scale;
        const yc = (el.points[i].y + el.points[i + 1].y) / 2 * scale;
        ctx.quadraticCurveTo(el.points[i].x * scale, el.points[i].y * scale, xc, yc);
      }
      ctx.lineTo(el.points[el.points.length - 1].x * scale, el.points[el.points.length - 1].y * scale);
      ctx.stroke();
      break;
    }
    case 'line':
    case 'arrow': {
      if (!el.points || el.points.length < 2) break;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(el.points[0].x * scale, el.points[0].y * scale);
      ctx.lineTo(el.points[1].x * scale, el.points[1].y * scale);
      ctx.stroke();
      if (el.type === 'arrow') {
        const dx = (el.points[1].x - el.points[0].x) * scale;
        const dy = (el.points[1].y - el.points[0].y) * scale;
        const angle = Math.atan2(dy, dx);
        const headLen = 15 * scale;
        ctx.beginPath();
        ctx.moveTo(el.points[1].x * scale, el.points[1].y * scale);
        ctx.lineTo(el.points[1].x * scale - headLen * Math.cos(angle - Math.PI / 6), el.points[1].y * scale - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(el.points[1].x * scale, el.points[1].y * scale);
        ctx.lineTo(el.points[1].x * scale - headLen * Math.cos(angle + Math.PI / 6), el.points[1].y * scale - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      }
      break;
    }
    case 'rect': {
      const w = (el.width || 100) * scale;
      const h = (el.height || 100) * scale;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      if (el.fillColor) {
        ctx.fillStyle = el.fillColor;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.strokeRect(0, 0, w, h);
      break;
    }
    case 'ellipse': {
      const w = (el.width || 100) * scale;
      const h = (el.height || 100) * scale;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      if (el.fillColor) {
        ctx.fillStyle = el.fillColor;
        ctx.fill();
      }
      ctx.stroke();
      break;
    }
    case 'text': {
      const w = (el.width || 200) * scale;
      const h = (el.height || 40) * scale;
      ctx.font = `${(el.fontSize || 16) * scale}px system-ui`;
      ctx.fillStyle = color;
      ctx.textBaseline = 'top';
      const lines = (el.text || '').split('\n');
      lines.forEach((line, i) => {
        ctx.fillText(line, 0, i * (el.fontSize || 16) * 1.2 * scale);
      });
      if (isSelected) {
        ctx.strokeStyle = 'var(--color-accent)';
        ctx.lineWidth = 1 * scale;
        ctx.strokeRect(-2, -2, w + 4, h + 4);
      }
      break;
    }
    case 'sticky': {
      const w = (el.width || 180) * scale;
      const h = (el.height || 180) * scale;
      const stickyColor = el.fillColor || '#fef08a';
      ctx.fillStyle = stickyColor;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(0, 0, w, h);
      if (el.text) {
        ctx.font = `${(el.fontSize || 14) * scale}px system-ui`;
        ctx.fillStyle = '#1f2937';
        ctx.textBaseline = 'top';
        const lines = el.text.split('\n');
        lines.forEach((line, i) => {
          if (i * 20 * scale < h - 20 * scale) ctx.fillText(line, 10 * scale, 10 * scale + i * 20 * scale);
        });
      }
      break;
    }
    case 'image': {
      if (el.blobId) {
        const img = document.querySelector(`img[data-blob="${el.blobId}"]`) as HTMLImageElement | null;
        if (img && img.complete) {
          const w = (el.width || img.naturalWidth) * scale;
          const h = (el.height || img.naturalHeight) * scale;
          ctx.drawImage(img, 0, 0, w, h);
        }
      }
      break;
    }
  }

  if (isSelected && el.type !== 'text') {
    const w = (el.width || 100) * scale;
    const h = (el.height || 100) * scale;
    ctx.strokeStyle = 'var(--color-accent)';
    ctx.lineWidth = 2 * scale;
    ctx.setLineDash([5 * scale, 5 * scale]);
    ctx.strokeRect(-4 * scale, -4 * scale, w + 8 * scale, h + 8 * scale);
    ctx.setLineDash([]);
    // Draw resize handles
    ctx.fillStyle = 'var(--color-accent)';
    const hs = 6 * scale;
    [[0,0], [w,0], [w,h], [0,h], [w/2,0], [w,h/2], [w/2,h], [0,h/2]].forEach(([x,y]) => {
      ctx.fillRect(x - hs/2, y - hs/2, hs, hs);
    });
  }
  ctx.restore();
}

function elementFromTool(tool: ToolType, x: number, y: number, color: string, lineWidth: number, fillColor?: string): BoardElement {
  const base = { x, y, color, lineWidth, fillColor };
  switch (tool) {
    case 'pen':
    case 'highlighter':
      return { ...base, id: uid('el'), type: 'path', points: [{ x: 0, y: 0 }] };
    case 'rect':
      return { ...base, id: uid('el'), type: 'rect', width: 100, height: 100 };
    case 'ellipse':
      return { ...base, id: uid('el'), type: 'ellipse', width: 100, height: 100 };
    case 'line':
      return { ...base, id: uid('el'), type: 'line', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
    case 'arrow':
      return { ...base, id: uid('el'), type: 'arrow', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
    case 'text':
      return { ...base, id: uid('el'), type: 'text', text: '', fontSize: 16, width: 200, height: 40 };
    case 'sticky':
      return { ...base, id: uid('el'), type: 'sticky', text: '', fontSize: 14, width: 180, height: 180, fillColor: fillColor || '#fef08a' };
    case 'image':
      return { ...base, id: uid('el'), type: 'image', blobId: '', width: 300, height: 200 };
    default:
      return { ...base, id: uid('el'), type: 'rect', width: 100, height: 100 };
  }
}

export function boardView(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'h-full flex flex-col';

  let boards: BoardDoc[] = [];
  let currentBoardId: string | null = null;
  let currentBoard: BoardDoc | null = null;
  let tool: ToolType = 'select';
  let color = COLORS[0];
  let lineWidth = 2;
  let fillColor: string | undefined = '#fef08a';
  let isDrawing = false;
  let startX = 0, startY = 0;
  let selectedElementId: string | null = null;
  let dragData: { el: BoardElement; startX: number; startY: number; origX: number; origY: number; handle?: string } | null = null;
  let panX = 0, panY = 0, scale = 1;
  let isPanning = false;
  let lastPanX = 0, lastPanY = 0;
  let undoStack: UndoStack<BoardSlide> | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let animationFrame: number | null = null;

  async function init() {
    boards = await loadBoards();
    if (!boards.length) {
      const b = createBoard();
      boards = [b];
      await saveBoards(boards);
    }
    currentBoardId = boards[0].id;
    currentBoard = boards[0];
    const slide = currentBoard.slides[currentBoard.currentSlideIndex];
    undoStack = new UndoStack<BoardSlide>();
    undoStack.push(slide);
    render();
  }

  function getCurrentSlide(): BoardSlide {
    return currentBoard!.slides[currentBoard!.currentSlideIndex];
  }

  function setCurrentSlide(slide: BoardSlide): void {
    if (!currentBoard) return;
    currentBoard.slides[currentBoard.currentSlideIndex] = slide;
    currentBoard.updatedAt = Date.now();
    saveBoards(boards);
    redrawCanvas();
  }

  function pushUndo(): void {
    const slide = getCurrentSlide();
    undoStack?.push(slide);
  }

  function redrawCanvas(): void {
    if (!canvas || !currentBoard) return;
    const slide = getCurrentSlide();
    const ctx = canvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    // Clear
    ctx.clearRect(0, 0, rect.width, rect.height);

    // Draw background
    drawBackground(ctx, slide.background, rect.width, rect.height, 1);

    // Apply pan/zoom
    ctx.save();
    ctx.translate(panX, panY);
    ctx.scale(scale, scale);

    // Draw elements
    slide.elements.forEach(el => {
      drawElement(ctx, el, 1, el.id === selectedElementId);
    });

    ctx.restore();
  }

  function screenToCanvas(clientX: number, clientY: number): { x: number; y: number } {
    const rect = canvas!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - panX) / scale,
      y: (clientY - rect.top - panY) / scale,
    };
  }

  function render(): void {
    if (!currentBoard) return;
    const slide = getCurrentSlide();

    root.innerHTML = `
      <div class="h-full flex flex-col">
        <!-- Top toolbar -->
        <div class="flex items-center justify-between gap-3 p-3 border-b border-[var(--color-border)] bg-[var(--color-panel)] flex-wrap">
          <div class="flex items-center gap-2">
            <select class="board-select input py-1 px-2 text-sm" data-board-select>
              ${boards.map(b => `<option value="${b.id}" ${b.id === currentBoardId ? 'selected' : ''}>${esc(b.title)}</option>`).join('')}
              <option value="__new__">+ New board</option>
            </select>
            <input type="text" class="input w-48 text-sm" data-board-title value="${esc(currentBoard.title)}" placeholder="Board title" />
            <button type="button" class="btn-ghost btn-sm" data-duplicate-board title="Duplicate"><i data-lucide="copy" class="w-4 h-4"></i></button>
            <button type="button" class="btn-ghost btn-sm" data-delete-board title="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </div>

          <div class="flex items-center gap-1" role="toolbar" aria-label="Tools">
            ${TOOLS.map(t => `
              <button type="button" class="tool-btn p-2 rounded-lg transition ${tool === t.id ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-border)]'} text-[var(--color-muted)]" data-tool="${t.id}" title="${t.label} (${t.shortcut})" aria-pressed="${tool === t.id}">
                <i data-lucide="${t.icon}" class="w-5 h-5"></i>
              </button>
            `).join('')}
          </div>

          <div class="flex items-center gap-2 ml-auto">
            <div class="flex items-center gap-1 border border-[var(--color-border)] rounded-lg p-1" role="group" aria-label="Colors">
              ${COLORS.map(c => `
                <button type="button" class="color-btn w-6 h-6 rounded ${color === c ? 'ring-2 ring-[var(--color-accent)] ring-offset-2' : ''}" style="background:${c}" data-color="${c}" title="Color" aria-pressed="${color === c}"></button>
              `).join('')}
            </div>
            <select class="input py-1 px-2 text-sm w-20" data-line-width>
              ${LINE_WIDTHS.map(w => `<option value="${w}" ${lineWidth === w ? 'selected' : ''}>${w}px</option>`).join('')}
            </select>
            <select class="input py-1 px-2 text-sm w-28" data-fill-color>
              <option value="none" ${fillColor === 'none' ? 'selected' : ''}>No fill</option>
              ${COLORS.map(c => `<option value="${c}" ${fillColor === c ? 'selected' : ''} style="background:${c};color:${c === '#1f2937' ? '#fff' : '#000'}">${c}</option>`).join('')}
            </select>

            <div class="flex items-center gap-1 border border-[var(--color-border)] rounded-lg p-1 ml-2" role="group" aria-label="Zoom">
              <button type="button" class="btn-ghost btn-sm p-1" data-zoom-out title="Zoom out"><i data-lucide="zoom-out" class="w-4 h-4"></i></button>
              <span class="px-2 text-sm text-[var(--color-muted)]" data-zoom-level>${Math.round(scale * 100)}%</span>
              <button type="button" class="btn-ghost btn-sm p-1" data-zoom-in title="Zoom in"><i data-lucide="zoom-in" class="w-4 h-4"></i></button>
              <button type="button" class="btn-ghost btn-sm p-1" data-zoom-reset title="Reset zoom"><i data-lucide="maximize-2" class="w-4 h-4"></i></button>
            </div>

            <button type="button" class="btn-secondary" data-undo title="Undo (Ctrl+Z)" ${!undoStack?.canUndo() ? 'disabled' : ''}><i data-lucide="rotate-ccw" class="w-4 h-4"></i></button>
            <button type="button" class="btn-secondary" data-redo title="Redo (Ctrl+Shift+Z)" ${!undoStack?.canRedo() ? 'disabled' : ''}><i data-lucide="rotate-cw" class="w-4 h-4"></i></button>
            <button type="button" class="btn-secondary" data-clear title="Clear frame"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            <button type="button" class="btn-primary" data-export title="Export PNG"><i data-lucide="download" class="w-4 h-4"></i></button>
            <button type="button" class="btn-primary" data-export-all title="Export all frames"><i data-lucide="download-cloud" class="w-4 h-4"></i></button>
          </div>
        </div>

        <!-- Canvas area -->
        <div class="flex-1 relative overflow-hidden" style="touch-action: none;">
          <canvas class="absolute inset-0" data-canvas style="cursor: crosshair;"></canvas>

          <!-- Slide strip -->
          <div class="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-[var(--color-panel)]/90 backdrop-blur rounded-lg p-2 border border-[var(--color-border)]" role="tablist" aria-label="Slides">
            ${slide.background !== 'blank' ? `
              <select class="input py-1 px-2 text-sm bg-transparent" data-bg-template>
                ${Object.keys(BG_TEMPLATES).map(t => `<option value="${t}" ${slide.background === t ? 'selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}
              </select>
            ` : `
              <select class="input py-1 px-2 text-sm bg-transparent" data-bg-template>
                ${Object.keys(BG_TEMPLATES).map(t => `<option value="${t}" ${slide.background === t ? 'selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}
              </select>
            `}
            <div class="flex items-center gap-1 mx-2 border-x border-[var(--color-border)] px-2" role="tablist">
              ${currentBoard.slides.map((_, i) => `
                <button type="button" class="slide-btn px-3 py-1 rounded ${i === currentBoard!.currentSlideIndex ? 'bg-[var(--color-accent)] text-white' : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'}" data-slide="${i}" role="tab" aria-selected="${i === currentBoard!.currentSlideIndex}">
                  ${i + 1}
                </button>
              `).join('')}
              <button type="button" class="btn-ghost btn-sm p-1" data-add-slide title="Add slide" aria-label="Add slide"><i data-lucide="plus" class="w-4 h-4"></i></button>
            </div>
          </div>
        </div>
      </div>
    `;

    icons();
    canvas = root.querySelector('[data-canvas]') as HTMLCanvasElement;
    setupCanvas();
    redrawCanvas();
    bindEvents();
  }

  function setupCanvas(): void {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
  }

  function bindEvents(): void {
    // Board select
    root.querySelector('[data-board-select]')?.addEventListener('change', async (e) => {
      const val = (e.target as HTMLSelectElement).value;
      if (val === '__new__') {
        const title = prompt('Board title:', 'Untitled Board') || 'Untitled Board';
        const b = createBoard(title);
        boards.push(b);
        await saveBoards(boards);
        currentBoardId = b.id;
        currentBoard = b;
        const slide = currentBoard.slides[0];
        undoStack = new UndoStack<BoardSlide>();
        undoStack.push(slide);
        render();
      } else {
        currentBoardId = val;
        currentBoard = boards.find(b => b.id === val) || null;
        if (currentBoard) {
          undoStack = new UndoStack<BoardSlide>();
          undoStack.push(getCurrentSlide());
          render();
        }
      }
    });

    // Board title
    root.querySelector('[data-board-title]')?.addEventListener('blur', async (e) => {
      const title = (e.target as HTMLInputElement).value.trim();
      if (title && currentBoard) {
        currentBoard.title = title;
        currentBoard.updatedAt = Date.now();
        await saveBoards(boards);
        render();
      } else {
        render();
      }
    });

    // Duplicate board
    root.querySelector('[data-duplicate-board]')?.addEventListener('click', async () => {
      if (!currentBoard) return;
      const copy: BoardDoc = {
        ...currentBoard,
        id: uid('board'),
        title: currentBoard.title + ' (copy)',
        slides: currentBoard.slides.map(s => ({ ...s, id: uid('slide'), elements: s.elements.map(el => ({ ...el, id: uid('el') })) })),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      boards.push(copy);
      await saveBoards(boards);
      currentBoardId = copy.id;
      currentBoard = copy;
      undoStack = new UndoStack<BoardSlide>();
      undoStack.push(getCurrentSlide());
      render();
    });

    // Delete board
    root.querySelector('[data-delete-board]')?.addEventListener('click', async () => {
      if (!currentBoard || boards.length <= 1) return;
      const ok = await confirmDialog('Delete this board permanently?');
      if (!ok) return;
      boards = boards.filter(b => b.id !== currentBoardId);
      currentBoardId = boards[0].id;
      currentBoard = boards[0];
      await saveBoards(boards);
      undoStack = new UndoStack<BoardSlide>();
      undoStack.push(getCurrentSlide());
      render();
    });

    // Tools
    root.querySelectorAll<HTMLElement>('[data-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        tool = (btn as HTMLElement).dataset.tool as ToolType;
        render();
      });
    });

    // Color
    root.querySelectorAll<HTMLElement>('[data-color]').forEach(btn => {
      btn.addEventListener('click', () => {
        color = (btn as HTMLElement).dataset.color!;
        render();
      });
    });

    // Line width
    root.querySelector('[data-line-width]')?.addEventListener('change', (e) => {
      lineWidth = parseInt((e.target as HTMLSelectElement).value);
    });

    // Fill color
    root.querySelector('[data-fill-color]')?.addEventListener('change', (e) => {
      fillColor = (e.target as HTMLSelectElement).value === 'none' ? undefined : (e.target as HTMLSelectElement).value;
    });

    // Zoom
    root.querySelector('[data-zoom-in]')?.addEventListener('click', () => { scale = Math.min(3, scale * 1.2); redrawCanvas(); updateZoomUI(); });
    root.querySelector('[data-zoom-out]')?.addEventListener('click', () => { scale = Math.max(0.25, scale / 1.2); redrawCanvas(); updateZoomUI(); });
    root.querySelector('[data-zoom-reset]')?.addEventListener('click', () => { scale = 1; panX = 0; panY = 0; redrawCanvas(); updateZoomUI(); });

    // Undo/Redo
    root.querySelector('[data-undo]')?.addEventListener('click', () => {
      const slide = getCurrentSlide();
      const undone = undoStack!.undo(slide);
      if (undone) {
        setCurrentSlide(undone);
        updateUndoRedoUI();
      }
    });
    root.querySelector('[data-redo]')?.addEventListener('click', () => {
      const slide = getCurrentSlide();
      const redone = undoStack!.redo(slide);
      if (redone) {
        setCurrentSlide(redone);
        updateUndoRedoUI();
      }
    });

    // Clear frame
    root.querySelector('[data-clear]')?.addEventListener('click', async () => {
      const ok = await confirmDialog('Clear all elements on this frame?');
      if (!ok) return;
      pushUndo();
      const slide = getCurrentSlide();
      slide.elements = [];
      setCurrentSlide(slide);
    });

    // Export PNG
    root.querySelector('[data-export]')?.addEventListener('click', () => exportPNG(false));
    root.querySelector('[data-export-all]')?.addEventListener('click', () => exportPNG(true));

    // Background template
    root.querySelector('[data-bg-template]')?.addEventListener('change', (e) => {
      pushUndo();
      const slide = getCurrentSlide();
      slide.background = (e.target as HTMLSelectElement).value as BackgroundTemplate;
      setCurrentSlide(slide);
    });

    // Slides
    root.querySelectorAll<HTMLElement>('[data-slide]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt((btn as HTMLElement).dataset.slide!);
        if (currentBoard) {
          currentBoard.currentSlideIndex = idx;
          undoStack = new UndoStack<BoardSlide>();
          undoStack.push(getCurrentSlide());
          render();
        }
      });
    });

    root.querySelector('[data-add-slide]')?.addEventListener('click', () => {
      if (!currentBoard) return;
      pushUndo();
      const slide = createSlide('grid');
      currentBoard.slides.push(slide);
      currentBoard.currentSlideIndex = currentBoard.slides.length - 1;
      currentBoard.updatedAt = Date.now();
      saveBoards(boards);
      undoStack = new UndoStack<BoardSlide>();
      undoStack.push(slide);
      render();
    });

    // Canvas events
    if (!canvas) return;

    // Pointer events for drawing
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDoubleClick);

    // Keyboard shortcuts
    document.addEventListener('keydown', onKeyDown);

    // Paste image
    document.addEventListener('paste', onPaste);

    // Drag and drop files
    canvas.addEventListener('dragover', (e) => { e.preventDefault(); canvas!.classList.add('ring-2 ring-[var(--color-accent)]'); });
    canvas.addEventListener('dragleave', () => { canvas!.classList.remove('ring-2 ring-[var(--color-accent)]'); });
    canvas.addEventListener('drop', onDrop);

    // Cleanup
    const observer = new MutationObserver(() => {
      if (!root.isConnected) {
        observer.disconnect();
        canvas?.removeEventListener('pointerdown', onPointerDown);
        canvas?.removeEventListener('pointermove', onPointerMove);
        canvas?.removeEventListener('pointerup', onPointerUp);
        canvas?.removeEventListener('pointerleave', onPointerUp);
        canvas?.removeEventListener('wheel', onWheel);
        canvas?.removeEventListener('dblclick', onDoubleClick);
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('paste', onPaste);
        if (animationFrame) cancelAnimationFrame(animationFrame);
      }
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  function updateZoomUI(): void {
    root.querySelector('[data-zoom-level]')!.textContent = Math.round(scale * 100) + '%';
  }

  function updateUndoRedoUI(): void {
    (root.querySelector('[data-undo]') as HTMLButtonElement).disabled = !undoStack!.canUndo();
    (root.querySelector('[data-redo]') as HTMLButtonElement).disabled = !undoStack!.canRedo();
  }

  function onPointerDown(e: PointerEvent): void {
    if (!canvas || !currentBoard) return;
    canvas.setPointerCapture(e.pointerId);
    const pos = screenToCanvas(e.clientX, e.clientY);

    if (e.button === 1 || (e.button === 0 && e.shiftKey) || (tool === 'select' && e.altKey)) {
      // Pan
      isPanning = true;
      lastPanX = e.clientX;
      lastPanY = e.clientY;
      canvas.style.cursor = 'grabbing';
      return;
    }

    if (tool === 'eraser') {
      const slide = getCurrentSlide();
      const hit = findClickedElement(slide.elements, pos.x, pos.y);
      if (hit) {
        pushUndo();
        slide.elements = slide.elements.filter(el => el.id !== hit.id);
        setCurrentSlide(slide);
      }
      return;
    }

    if (tool === 'select') {
      const slide = getCurrentSlide();
      const hit = findClickedElement(slide.elements, pos.x, pos.y);
      if (hit) {
        selectedElementId = hit.id;
        dragData = { el: hit, startX: pos.x, startY: pos.y, origX: hit.x, origY: hit.y };
        redrawCanvas();
      } else {
        selectedElementId = null;
        redrawCanvas();
      }
      return;
    }

    // Drawing tools
    isDrawing = true;
    startX = pos.x;
    startY = pos.y;
    pushUndo();

    const slide = getCurrentSlide();
    const newEl = elementFromTool(tool, pos.x, pos.y, color, lineWidth, fillColor);
    if (tool === 'pen' || tool === 'highlighter') {
      newEl.color = tool === 'highlighter' ? color + '80' : color; // 50% opacity for highlighter
      newEl.lineWidth = tool === 'highlighter' ? lineWidth * 3 : lineWidth;
    }
    slide.elements.push(newEl);
    setCurrentSlide(slide);
  }

  function onPointerMove(e: PointerEvent): void {
    if (!canvas || !currentBoard) return;
    const pos = screenToCanvas(e.clientX, e.clientY);

    if (isPanning) {
      const dx = e.clientX - lastPanX;
      const dy = e.clientY - lastPanY;
      panX += dx;
      panY += dy;
      lastPanX = e.clientX;
      lastPanY = e.clientY;
      redrawCanvas();
      return;
    }

    if (dragData && selectedElementId) {
      const slide = getCurrentSlide();
      const el = slide.elements.find(x => x.id === selectedElementId);
      if (el) {
        const dx = pos.x - dragData.startX;
        const dy = pos.y - dragData.startY;
        el.x = dragData.origX + dx;
        el.y = dragData.origY + dy;
        redrawCanvas();
      }
      return;
    }

    if (!isDrawing) return;

    const slide = getCurrentSlide();
    const el = slide.elements[slide.elements.length - 1];

    if (tool === 'pen' || tool === 'highlighter') {
      if (el.type === 'path' && el.points) {
        // Simplify: only add point if distance > threshold
        const last = el.points[el.points.length - 1];
        const dist = Math.hypot(pos.x - last.x, pos.y - last.y);
        if (dist > 2) {
          el.points.push({ x: pos.x, y: pos.y });
        }
      }
    } else if (tool === 'rect' || tool === 'ellipse') {
      el.width = pos.x - startX;
      el.height = pos.y - startY;
    } else if (tool === 'line' || tool === 'arrow') {
      if (el.points && el.points.length >= 2) {
        el.points[1] = { x: pos.x, y: pos.y };
      }
    }
    redrawCanvas();
  }

  function onPointerUp(e: PointerEvent): void {
    if (!canvas || !currentBoard) return;
    try { canvas.releasePointerCapture(e.pointerId); } catch {}

    isPanning = false;
    isDrawing = false;
    canvas.style.cursor = 'crosshair';

    if (dragData) {
      dragData = null;
      saveBoards(boards);
    }
  }

  function onWheel(e: WheelEvent): void {
    if (!canvas) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // Zoom
      const rect = canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
      const newScale = Math.max(0.25, Math.min(3, scale * zoomFactor));

      // Zoom towards mouse position
      panX = mouseX - (mouseX - panX) * (newScale / scale);
      panY = mouseY - (mouseY - panY) * (newScale / scale);
      scale = newScale;

      redrawCanvas();
      updateZoomUI();
    } else {
      // Pan
      panX -= e.deltaX;
      panY -= e.deltaY;
      redrawCanvas();
    }
  }

  function onDoubleClick(e: MouseEvent): void {
    if (!canvas || !currentBoard) return;
    if (tool !== 'select') return;
    const pos = screenToCanvas(e.clientX, e.clientY);
    const slide = getCurrentSlide();
    const hit = findClickedElement(slide.elements, pos.x, pos.y);
    if (hit && (hit.type === 'text' || hit.type === 'sticky')) {
      editTextElement(hit);
    }
  }

  async function editTextElement(el: BoardElement): Promise<void> {
    const { openDialog } = await import('../../ui/kit.js');
    const d = openDialog('Edit text', { wide: true });
    const textarea = document.createElement('textarea');
    textarea.className = 'w-full h-64 input font-mono text-sm';
    textarea.spellcheck = true;
    textarea.value = el.text || '';
    d.body.appendChild(textarea);
    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn-primary';
    saveBtn.textContent = 'Save';
    d.body.appendChild(saveBtn);
    textarea.focus();

    saveBtn.addEventListener('click', () => {
      pushUndo();
      el.text = textarea.value;
      const slide = getCurrentSlide();
      setCurrentSlide(slide);
      d.close();
    });
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    // Tool shortcuts
    const toolMap: Record<string, ToolType> = { v: 'select', p: 'pen', h: 'highlighter', e: 'eraser', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', t: 'text', s: 'sticky', i: 'image' };
    if (toolMap[e.key.toLowerCase()] && !e.ctrlKey && !e.metaKey && !e.altKey) {
      tool = toolMap[e.key.toLowerCase()];
      render();
      return;
    }

    // Undo/Redo
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      if (e.shiftKey) {
        // Redo
        const slide = getCurrentSlide();
        const redone = undoStack!.redo(slide);
        if (redone) { setCurrentSlide(redone); updateUndoRedoUI(); }
      } else {
        // Undo
        const slide = getCurrentSlide();
        const undone = undoStack!.undo(slide);
        if (undone) { setCurrentSlide(undone); updateUndoRedoUI(); }
      }
      e.preventDefault();
    }

    // Delete selected
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElementId) {
      pushUndo();
      const slide = getCurrentSlide();
      slide.elements = slide.elements.filter(el => el.id !== selectedElementId);
      selectedElementId = null;
      setCurrentSlide(slide);
    }

    // Escape to deselect
    if (e.key === 'Escape') {
      selectedElementId = null;
      redrawCanvas();
    }
  }

  async function onPaste(e: ClipboardEvent): Promise<void> {
    if (!currentBoard) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          const blobId = await media.save(blob);
          const pos = { x: -panX / scale + 100, y: -panY / scale + 100 };
          pushUndo();
          const slide = getCurrentSlide();
          slide.elements.push({ id: uid('el'), type: 'image', x: pos.x, y: pos.y, width: 300, height: 200, blobId });
          setCurrentSlide(slide);
        }
      }
    }
  }

  async function onDrop(e: DragEvent): Promise<void> {
    e.preventDefault();
    canvas!.classList.remove('ring-2 ring-[var(--color-accent)]');
    if (!currentBoard) return;
    const files = Array.from(e.dataTransfer?.files ?? []);
    for (const file of files) {
      if (file.type.startsWith('image/')) {
        const blobId = await media.save(file);
        const pos = screenToCanvas(e.clientX, e.clientY);
        pushUndo();
        const slide = getCurrentSlide();
        slide.elements.push({ id: uid('el'), type: 'image', x: pos.x, y: pos.y, width: 300, height: 200, blobId });
        setCurrentSlide(slide);
      }
    }
  }

  function exportPNG(allFrames: boolean): void {
    if (!currentBoard || !canvas) return;
    const cv = canvas;
    if (allFrames) {
      currentBoard.slides.forEach((_, i) => {
        const exportCanvas = document.createElement('canvas');
        const ctx = exportCanvas.getContext('2d')!;
        const dpr = window.devicePixelRatio || 1;
        exportCanvas.width = cv.width;
        exportCanvas.height = cv.height;
        ctx.scale(dpr, dpr);

        // Temporarily set slide
        const prevSlide = currentBoard!.currentSlideIndex;
        currentBoard!.currentSlideIndex = i;
        const currentSlide = getCurrentSlide();

        drawBackground(ctx, currentSlide.background, cv.width / dpr, cv.height / dpr, 1);
        ctx.translate(panX, panY);
        ctx.scale(scale, scale);
        currentSlide.elements.forEach(el => drawElement(ctx, el, 1, false));

        exportCanvas.toBlob(blob => {
          if (blob) {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${currentBoard!.title.replace(/[^a-z0-9]/gi, '_')}_slide${i + 1}.png`;
            a.click();
            URL.revokeObjectURL(a.href);
          }
        });
        currentBoard!.currentSlideIndex = prevSlide;
      });
      return;
    }

    const slide = getCurrentSlide();
    const exportCanvas = document.createElement('canvas');
    const ctx = exportCanvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    exportCanvas.width = rect.width * dpr;
    exportCanvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    drawBackground(ctx, slide.background, rect.width, rect.height, 1);
    ctx.translate(panX, panY);
    ctx.scale(scale, scale);
    slide.elements.forEach(el => drawElement(ctx, el, 1, false));

    exportCanvas.toBlob(blob => {
      if (blob) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${currentBoard!.title.replace(/[^a-z0-9]/gi, '_')}.png`;
        a.click();
        URL.revokeObjectURL(a.href);
      }
    });
  }

  init();
  return root;
}
