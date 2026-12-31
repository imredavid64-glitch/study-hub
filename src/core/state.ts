import type {
  AppState, UserProfile, UserSettings, UserModel, Goal, Task,
  StudySession, Note, Deck, Flashcard, CalibrationEntry, Group, SharedSession,
  KnowledgeNode, WeaknessPrediction, Quiz, QuizAttempt, MockTest, RecallSession
} from './types.js';
import { STORAGE_KEYS, DEFAULT_SESSION_MINUTES, DEFAULT_BREAK_MINUTES, TabId, TABS } from './config.js';
import { eventBus, createEvent } from './events.js';

const DATA_VERSION = 2;

const DEFAULT_SETTINGS: UserSettings = {
  theme: 'teal',
  density: 'comfortable',
  darkMode: false,
  fontSize: 'md',
  reducedMotion: false,
  aiProvider: 'gemini',
  notificationsEnabled: true,
  soundEnabled: true,
  hapticsEnabled: true,
  sessionMinutes: DEFAULT_SESSION_MINUTES,
  breakMinutes: DEFAULT_BREAK_MINUTES,
  autoBreak: true,
  weeklyReport: true,
  dataSync: 'local',
  language: 'en',
  highContrast: false,
  dyslexiaFont: false,
  readingTint: 'none',
};

const DEFAULT_USER_MODEL: UserModel = {
  learningStyle: 'mixed',
  difficultyPreference: 'adaptive',
  sessionTargetMinutes: DEFAULT_SESSION_MINUTES,
  actualSessionLength: DEFAULT_SESSION_MINUTES,
  bestTimeOfDay: 'unknown',
  struggleTopics: [],
  strongTopics: [],
  engagementScore: 50,
  preferredModalities: { cards: 0.5, quiz: 0.5, recall: 0.3, mock: 0.2, tutor: 0.3 },
  lastUpdated: Date.now(),
};

const INITIAL_GOALS: Goal[] = [
  {
    id: 'goal-1',
    userId: 'local-user',
    title: 'Ace Calculus Midterm',
    subject: 'Mathematics',
    description: 'Master derivatives, limits, and integration applications.',
    deadline: Date.now() + 14 * 86400000,
    targetHours: 20,
    priority: 'high',
    status: 'active',
    progress: 45,
    milestones: [
      { id: 'm-1', goalId: 'goal-1', title: 'Finish Chapter 4 exercises', targetDate: Date.now() + 3 * 86400000, status: 'completed' },
      { id: 'm-2', goalId: 'goal-1', title: 'Complete Practice Exam A', targetDate: Date.now() + 8 * 86400000, status: 'in_progress' },
    ],
    createdAt: Date.now() - 3 * 86400000,
    updatedAt: Date.now(),
  },
  {
    id: 'goal-2',
    userId: 'local-user',
    title: 'Physics Mechanics Lab Report',
    subject: 'Physics',
    description: 'Complete data analysis and write-up for projectile motion.',
    deadline: Date.now() + 5 * 86400000,
    targetHours: 10,
    priority: 'medium',
    status: 'active',
    progress: 70,
    milestones: [],
    createdAt: Date.now() - 2 * 86400000,
    updatedAt: Date.now(),
  },
];

const INITIAL_TASKS: Task[] = [
  {
    id: 'task-1',
    userId: 'local-user',
    goalId: 'goal-1',
    title: 'Solve Chapter 4 Derivatives Problem Set',
    subject: 'Mathematics',
    description: 'Exercises 1 to 25 in Calculus textbook',
    dueDate: Date.now() + 86400000,
    estimatedMinutes: 45,
    status: 'todo',
    priority: 'high',
    tags: ['math', 'practice'],
    createdAt: Date.now() - 86400000,
    updatedAt: Date.now(),
  },
  {
    id: 'task-2',
    userId: 'local-user',
    goalId: 'goal-2',
    title: 'Analyze projectile trajectory data in Excel',
    subject: 'Physics',
    estimatedMinutes: 30,
    status: 'in_progress',
    priority: 'medium',
    tags: ['lab', 'physics'],
    createdAt: Date.now() - 2 * 86400000,
    updatedAt: Date.now(),
  },
  {
    id: 'task-3',
    userId: 'local-user',
    title: 'Review Organic Chemistry functional groups',
    subject: 'Chemistry',
    estimatedMinutes: 25,
    status: 'done',
    priority: 'low',
    tags: ['chemistry'],
    createdAt: Date.now() - 3 * 86400000,
    updatedAt: Date.now(),
  },
];

const INITIAL_SESSIONS: StudySession[] = [
  {
    id: 'session-1',
    userId: 'local-user',
    subject: 'Mathematics',
    topic: 'Derivatives',
    mode: 'cards',
    plannedMinutes: 25,
    actualMinutes: 25,
    quality: 8,
    startedAt: Date.now() - 86400000 * 2,
    endedAt: Date.now() - 86400000 * 2 + 25 * 60000,
    createdAt: Date.now() - 86400000 * 2,
  },
  {
    id: 'session-2',
    userId: 'local-user',
    subject: 'Physics',
    topic: 'Projectile Motion',
    mode: 'notes',
    plannedMinutes: 30,
    actualMinutes: 30,
    quality: 9,
    startedAt: Date.now() - 86400000,
    endedAt: Date.now() - 86400000 + 30 * 60000,
    createdAt: Date.now() - 86400000,
  },
];

const INITIAL_NOTES: Note[] = [
  {
    id: 'note-1',
    userId: 'local-user',
    title: 'Photosynthesis & Light Reactions',
    subject: 'Biology',
    style: 'cornell',
    content: {
      cornell: {
        cues: 'Where does it occur?\nWhat are the inputs?\nWhat is ATP Synthase?',
        notes: 'Photosynthesis occurs in chloroplasts.\nLight-dependent reactions occur in the thylakoid membrane.\nInputs: Light energy, H2O, NADP+, ADP.\nOutputs: O2, NADPH, ATP.',
        summary: 'Light reactions harvest solar energy to create ATP and NADPH for the Calvin cycle while generating O2 as a byproduct.',
      },
    },
    tags: ['biology', 'photosynthesis'],
    images: [],
    isFavorite: true,
    createdAt: Date.now() - 2 * 86400000,
    updatedAt: Date.now(),
  },
];

const INITIAL_DECKS: Deck[] = [
  {
    id: 'deck-1',
    userId: 'local-user',
    name: 'Calculus Derivatives & Integrals',
    subject: 'Mathematics',
    description: 'Essential derivative formulas and integration rules',
    cardCount: 3,
    dueCount: 2,
    createdAt: Date.now() - 3 * 86400000,
    updatedAt: Date.now(),
  },
];

const INITIAL_FLASHCARDS: Flashcard[] = [
  {
    id: 'card-1',
    userId: 'local-user',
    deckId: 'deck-1',
    type: 'basic',
    question: 'What is the derivative of sin(x)?',
    answer: 'cos(x)',
    subject: 'Mathematics',
    tags: ['calculus'],
    ease: 2.5,
    interval: 1,
    repetitions: 0,
    dueDate: Date.now(),
    createdAt: Date.now() - 3 * 86400000,
    updatedAt: Date.now(),
  },
  {
    id: 'card-2',
    userId: 'local-user',
    deckId: 'deck-1',
    type: 'basic',
    question: 'What is the integral of 1/x dx?',
    answer: 'ln|x| + C',
    subject: 'Mathematics',
    tags: ['calculus'],
    ease: 2.5,
    interval: 1,
    repetitions: 0,
    dueDate: Date.now(),
    createdAt: Date.now() - 3 * 86400000,
    updatedAt: Date.now(),
  },
  {
    id: 'card-3',
    userId: 'local-user',
    deckId: 'deck-1',
    type: 'basic',
    question: 'What is the Power Rule for differentiation?',
    answer: 'd/dx (x^n) = n * x^(n-1)',
    subject: 'Mathematics',
    tags: ['calculus'],
    ease: 2.5,
    interval: 2,
    repetitions: 1,
    dueDate: Date.now() + 86400000,
    createdAt: Date.now() - 3 * 86400000,
    updatedAt: Date.now(),
  },
];

class StateManager {
  private state: AppState = {
    user: null,
    settings: DEFAULT_SETTINGS,
    userModel: DEFAULT_USER_MODEL,
    goals: INITIAL_GOALS,
    tasks: INITIAL_TASKS,
    sessions: INITIAL_SESSIONS,
    notes: INITIAL_NOTES,
    decks: INITIAL_DECKS,
    flashcards: INITIAL_FLASHCARDS,
    quizzes: [],
    quizAttempts: [],
    recallSessions: [],
    mockTests: [],
    aiChats: [],
    confusionLogs: [],
    calibrationLog: [],
    currentTab: 'today',
    currentLearnMode: 'cards',
    currentNoteStyle: 'freeform',
    onboardingStep: 0,
    isOnline: navigator.onLine,
    syncStatus: 'offline',
    groups: [],
    groupMemberships: [],
    sharedSessions: [],
    knowledgeNodes: [],
    weaknessPredictions: [],
    virtualForest: null,
    studyDocuments: [],
    quizletSessions: [],
  };

  private listeners: Set<(_state: AppState) => void> = new Set();
  private persistenceTimer?: number;
  private undoStack: Array<() => void> = [];
  private redoStack: Array<() => void> = [];
  private batchDepth = 0;

  constructor() {
    this.loadFromStorage();
    this.setupOnlineListener();
    this.startPersistence();
    this.setupFlushOnHide();
  }

  /**
   * Read + parse one localStorage key. A corrupt value is copied to `<key>__corrupt` (so the next
   * persist() cannot destroy the only copy) and ignored; it must not stop the other keys from loading.
   */
  private readJson(key: string): unknown {
    let raw: string | null | undefined;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return undefined;
    }
    if (!raw) return undefined;
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.error(`Ignoring corrupt data in "${key}":`, error);
      this.writeKey(`${key}__corrupt`, raw);
      return undefined;
    }
  }

  private readList<T>(key: string, fallback: T[]): T[] {
    const value = this.readJson(key);
    return Array.isArray(value) ? (value as T[]) : fallback;
  }

  private readObject(key: string): Record<string, unknown> | undefined {
    const value = this.readJson(key);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  }

  /** localStorage.setItem that survives quota-exceeded / blocked storage. */
  private writeKey(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (error) {
      console.error(`Failed to persist "${key}":`, error);
      return false;
    }
  }

  private loadFromStorage(): void {
    try {
      const settings = this.readObject(STORAGE_KEYS.SETTINGS);
      if (settings) this.state.settings = { ...DEFAULT_SETTINGS, ...settings };

      const userModel = this.readObject(STORAGE_KEYS.USER_MODEL);
      if (userModel) this.state.userModel = { ...DEFAULT_USER_MODEL, ...userModel };

      const user = this.readObject(STORAGE_KEYS.USER);
      if (user && typeof user.id === 'string') this.state.user = user as unknown as UserProfile;

      this.state.goals = this.readList(STORAGE_KEYS.GOALS, this.state.goals);
      this.state.tasks = this.readList(STORAGE_KEYS.TASKS, this.state.tasks);
      this.state.sessions = this.readList(STORAGE_KEYS.SESSIONS, this.state.sessions);
      this.state.notes = this.readList(STORAGE_KEYS.NOTES, this.state.notes);
      this.state.decks = this.readList(STORAGE_KEYS.DECKS, this.state.decks);
      this.state.flashcards = this.readList(STORAGE_KEYS.FLASHCARDS, this.state.flashcards);
      this.state.calibrationLog = this.readList(STORAGE_KEYS.CALIBRATION, this.state.calibrationLog);

      const lastTab = localStorage.getItem(STORAGE_KEYS.LAST_TAB);
      if (lastTab && this.isValidTab(lastTab)) {
        this.state.currentTab = lastTab as TabId;
      }

      const onboardingComplete = localStorage.getItem(STORAGE_KEYS.ONBOARDING_COMPLETE);
      if (onboardingComplete === 'true') {
        this.state.onboardingStep = 3;
        if (!this.state.user) {
          this.state.user = {
            id: 'local-user',
            name: 'Alex Student',
            major: 'Computer Science',
            weeklyTargetHours: 20,
            targetGpa: 3.8,
            subjects: ['Mathematics', 'Physics', 'Biology', 'Computer Science'],
            interests: 'AI, Algorithms',
            learningStyle: 'mixed',
            difficulties: 'Integration techniques',
            goals: 'Maintain high GPA and master algorithms',
            xp: 150,
            currentStreak: 3,
            longestStreak: 7,
            totalStudyMinutes: 120,
            createdAt: Date.now() - 7 * 86400000,
            updatedAt: Date.now(),
          };
        }
      }
    } catch (error) {
      console.error('Failed to load state from storage:', error);
    }
    this.applySettings();
  }

  private isValidTab(tab: string): tab is TabId {
    return TABS.some(t => t.id === tab);
  }

  private setupOnlineListener(): void {
    window.addEventListener('online', () => {
      this.state.isOnline = true;
      this.notify();
    });
    window.addEventListener('offline', () => {
      this.state.isOnline = false;
      this.state.syncStatus = 'offline';
      this.notify();
    });
  }

  /** The 5s timer alone loses edits made just before a tab is closed or backgrounded (mobile). */
  private setupFlushOnHide(): void {
    window.addEventListener('pagehide', () => this.persist());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.persist();
    });
  }

  private startPersistence(): void {
    this.persistenceTimer = window.setInterval(() => {
      this.persist();
    }, 5000);
  }

  /**
   * Writes every key independently so one that hits the quota cannot stop the rest.
   * Returns false if any write failed.
   */
  public persist(): boolean {
    const entries: Array<[string, () => string | null]> = [
      [STORAGE_KEYS.SETTINGS, () => JSON.stringify(this.state.settings)],
      [STORAGE_KEYS.USER_MODEL, () => (this.state.userModel ? JSON.stringify(this.state.userModel) : null)],
      [STORAGE_KEYS.USER, () => (this.state.user ? JSON.stringify(this.state.user) : null)],
      [STORAGE_KEYS.GOALS, () => JSON.stringify(this.state.goals)],
      [STORAGE_KEYS.TASKS, () => JSON.stringify(this.state.tasks)],
      [STORAGE_KEYS.SESSIONS, () => JSON.stringify(this.state.sessions)],
      [STORAGE_KEYS.NOTES, () => JSON.stringify(this.state.notes)],
      [STORAGE_KEYS.DECKS, () => JSON.stringify(this.state.decks)],
      [STORAGE_KEYS.FLASHCARDS, () => JSON.stringify(this.state.flashcards)],
      [STORAGE_KEYS.CALIBRATION, () => JSON.stringify(this.state.calibrationLog)],
      [STORAGE_KEYS.LAST_TAB, () => this.state.currentTab],
      [STORAGE_KEYS.ONBOARDING_COMPLETE, () => (this.state.onboardingStep >= 3 ? 'true' : null)],
    ];
    let ok = true;
    for (const [key, serialize] of entries) {
      try {
        const value = serialize();
        if (value !== null && !this.writeKey(key, value)) ok = false;
      } catch (error) {
        console.error(`Failed to serialize "${key}":`, error);
        ok = false;
      }
    }
    return ok;
  }

  private applySettings(): void {
    const root = document.documentElement;
    root.setAttribute('data-theme', this.state.settings.theme);
    root.setAttribute('data-density', this.state.settings.density);
    root.setAttribute('data-font-size', this.state.settings.fontSize);
    root.setAttribute('data-high-contrast', this.state.settings.highContrast ? 'true' : 'false');
    root.setAttribute('data-dyslexia-font', this.state.settings.dyslexiaFont ? 'true' : 'false');
    root.setAttribute('data-reading-tint', this.state.settings.readingTint);
    document.body.classList.toggle('dark', this.state.settings.darkMode);
    document.body.classList.toggle('reduced-motion', this.state.settings.reducedMotion);
  }

  private notify(): void {
    this.listeners.forEach(listener => {
      try {
        listener(this.getState());
      } catch (error) {
        console.error('State listener error:', error);
      }
    });
  }

  getState(): AppState {
    return { ...this.state };
  }

  subscribe(listener: (_state: AppState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setUser(user: UserProfile | null): void {
    this.state.user = user;
    this.persist();
    this.notify();
  }

  updateSettings(updates: Partial<UserSettings>): void {
    this.state.settings = { ...this.state.settings, ...updates };
    this.applySettings();
    this.notify();
  }

  updateUserModel(updates: Partial<UserModel>): void {
    if (!this.state.userModel) this.state.userModel = DEFAULT_USER_MODEL;
    this.state.userModel = { ...this.state.userModel, ...updates, lastUpdated: Date.now() };
    this.notify();
  }

  setCurrentTab(tab: TabId): void {
    this.state.currentTab = tab;
    this.writeKey(STORAGE_KEYS.LAST_TAB, tab);
    this.notify();
  }

  setCurrentLearnMode(mode: AppState['currentLearnMode']): void {
    this.state.currentLearnMode = mode;
    this.notify();
  }

  setCurrentNoteStyle(style: AppState['currentNoteStyle']): void {
    this.state.currentNoteStyle = style;
    this.notify();
  }

  setOnboardingStep(step: number): void {
    this.state.onboardingStep = step;
    if (step >= 3) {
      this.writeKey(STORAGE_KEYS.ONBOARDING_COMPLETE, 'true');
    }
    this.notify();
  }

  setSyncStatus(status: AppState['syncStatus']): void {
    this.state.syncStatus = status;
    if (status === 'synced') {
      this.state.lastSyncAt = Date.now();
    }
    this.notify();
  }

  // --- Batch updates ---
  batch<T>(fn: () => T): T {
    this.batchDepth++;
    try {
      const result = fn();
      if (this.batchDepth === 1) {
        this.persist();
        this.notify();
      }
      return result;
    } finally {
      this.batchDepth--;
    }
  }

  // --- Undo / Redo ---
  private recordUndo(snapshot: () => void): void {
    this.undoStack.push(snapshot);
    this.redoStack = [];
    if (this.undoStack.length > 100) this.undoStack.shift();
  }

  undo(): boolean {
    if (this.undoStack.length === 0) return false;
    const restore = this.undoStack.pop();
    const currentState = this.getState();
    const redoRestore = () => this.replaceState(currentState);
    this.redoStack.push(redoRestore);
    restore!();
    this.persist();
    this.notify();
    return true;
  }

  redo(): boolean {
    if (this.redoStack.length === 0) return false;
    const restore = this.redoStack.pop();
    const currentState = this.getState();
    const undoRestore = () => this.replaceState(currentState);
    this.undoStack.push(undoRestore);
    restore!();
    this.persist();
    this.notify();
    return true;
  }

  private replaceState(snapshot: AppState): void {
    this.state = snapshot;
    this.applySettings();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  // --- Data export / import ---
  exportData(): string {
    const data = {
      version: DATA_VERSION,
      exportedAt: Date.now(),
      user: this.state.user,
      settings: this.state.settings,
      userModel: this.state.userModel,
      goals: this.state.goals,
      tasks: this.state.tasks,
      sessions: this.state.sessions,
      notes: this.state.notes,
      decks: this.state.decks,
      flashcards: this.state.flashcards,
      quizzes: this.state.quizzes,
      quizAttempts: this.state.quizAttempts || [],
      recallSessions: this.state.recallSessions,
      mockTests: this.state.mockTests,
      aiChats: this.state.aiChats,
      confusionLogs: this.state.confusionLogs,
      calibrationLog: this.state.calibrationLog,
      groups: this.state.groups,
      groupMemberships: this.state.groupMemberships,
      sharedSessions: this.state.sharedSessions,
      knowledgeNodes: this.state.knowledgeNodes,
      weaknessPredictions: this.state.weaknessPredictions,
      virtualForest: this.state.virtualForest,
      studyDocuments: this.state.studyDocuments,
      quizletSessions: this.state.quizletSessions,
    };
    return JSON.stringify(data, null, 2);
  }

  importData(json: string): { success: boolean; error?: string } {
    try {
      const data = JSON.parse(json);
      if (!data || data.version !== DATA_VERSION) {
        return { success: false, error: 'Unsupported data version' };
      }

      const next: AppState = {
        user: data.user ?? null,
        settings: { ...DEFAULT_SETTINGS, ...data.settings },
        userModel: data.userModel ? { ...DEFAULT_USER_MODEL, ...data.userModel } : DEFAULT_USER_MODEL,
        goals: Array.isArray(data.goals) ? data.goals : [],
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
        sessions: Array.isArray(data.sessions) ? data.sessions : [],
        notes: Array.isArray(data.notes) ? data.notes : [],
        decks: Array.isArray(data.decks) ? data.decks : [],
        flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
        quizzes: Array.isArray(data.quizzes) ? data.quizzes : [],
        quizAttempts: Array.isArray(data.quizAttempts) ? data.quizAttempts : [],
        recallSessions: Array.isArray(data.recallSessions) ? data.recallSessions : [],
        mockTests: Array.isArray(data.mockTests) ? data.mockTests : [],
        aiChats: Array.isArray(data.aiChats) ? data.aiChats : [],
        confusionLogs: Array.isArray(data.confusionLogs) ? data.confusionLogs : [],
        calibrationLog: Array.isArray(data.calibrationLog) ? data.calibrationLog : [],
        currentTab: data.currentTab ?? 'today',
        currentLearnMode: data.currentLearnMode ?? 'cards',
        currentNoteStyle: data.currentNoteStyle ?? 'freeform',
        onboardingStep: data.onboardingStep ?? 0,
        isOnline: navigator.onLine,
        syncStatus: 'offline',
        groups: Array.isArray(data.groups) ? data.groups : [],
        groupMemberships: Array.isArray(data.groupMemberships) ? data.groupMemberships : [],
        sharedSessions: Array.isArray(data.sharedSessions) ? data.sharedSessions : [],
        knowledgeNodes: Array.isArray(data.knowledgeNodes) ? data.knowledgeNodes : [],
        weaknessPredictions: Array.isArray(data.weaknessPredictions) ? data.weaknessPredictions : [],
        virtualForest: data.virtualForest ?? null,
        studyDocuments: Array.isArray(data.studyDocuments) ? data.studyDocuments : [],
        quizletSessions: Array.isArray(data.quizletSessions) ? data.quizletSessions : [],
      };

      this.state = next;
      this.applySettings();
      this.persist();
      this.notify();
      eventBus.emit(createEvent('SETTINGS_CHANGED', { settings: next.settings }));
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Invalid import data' };
    }
  }

  // Action methods
  addGoal(goal: Omit<Goal, 'id' | 'createdAt' | 'updatedAt' | 'userId'>): Goal {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newGoal: Goal = {
      ...goal,
      id: 'goal-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.goals = [newGoal, ...this.state.goals];
    this.persist();
    this.notify();
    return newGoal;
  }

  updateGoal(id: string, updates: Partial<Goal>): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.goals = this.state.goals.map(g => g.id === id ? { ...g, ...updates, updatedAt: Date.now() } : g);
    this.persist();
    this.notify();
  }

  deleteGoal(id: string): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.goals = this.state.goals.filter(g => g.id !== id);
    this.persist();
    this.notify();
  }

  addTask(task: Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'userId'>): Task {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newTask: Task = {
      ...task,
      id: 'task-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.tasks = [newTask, ...this.state.tasks];
    this.persist();
    this.notify();
    return newTask;
  }

  updateTask(id: string, updates: Partial<Task>): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.tasks = this.state.tasks.map(t => {
      if (t.id === id) {
        const updated = { ...t, ...updates, updatedAt: Date.now() };
        if (updates.status === 'done' && t.status !== 'done') {
          updated.completedAt = Date.now();
          this.addXP(15);
        }
        return updated;
      }
      return t;
    });
    this.persist();
    this.notify();
  }

  deleteTask(id: string): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.tasks = this.state.tasks.filter(t => t.id !== id);
    this.persist();
    this.notify();
  }

  setState(updates: Partial<AppState>): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state = { ...this.state, ...updates };
    this.persist();
    this.notify();
  }

  addStudySession(session: Omit<StudySession, 'id' | 'createdAt' | 'userId'>): StudySession {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newSession: StudySession = {
      ...session,
      id: 'session-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      createdAt: Date.now(),
    };
    this.state.sessions = [newSession, ...this.state.sessions];
    if (this.state.user) {
      this.state.user.totalStudyMinutes += session.actualMinutes;
      this.addXP(Math.round(session.actualMinutes * 1.5));
    }
    this.persist();
    this.notify();
    return newSession;
  }

  getStudyStreak(): number {
    const sessions = this.state.sessions;
    if (sessions.length === 0) return 0;
    const dates = new Set(sessions.map(s => new Date(s.startedAt).toDateString()));
    let streak = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (let i = 0; i < 365; i++) {
      const checkDate = new Date(today);
      checkDate.setDate(checkDate.getDate() - i);
      const checkStr = checkDate.toDateString();
      if (dates.has(checkStr)) {
        streak++;
      } else {
        break;
      }
    }
    return streak;
  }

  addNote(note: Omit<Note, 'id' | 'createdAt' | 'updatedAt' | 'userId'>): Note {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newNote: Note = {
      ...note,
      id: 'note-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.notes = [newNote, ...this.state.notes];
    this.addXP(10);
    this.persist();
    this.notify();
    return newNote;
  }

  deleteNote(id: string): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.notes = this.state.notes.filter(n => n.id !== id);
    this.persist();
    this.notify();
  }

  addDeck(name: string, subject: string, description?: string): Deck {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const deck: Deck = {
      id: 'deck-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      name,
      subject,
      description,
      cardCount: 0,
      dueCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.decks = [deck, ...this.state.decks];
    this.persist();
    this.notify();
    return deck;
  }

  addFlashcard(card: Omit<Flashcard, 'id' | 'createdAt' | 'updatedAt' | 'userId' | 'ease' | 'interval' | 'repetitions' | 'dueDate'>): Flashcard {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newCard: Flashcard = {
      ...card,
      id: 'card-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      ease: 2.5,
      interval: 1,
      repetitions: 0,
      dueDate: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.flashcards = [newCard, ...this.state.flashcards];
    this.state.decks = this.state.decks.map(d => d.id === card.deckId ? { ...d, cardCount: d.cardCount + 1, dueCount: d.dueCount + 1 } : d);
    this.persist();
    this.notify();
    return newCard;
  }

  reviewFlashcard(cardId: string, rating: number): Flashcard | null {
    const card = this.state.flashcards.find(c => c.id === cardId);
    if (!card) return null;

    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));

    let { ease, interval, repetitions } = card;
    if (rating < 3) {
      repetitions = 0;
      interval = 1;
    } else {
      repetitions += 1;
      if (repetitions === 1) interval = 1;
      else if (repetitions === 2) interval = 6;
      else interval = Math.round(interval * ease);
    }

    ease = Math.max(1.3, ease + (0.1 - (5 - rating) * (0.08 + (5 - rating) * 0.02)));
    const dueDate = Date.now() + interval * 86400000;

    const updatedCard: Flashcard = {
      ...card,
      ease,
      interval,
      repetitions,
      dueDate,
      lastReviewed: Date.now(),
      updatedAt: Date.now(),
    };

    this.state.flashcards = this.state.flashcards.map(c => c.id === cardId ? updatedCard : c);
    this.addXP(rating >= 3 ? 15 : 5);
    this.persist();
    this.notify();
    return updatedCard;
  }

  addQuiz(quiz: Omit<Quiz, 'id' | 'createdAt' | 'userId'>): Quiz {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newQuiz: Quiz = {
      ...quiz,
      id: 'quiz-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      createdAt: Date.now(),
    };
    this.state.quizzes = [newQuiz, ...this.state.quizzes];
    this.persist();
    this.notify();
    return newQuiz;
  }

  addQuizAttempt(attempt: Omit<QuizAttempt, 'id'>): QuizAttempt {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newAttempt: QuizAttempt = {
      ...attempt,
      id: 'attempt-' + Date.now(),
    };
    this.state.quizAttempts = [...(this.state.quizAttempts || []), newAttempt];
    this.persist();
    this.notify();
    return newAttempt;
  }

  addMockTest(mock: Omit<MockTest, 'id' | 'createdAt' | 'updatedAt' | 'userId'>): MockTest {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newMock: MockTest = {
      ...mock,
      id: 'mock-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.mockTests = [newMock, ...this.state.mockTests];
    this.persist();
    this.notify();
    return newMock;
  }

  addRecallSession(session: Omit<RecallSession, 'id' | 'createdAt' | 'userId'>): RecallSession {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    const newSession: RecallSession = {
      ...session,
      id: 'recall-' + Date.now(),
      userId: this.state.user?.id || 'local-user',
      createdAt: Date.now(),
    };
    this.state.recallSessions = [newSession, ...this.state.recallSessions];
    this.persist();
    this.notify();
    return newSession;
  }

  getQuizzesBySubject(subject: string): Quiz[] {
    return this.state.quizzes.filter(q => q.subject === subject);
  }

  getQuizAttempts(subject?: string): QuizAttempt[] {
    const attempts = this.state.quizAttempts || [];
    return subject ? attempts.filter(a => a.subject === subject) : attempts;
  }

  logCalibration(source: 'flashcard' | 'quiz', confidence: number, correct: boolean): void {
    const entry: CalibrationEntry = {
      id: 'cal-' + Date.now(),
      source,
      confidence: Math.min(100, Math.max(0, confidence)),
      correct,
      timestamp: Date.now(),
    };
    this.state.calibrationLog = [...this.state.calibrationLog, entry].slice(-200);
    this.persist();
    this.notify();
  }

  getCalibrationStats(): { sampleSize: number; avgConfidence: number; accuracy: number; gap: number; label: string } {
    const log = this.state.calibrationLog;
    if (log.length === 0) {
      return { sampleSize: 0, avgConfidence: 0, accuracy: 0, gap: 0, label: 'No data yet' };
    }
    const avgConfidence = log.reduce((s, e) => s + e.confidence, 0) / log.length;
    const accuracy = (log.filter(e => e.correct).length / log.length) * 100;
    const gap = avgConfidence - accuracy;
    let label = 'Well calibrated';
    if (gap > 15) label = 'Overconfident';
    else if (gap > 5) label = 'Slightly overconfident';
    else if (gap < -15) label = 'Underconfident';
    else if (gap < -5) label = 'Slightly underconfident';
    return { sampleSize: log.length, avgConfidence, accuracy, gap, label };
  }

  addGroup(group: Group): Group {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.groups = [group, ...this.state.groups];
    this.state.groupMemberships = [
      ...this.state.groupMemberships,
      { id: 'membership-' + Date.now(), groupId: group.id, userId: group.ownerId, role: 'owner', joinedAt: Date.now() },
    ];
    this.persist();
    this.notify();
    return group;
  }

  joinGroup(groupId: string): void {
    const userId = this.state.user?.id || 'local-user';
    const groupIndex = this.state.groups.findIndex(g => g.id === groupId);
    if (groupIndex === -1) return;
    const group = this.state.groups[groupIndex];
    if (group.memberIds.includes(userId)) return;

    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));

    const updatedGroup = { ...group, memberIds: [...group.memberIds, userId] };
    const groups = [...this.state.groups];
    groups[groupIndex] = updatedGroup;

    this.state.groups = groups;
    this.state.groupMemberships = [
      ...this.state.groupMemberships,
      { id: 'membership-' + Date.now(), groupId, userId, role: 'member', joinedAt: Date.now() },
    ];
    this.persist();
    this.notify();
  }

  startSharedSession(session: SharedSession): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.sharedSessions = [session, ...this.state.sharedSessions];
    this.persist();
    this.notify();
  }

  endSharedSession(sessionId: string): void {
    const idx = this.state.sharedSessions.findIndex(s => s.id === sessionId);
    if (idx === -1) return;
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.sharedSessions[idx] = { ...this.state.sharedSessions[idx], status: 'completed', endedAt: Date.now() };
    this.persist();
    this.notify();
  }

  leaveGroup(groupId: string): void {
    const userId = this.state.user?.id || 'local-user';
    const groupIndex = this.state.groups.findIndex(g => g.id === groupId);
    if (groupIndex === -1) return;
    const group = this.state.groups[groupIndex];

    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));

    // Remove user from group members
    const updatedGroup = { ...group, memberIds: (group.memberIds || []).filter((id: string) => id !== userId) };
    const groups = [...this.state.groups];
    groups[groupIndex] = updatedGroup;
    this.state.groups = groups;

    // Remove membership record
    this.state.groupMemberships = this.state.groupMemberships.filter(
      m => !(m.groupId === groupId && m.userId === userId)
    );

    // If user was the owner and no members remain, delete the group
    if (group.ownerId === userId && updatedGroup.memberIds.length === 0) {
      this.state.groups = this.state.groups.filter(g => g.id !== groupId);
      this.state.groupMemberships = this.state.groupMemberships.filter(m => m.groupId !== groupId);
    }

    this.persist();
    this.notify();
  }

  addKnowledgeNode(node: KnowledgeNode): void {
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.knowledgeNodes = [node, ...this.state.knowledgeNodes];
    this.persist();
    this.notify();
  }

  updateNodeMastery(nodeId: string, masteryLevel: number): void {
    const idx = this.state.knowledgeNodes.findIndex(n => n.id === nodeId);
    if (idx === -1) return;
    const prev = this.getState();
    this.recordUndo(() => this.replaceState(prev));
    this.state.knowledgeNodes[idx] = {
      ...this.state.knowledgeNodes[idx],
      masteryLevel: Math.min(100, Math.max(0, masteryLevel)),
      lastReviewed: Date.now(),
    };
    this.persist();
    this.notify();
  }

  getWeaknessPredictions(): WeaknessPrediction[] {
    const { sessions, flashcards } = this.state;

    // Aggregate per-subject performance signals
    const subjectStats: Record<string, { qualitySum: number; count: number; flashcardEaseSum: number; flashcardCount: number }> = {};

    sessions.forEach(s => {
      if (!subjectStats[s.subject]) subjectStats[s.subject] = { qualitySum: 0, count: 0, flashcardEaseSum: 0, flashcardCount: 0 };
      subjectStats[s.subject].qualitySum += s.quality || 5;
      subjectStats[s.subject].count += 1;
    });

    flashcards.forEach(f => {
      if (!subjectStats[f.subject]) subjectStats[f.subject] = { qualitySum: 0, count: 0, flashcardEaseSum: 0, flashcardCount: 0 };
      subjectStats[f.subject].flashcardEaseSum += f.ease || 1.3;
      subjectStats[f.subject].flashcardCount += 1;
    });

    const predictions: WeaknessPrediction[] = Object.entries(subjectStats).map(([subject, stats]) => {
      const avgQuality = stats.count > 0 ? stats.qualitySum / stats.count : 5;
      const avgEase = stats.flashcardCount > 0 ? stats.flashcardEaseSum / stats.flashcardCount : 1.3;
      const cardScore = ((avgEase - 1.3) / 2.7) * 10; // 0-10

      // Combined risk score: lower = weaker
      const combined = (avgQuality * 0.6 + cardScore * 0.4);
      const riskLevel = combined < 4 ? 'high' : combined < 6 ? 'medium' : 'low';
      const confidence = Math.min(90, Math.max(20, (stats.count + (stats.flashcardCount > 0 ? 10 : 0)) * 5));

      let recommendedAction = '';
      if (riskLevel === 'high') {
        recommendedAction = `Schedule focused review sessions for ${subject} this week`;
      } else if (riskLevel === 'medium') {
        recommendedAction = `Review ${subject} flashcards and notes to solidify retention`;
      } else {
        recommendedAction = `Maintain current ${subject} study rhythm`;
      }

      return {
        id: 'weakness-' + subject,
        subject,
        topic: subject,
        riskLevel,
        confidence,
        recommendedAction,
      };
    });

    this.state.weaknessPredictions = predictions;
    return predictions;
  }

  deleteFlashcard(id: string): void {
    const card = this.state.flashcards.find(c => c.id === id);
    if (card) {
      this.state.flashcards = this.state.flashcards.filter(c => c.id !== id);
      this.state.decks = this.state.decks.map(d => d.id === card.deckId ? { ...d, cardCount: Math.max(0, d.cardCount - 1) } : d);
      this.persist();
      this.notify();
    }
  }

  addXP(amount: number): void {
    if (this.state.user) {
      this.state.user.xp += amount;
      this.notify();
    }
  }

  reset(): void {
    this.state = {
      user: null,
      settings: DEFAULT_SETTINGS,
      userModel: DEFAULT_USER_MODEL,
      goals: INITIAL_GOALS,
      tasks: INITIAL_TASKS,
      sessions: INITIAL_SESSIONS,
      notes: INITIAL_NOTES,
      decks: INITIAL_DECKS,
      flashcards: INITIAL_FLASHCARDS,
      quizzes: [],
      quizAttempts: [],
      recallSessions: [],
      mockTests: [],
      aiChats: [],
      confusionLogs: [],
      calibrationLog: [],
      currentTab: 'today',
      currentLearnMode: 'cards',
      currentNoteStyle: 'freeform',
      onboardingStep: 0,
      isOnline: navigator.onLine,
      syncStatus: 'offline',
      groups: [],
      groupMemberships: [],
      sharedSessions: [],
      knowledgeNodes: [],
      weaknessPredictions: [],
      virtualForest: null,
      studyDocuments: [],
      quizletSessions: [],
    };
    this.applySettings();
    this.undoStack = [];
    this.redoStack = [];
    this.persist();
    // persist() only writes these keys when set; without removal a reload resurrects the old profile / skips onboarding.
    try {
      localStorage.removeItem(STORAGE_KEYS.USER);
      localStorage.removeItem(STORAGE_KEYS.ONBOARDING_COMPLETE);
    } catch {
      /* storage blocked */
    }
    this.notify();
  }

  destroy(): void {
    if (this.persistenceTimer) {
      clearInterval(this.persistenceTimer);
    }
    this.listeners.clear();
  }
}

export const state = new StateManager();

export function useState<T>(selector: (state: AppState) => T): T {
  return selector(state.getState());
}

export function subscribeToState<T>(selector: (state: AppState) => T, callback: (value: T) => void): () => void {
  let previousValue = selector(state.getState());
  return state.subscribe(s => {
    const newValue = selector(s);
    if (newValue !== previousValue) {
      previousValue = newValue;
      callback(newValue);
    }
  });
}

export type { TabId };
