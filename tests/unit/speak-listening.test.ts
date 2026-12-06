import { describe, it, expect } from 'vitest';
import { buildListeningQuiz, gradeListeningAnswer, getAvailableListeningModes, getModeLabel, getModeDescription, type ListeningQuestion, type StudySet, type StudyItem } from '../../src/features/speak/listening.js';
import { newItem } from '../../src/core/library.js';

describe('speak listening', () => {
  const createTestSet = (): StudySet => ({
    id: 'test-set',
    title: 'Test Set',
    type: 'language',
    source: 'manual',
    createdAt: 0,
    updatedAt: 0,
    promptLang: 'en-US',
    answerLang: 'es-ES',
    items: [
      newItem({ prompt: 'Hola', answer: 'Hello' }),
      newItem({ prompt: 'Adiós', answer: 'Goodbye' }),
      newItem({ prompt: 'Gracias', answer: 'Thank you' }),
      newItem({ prompt: 'Por favor', answer: 'Please' }),
      newItem({ prompt: 'Sí', answer: 'Yes' }),
      newItem({ prompt: 'No', answer: 'No' }),
    ],
  });

  describe('buildListeningQuiz', () => {
    it('builds phrase-to-meaning questions', () => {
      const set = createTestSet();
      const questions = buildListeningQuiz(set, 'phrase-to-meaning', 3);

      expect(questions.length).toBe(3);
      expect(questions.every(q => q.mode === 'phrase-to-meaning')).toBe(true);
      expect(questions.every(q => q.options && q.options.length === 4)).toBe(true);
      expect(questions.every(q => typeof q.correctIndex === 'number')).toBe(true);
      // Audio should be in target language (Spanish)
      expect(questions.every(q => q.audioLang === 'es-ES')).toBe(true);
    });

    it('builds meaning-to-phrase questions', () => {
      const set = createTestSet();
      const questions = buildListeningQuiz(set, 'meaning-to-phrase', 3);

      expect(questions.length).toBe(3);
      expect(questions.every(q => q.mode === 'meaning-to-phrase')).toBe(true);
      expect(questions.every(q => q.options && q.options.length === 4)).toBe(true);
      // Audio should be in prompt language (English)
      expect(questions.every(q => q.audioLang === 'en-US')).toBe(true);
    });

    it('builds spelling-bee questions', () => {
      const set = createTestSet();
      const questions = buildListeningQuiz(set, 'spelling-bee', 3);

      expect(questions.length).toBe(3);
      expect(questions.every(q => q.mode === 'spelling-bee')).toBe(true);
      expect(questions.every(q => !q.options)).toBe(true);
      expect(questions.every(q => typeof q.correctAnswer === 'string')).toBe(true);
    });

    it('limits questions to requested count', () => {
      const set = createTestSet();
      const questions = buildListeningQuiz(set, 'phrase-to-meaning', 2);
      expect(questions.length).toBe(2);
    });

    it('does not exceed available items', () => {
      const set = createTestSet();
      const questions = buildListeningQuiz(set, 'phrase-to-meaning', 20);
      expect(questions.length).toBe(6); // only 6 items in set
    });
  });

  describe('gradeListeningAnswer', () => {
    it('grades spelling bee correct', () => {
      const question: ListeningQuestion = {
        id: 'test-1',
        mode: 'spelling-bee',
        audioText: 'Hola',
        audioLang: 'es-ES',
        correctAnswer: 'Hola',
        item: newItem({ prompt: 'Hola', answer: 'Hello' }),
      };

      const result = gradeListeningAnswer(question, 'Hola');
      expect(result.correct).toBe(true);
      expect(result.score).toBe(100);
    });

    it('grades spelling bee incorrect', () => {
      const question: ListeningQuestion = {
        id: 'test-1',
        mode: 'spelling-bee',
        audioText: 'Hola',
        audioLang: 'es-ES',
        correctAnswer: 'Hola',
        item: newItem({ prompt: 'Hola', answer: 'Hello' }),
      };

      const result = gradeListeningAnswer(question, 'Ola');
      expect(result.correct).toBe(false);
      expect(result.score).toBe(0);
    });

    it('grades multiple choice correct', () => {
      const question: ListeningQuestion = {
        id: 'test-1',
        mode: 'phrase-to-meaning',
        audioText: 'Hola',
        audioLang: 'es-ES',
        correctAnswer: 'Hello',
        options: ['Hello', 'Goodbye', 'Thank you', 'Please'],
        correctIndex: 0,
        item: newItem({ prompt: 'Hola', answer: 'Hello' }),
      };

      const result = gradeListeningAnswer(question, 0);
      expect(result.correct).toBe(true);
      expect(result.score).toBe(100);
    });

    it('grades multiple choice incorrect', () => {
      const question: ListeningQuestion = {
        id: 'test-1',
        mode: 'phrase-to-meaning',
        audioText: 'Hola',
        audioLang: 'es-ES',
        correctAnswer: 'Hello',
        options: ['Hello', 'Goodbye', 'Thank you', 'Please'],
        correctIndex: 0,
        item: newItem({ prompt: 'Hola', answer: 'Hello' }),
      };

      const result = gradeListeningAnswer(question, 1);
      expect(result.correct).toBe(false);
      expect(result.score).toBe(0);
    });
  });

  describe('getAvailableListeningModes', () => {
    it('returns all modes for language sets', () => {
      const set = createTestSet();
      const modes = getAvailableListeningModes(set);
      expect(modes).toContain('phrase-to-meaning');
      expect(modes).toContain('meaning-to-phrase');
      expect(modes).toContain('spelling-bee');
    });

    it('excludes spelling-bee for non-language sets', () => {
      const set: StudySet = {
        ...createTestSet(),
        type: 'facts',
      };
      const modes = getAvailableListeningModes(set);
      expect(modes).toContain('phrase-to-meaning');
      expect(modes).toContain('meaning-to-phrase');
      expect(modes).not.toContain('spelling-bee');
    });
  });

  describe('getModeLabel', () => {
    it('returns correct labels', () => {
      expect(getModeLabel('phrase-to-meaning')).toBe('Hear phrase → Pick meaning');
      expect(getModeLabel('meaning-to-phrase')).toBe('Hear meaning → Pick phrase');
      expect(getModeLabel('spelling-bee')).toBe('Hear word → Spell it');
    });
  });

  describe('getModeDescription', () => {
    it('returns correct descriptions', () => {
      expect(getModeDescription('phrase-to-meaning')).toContain('target language');
      expect(getModeDescription('meaning-to-phrase')).toContain('your language');
      expect(getModeDescription('spelling-bee')).toContain('type it out');
    });
  });
});