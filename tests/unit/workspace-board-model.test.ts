import { describe, it, expect } from 'vitest';
import {
  createBoard,
  createSlide,
  hitTestElement,
  findClickedElement,
  UndoStack,
  type BoardElement,
} from '../../src/features/workspace/board-model';

describe('board-model', () => {
  it('creates board and slide correctly', () => {
    const board = createBoard('Physics Notes');
    expect(board.title).toBe('Physics Notes');
    expect(board.slides.length).toBe(1);
    expect(board.currentSlideIndex).toBe(0);
    expect(board.slides[0].background).toBe('grid');
  });

  it('hit tests rectangle elements', () => {
    const rect: BoardElement = {
      id: 'r1',
      type: 'rect',
      x: 10,
      y: 10,
      width: 100,
      height: 50,
    };
    expect(hitTestElement(rect, 50, 30)).toBe(true);
    expect(hitTestElement(rect, 5, 5)).toBe(false);
    expect(hitTestElement(rect, 120, 70)).toBe(false);
  });

  it('hit tests ellipse elements', () => {
    const ellipse: BoardElement = {
      id: 'e1',
      type: 'ellipse',
      x: 0,
      y: 0,
      width: 100,
      height: 60,
    };
    expect(hitTestElement(ellipse, 50, 30)).toBe(true);
    expect(hitTestElement(ellipse, 2, 2)).toBe(false);
  });

  it('finds top-most clicked element', () => {
    const el1: BoardElement = { id: '1', type: 'rect', x: 0, y: 0, width: 100, height: 100 };
    const el2: BoardElement = { id: '2', type: 'rect', x: 50, y: 50, width: 100, height: 100 };
    const found = findClickedElement([el1, el2], 60, 60);
    expect(found?.id).toBe('2');
  });

  describe('UndoStack', () => {
    it('tracks undo/redo state', () => {
      const stack = new UndoStack<any>();
      let state = { a: 1 };

      expect(stack.canUndo()).toBe(false);
      expect(stack.canRedo()).toBe(false);

      stack.push(state); // Save state 1
      state = { a: 2 }; // Mutate

      expect(stack.canUndo()).toBe(true);

      const undone = stack.undo(state); // Undo current state ({a: 2}), returns state 1 ({a: 1})
      expect(undone).toEqual({ a: 1 });
      expect(stack.canUndo()).toBe(false);
      expect(stack.canRedo()).toBe(true);

      const redone = stack.redo({ a: 1 });
      expect(redone).toEqual({ a: 2 });
    });
  });
});
