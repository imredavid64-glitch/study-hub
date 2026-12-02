import type { QuizQuestion, Flashcard } from '../core/types.js';

const STORAGE_PREFIX = 'studyhub_questions_';
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days

// Open Trivia DB category IDs mapped to Study Hub subjects
const CATEGORY_MAP: Record<string, number> = {
  'Computer Science': 18,
  'Mathematics': 19,
  'Science': 17,
  'History': 23,
  'Geography': 22,
  'Art': 25,
  'Music': 12,
  'Literature': 10,
  'Film': 11,
  'Television': 14,
  'Video Games': 15,
  'Board Games': 16,
  'Gadgets': 30,
  'Comics': 29,
  'Mythology': 20,
  'Sports': 21,
  'Politics': 24,
  'Celebrities': 26,
  'Animals': 27,
  'Vehicles': 28,
};

// Open Trivia DB difficulty mapping
const DIFFICULTY_MAP: Record<string, 'easy' | 'medium' | 'hard'> = {
  easy: 'easy',
  medium: 'medium',
  hard: 'hard',
};

export interface QuestionBankOptions {
  subject: string;
  topic?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  limit?: number;
  forceRefresh?: boolean;
}

export interface CachedQuestionBank {
  fetchedAt: number;
  questions: QuizQuestion[];
  subject: string;
  topic?: string;
}

export class QuestionBankService {
  private cache: Map<string, CachedQuestionBank> = new Map();

  constructor() {
    this.loadCacheFromStorage();
  }

  private loadCacheFromStorage(): void {
    try {
      const keys = Object.keys(localStorage).filter(k => k.startsWith(STORAGE_PREFIX));
      keys.forEach(key => {
        try {
          const raw = localStorage.getItem(key);
          if (!raw) return;
          const data: CachedQuestionBank = JSON.parse(raw);
          const cacheKey = key.slice(STORAGE_PREFIX.length);
          this.cache.set(cacheKey, data);
        } catch {
          // ignore corrupt cache entries
        }
      });
    } catch {
      // localStorage may be unavailable in some environments
    }
  }

  private saveToStorage(cacheKey: string, data: CachedQuestionBank): void {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${cacheKey}`, JSON.stringify(data));
    } catch {
      // ignore storage failures
    }
  }

  private cacheKey(subject: string, difficulty?: string): string {
    return `${subject.toLowerCase()}|${(difficulty || '').toLowerCase()}`;
  }

  private isExpired(entry: CachedQuestionBank): boolean {
    return Date.now() - entry.fetchedAt > CACHE_TTL;
  }

  // --- Public API ---

  async getQuestions(options: QuestionBankOptions): Promise<QuizQuestion[]> {
    const { subject, difficulty, limit = 20, forceRefresh = false } = options;
    const key = this.cacheKey(subject, difficulty);

    // Return cached if fresh and not forcing refresh
    const cached = this.cache.get(key);
    if (cached && !forceRefresh && !this.isExpired(cached)) {
      return cached.questions.slice(0, limit);
    }

    // Try API first
    let questions: QuizQuestion[] = [];
    try {
      questions = await this.fetchFromOpenTDB(subject, difficulty, limit);
    } catch {
      // fall back to cache (even expired) or built-in starter questions
    }

    if (questions.length === 0) {
      questions = this.getBuiltInStarterQuestions(subject, difficulty, limit);
    }

    // Normalize and store
    const normalized = questions.map(q => this.normalizeQuestion(q, subject));
    const entry: CachedQuestionBank = {
      fetchedAt: Date.now(),
      questions: normalized,
      subject,
    };
    this.cache.set(key, entry);
    this.saveToStorage(key, entry);

    return normalized.slice(0, limit);
  }

  async importQuestionsToFlashcards(
    subject: string,
    difficulty: 'easy' | 'medium' | 'hard' = 'medium',
    limit = 10,
    deckId?: string
  ): Promise<Flashcard[]> {
    const questions = await this.getQuestions({ subject, difficulty, limit });
    return questions.map(q => ({
      id: 'card-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      userId: 'local-user',
      deckId: deckId || '',
      type: 'basic' as const,
      question: q.question,
      answer: typeof q.correctAnswer === 'string' ? q.correctAnswer : JSON.stringify(q.correctAnswer),
      subject,
      tags: [subject, difficulty],
      ease: 2.5,
      interval: 1,
      repetitions: 0,
      dueDate: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }));
  }

  async clearCache(subject?: string): Promise<void> {
    if (subject) {
      const prefix = `${STORAGE_PREFIX}${subject.toLowerCase()}|`;
      const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix));
      keys.forEach(k => localStorage.removeItem(k));
      const cacheKeys = Array.from(this.cache.keys()).filter(k => k.startsWith(subject.toLowerCase() + '|'));
      cacheKeys.forEach(k => this.cache.delete(k));
    } else {
      const keys = Object.keys(localStorage).filter(k => k.startsWith(STORAGE_PREFIX));
      keys.forEach(k => localStorage.removeItem(k));
      this.cache.clear();
    }
  }

  getCacheStats(): { totalEntries: number; subjects: string[]; totalQuestions: number } {
    const subjects = new Set<string>();
    let totalQuestions = 0;
    this.cache.forEach((entry, key) => {
      const subject = key.split('|')[0];
      subjects.add(subject);
      totalQuestions += entry.questions.length;
    });
    return {
      totalEntries: this.cache.size,
      subjects: Array.from(subjects),
      totalQuestions,
    };
  }

  // --- Private: API fetching ---

  private async fetchFromOpenTDB(
    subject: string,
    difficulty?: string,
    limit = 20
  ): Promise<QuizQuestion[]> {
    const categoryId = CATEGORY_MAP[subject];
    if (!categoryId) return [];

    const params = new URLSearchParams({
      amount: String(Math.min(limit, 50)),
      category: String(categoryId),
      type: 'multiple',
    });
    if (difficulty) params.set('difficulty', difficulty);

    const url = `https://opentdb.com/api.php?${params.toString()}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      clearTimeout(timeout);

      if (data.response_code !== 0 || !data.results) return [];

      return data.results.map((item: any) => ({
        question: this.decodeHtml(item.question),
        correctAnswer: this.decodeHtml(item.correct_answer),
        options: item.incorrect_answers.map((a: string) => this.decodeHtml(a)),
        category: item.category,
        difficulty: item.difficulty,
        type: item.type,
      }));
    } finally {
      clearTimeout(timeout);
    }
  }

  // --- Private: built-in starter questions (offline fallback) ---

  private getBuiltInStarterQuestions(
    subject: string,
    difficulty: 'easy' | 'medium' | 'hard' = 'medium',
    limit = 20
  ): QuizQuestion[] {
    const banks: Record<string, QuizQuestion[]> = {
      'Mathematics': [
        {
          id: 'qb-math-01',
          question: 'What is the derivative of x²?',
          type: 'multiple',
          options: ['x', '2x²', 'x²/2'],
          correctAnswer: '2x',
          subject: 'Mathematics',
          topic: 'Calculus',
          difficulty: 'easy',
        },
        {
          id: 'qb-math-02',
          question: 'What is the integral of 2x dx?',
          type: 'multiple',
          options: ['2x + C', 'x + C', '2x² + C'],
          correctAnswer: 'x² + C',
          subject: 'Mathematics',
          topic: 'Calculus',
          difficulty: 'easy',
        },
        {
          id: 'qb-math-03',
          question: 'What is the Pythagorean theorem?',
          type: 'multiple',
          options: ['a + b = c', 'a² + b = c²', 'a² - b² = c²'],
          correctAnswer: 'a² + b² = c²',
          subject: 'Mathematics',
          topic: 'Geometry',
          difficulty: 'easy',
        },
        {
          id: 'qb-math-04',
          question: 'What is sin(90°)?',
          type: 'multiple',
          options: ['0', '0.5', '-1'],
          correctAnswer: '1',
          subject: 'Mathematics',
          topic: 'Trigonometry',
          difficulty: 'easy',
        },
        {
          id: 'qb-math-05',
          question: 'What is the area of a circle with radius r?',
          type: 'multiple',
          options: ['2πr', 'πr', '2πr²'],
          correctAnswer: 'πr²',
          subject: 'Mathematics',
          topic: 'Geometry',
          difficulty: 'easy',
        },
      ],
      'Physics': [
        {
          id: 'qb-phys-01',
          question: "What is Newton's first law of motion?",
          type: 'multiple',
          options: ['Force equals mass times acceleration', 'For every action there is an equal and opposite reaction', 'Objects fall at 9.8 m/s²'],
          correctAnswer: 'An object at rest stays at rest unless acted upon by a force',
          subject: 'Physics',
          topic: 'Mechanics',
          difficulty: 'easy',
        },
        {
          id: 'qb-phys-02',
          question: 'What is the speed of light in vacuum?',
          type: 'multiple',
          options: ['150,000,000 m/s', '300,000 km/h', '1,000,000 m/s'],
          correctAnswer: '299,792,458 m/s',
          subject: 'Physics',
          topic: 'Optics',
          difficulty: 'medium',
        },
        {
          id: 'qb-phys-03',
          question: "What is E=mc²?",
          type: 'multiple',
          options: ['Energy equals mass divided by speed of light', 'Energy equals mass times speed of light', 'Energy equals mass plus speed of light'],
          correctAnswer: 'Energy equals mass times the speed of light squared',
          subject: 'Physics',
          topic: 'Relativity',
          difficulty: 'hard',
        },
      ],
      'Chemistry': [
        {
          id: 'qb-chem-01',
          question: 'What is the chemical symbol for gold?',
          type: 'multiple',
          options: ['Ag', 'Fe', 'Cu'],
          correctAnswer: 'Au',
          subject: 'Chemistry',
          topic: 'Elements',
          difficulty: 'easy',
        },
        {
          id: 'qb-chem-02',
          question: 'What is the atomic number of carbon?',
          type: 'multiple',
          options: ['4', '8', '12'],
          correctAnswer: '6',
          subject: 'Chemistry',
          topic: 'Elements',
          difficulty: 'easy',
        },
      ],
      'Biology': [
        {
          id: 'qb-bio-01',
          question: 'What is the powerhouse of the cell?',
          type: 'multiple',
          options: ['Nucleus', 'Ribosome', 'Golgi apparatus'],
          correctAnswer: 'Mitochondria',
          subject: 'Biology',
          topic: 'Cell Biology',
          difficulty: 'easy',
        },
        {
          id: 'qb-bio-02',
          question: 'What is DNA short for?',
          type: 'multiple',
          options: ['Ribonucleic acid', 'Deoxyribose nucleic acid', 'Dinucleic acid'],
          correctAnswer: 'Deoxyribonucleic acid',
          subject: 'Biology',
          topic: 'Genetics',
          difficulty: 'medium',
        },
      ],
      'Computer Science': [
        {
          id: 'qb-cs-01',
          question: 'What does HTML stand for?',
          type: 'multiple',
          options: ['HighText Machine Language', 'HyperTabular Markup Language', 'HyperText Marking Language'],
          correctAnswer: 'HyperText Markup Language',
          subject: 'Computer Science',
          topic: 'Web Development',
          difficulty: 'easy',
        },
        {
          id: 'qb-cs-02',
          question: 'What is the time complexity of binary search?',
          type: 'multiple',
          options: ['O(n)', 'O(n²)', 'O(1)'],
          correctAnswer: 'O(log n)',
          subject: 'Computer Science',
          topic: 'Algorithms',
          difficulty: 'medium',
        },
      ],
      'History': [
        {
          id: 'qb-hist-01',
          question: 'In what year did World War II end?',
          type: 'multiple',
          options: ['1918', '1939', '1950'],
          correctAnswer: '1945',
          subject: 'History',
          topic: '20th Century',
          difficulty: 'easy',
        },
      ],
      'Literature': [
        {
          id: 'qb-lit-01',
          question: 'Who wrote Romeo and Juliet?',
          type: 'multiple',
          options: ['Charles Dickens', 'Jane Austen', 'Mark Twain'],
          correctAnswer: 'William Shakespeare',
          subject: 'Literature',
          topic: 'Drama',
          difficulty: 'easy',
        },
      ],
    };

    let bank = banks[subject] || [];
    if (difficulty) {
      bank = bank.filter(q => q.difficulty === difficulty);
    }
    return bank.slice(0, limit);
  }

  // --- Private: normalization ---

  private normalizeQuestion(item: any, subject: string): QuizQuestion {
    if (item.id && item.question && item.type) {
      // Already in our format (from built-in)
      return {
        id: item.id,
        question: item.question,
        type: item.type,
        options: item.options,
        correctAnswer: item.correctAnswer,
        explanation: item.explanation,
        subject,
        topic: item.topic || subject,
        difficulty: item.difficulty || 'medium',
      };
    }

    // From Open Trivia DB
    const correct = this.decodeHtml(item.correct_answer);
    const incorrect = (item.incorrect_answers || []).map((a: string) => this.decodeHtml(a));
    const options = this.shuffle([correct, ...incorrect]);
    const correctIndex = options.indexOf(correct);

    return {
      id: `opentdb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      question: this.decodeHtml(item.question),
      type: 'multiple',
      options,
      correctAnswer: correctIndex,
      explanation: undefined,
      subject,
      topic: item.category || subject,
      difficulty: DIFFICULTY_MAP[item.difficulty] || 'medium',
    };
  }

  private decodeHtml(text: string): string {
    const txt = document.createElement('textarea');
    txt.innerHTML = text;
    return txt.value;
  }

  private shuffle<T>(array: T[]): T[] {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
}

export const questionBank = new QuestionBankService();
