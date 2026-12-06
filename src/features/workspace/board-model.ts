export type BackgroundTemplate = 'blank' | 'grid' | 'dot' | 'lined' | 'cornell' | 'matrix';

export const BG_TEMPLATES: BackgroundTemplate[] = ['blank', 'grid', 'dot', 'lined', 'cornell', 'matrix'];

export type ToolType = 'select' | 'pen' | 'highlighter' | 'eraser' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'sticky' | 'image';

export interface Point {
  x: number;
  y: number;
  pressure?: number;
}

export interface BoardElement {
  id: string;
  type: 'path' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'sticky' | 'image';
  x: number;
  y: number;
  width?: number;
  height?: number;
  points?: Point[]; // For freehand paths, lines, arrows
  color?: string;
  fillColor?: string;
  lineWidth?: number;
  text?: string;
  fontSize?: number;
  blobId?: string; // For images
  opacity?: number;
}

export interface BoardSlide {
  id: string;
  background: BackgroundTemplate;
  elements: BoardElement[];
}

export interface BoardDoc {
  id: string;
  title: string;
  slides: BoardSlide[];
  currentSlideIndex: number;
  createdAt: number;
  updatedAt: number;
}

export function createSlide(background: BackgroundTemplate = 'blank'): BoardSlide {
  return {
    id: 'slide_' + Math.random().toString(36).slice(2, 8),
    background,
    elements: [],
  };
}

export function createBoard(title = 'Untitled Board'): BoardDoc {
  const now = Date.now();
  return {
    id: 'board_' + now.toString(36),
    title,
    slides: [createSlide('grid')],
    currentSlideIndex: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function hitTestElement(el: BoardElement, x: number, y: number): boolean {
  const tolerance = 8;
  switch (el.type) {
    case 'path':
    case 'line':
    case 'arrow': {
      if (!el.points || el.points.length === 0) return false;
      for (const p of el.points) {
        const absX = el.x + p.x;
        const absY = el.y + p.y;
        if (Math.hypot(absX - x, absY - y) <= Math.max(tolerance, (el.lineWidth || 2) + 4)) {
          return true;
        }
      }
      return false;
    }
    case 'rect':
    case 'sticky':
    case 'image': {
      const w = el.width || 100;
      const h = el.height || 100;
      return x >= el.x && x <= el.x + w && y >= el.y && y <= el.y + h;
    }
    case 'ellipse': {
      const rx = (el.width || 100) / 2;
      const ry = (el.height || 100) / 2;
      const cx = el.x + rx;
      const cy = el.y + ry;
      return ((x - cx) ** 2) / (rx ** 2) + ((y - cy) ** 2) / (ry ** 2) <= 1.2;
    }
    case 'text': {
      const w = el.width || Math.max(80, (el.text?.length || 5) * 8);
      const h = el.height || 30;
      return x >= el.x && x <= el.x + w && y >= el.y && y <= el.y + h;
    }
    default:
      return false;
  }
}

export function findClickedElement(elements: BoardElement[], x: number, y: number): BoardElement | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    if (hitTestElement(elements[i], x, y)) {
      return elements[i];
    }
  }
  return null;
}

export class UndoStack<T> {
  private undoList: T[] = [];
  private redoList: T[] = [];

  constructor(private maxStates = 30) {}

  push(currentState: T): void {
    this.undoList.push(JSON.parse(JSON.stringify(currentState)));
    if (this.undoList.length > this.maxStates) {
      this.undoList.shift();
    }
    this.redoList = [];
  }

  undo(currentState: T): T | null {
    if (this.undoList.length === 0) return null;
    const prev = this.undoList.pop()!;
    this.redoList.push(JSON.parse(JSON.stringify(currentState)));
    return prev;
  }

  redo(currentState: T): T | null {
    if (this.redoList.length === 0) return null;
    const next = this.redoList.pop()!;
    this.undoList.push(JSON.parse(JSON.stringify(currentState)));
    return next;
  }

  canUndo(): boolean {
    return this.undoList.length > 0;
  }

  canRedo(): boolean {
    return this.redoList.length > 0;
  }
}
