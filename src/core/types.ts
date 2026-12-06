import type { TabId, LearnModeId, NoteStyleId, ThemeId, DensityId, AIProviderId } from './config.js';

export interface UserProfile {
  id: string;
  name: string;
  major: string;
  weeklyTargetHours: number;
  targetGpa: number;
  subjects: string[];
  interests: string;
  learningStyle: 'visual' | 'auditory' | 'kinesthetic' | 'reading' | 'mixed';
  difficulties: string;
  goals: string;
  xp: number;
  currentStreak: number;
  longestStreak: number;
  totalStudyMinutes: number;
  createdAt: number;
  updatedAt: number;
}

export interface UserSettings {
  theme: ThemeId;
  density: DensityId;
  darkMode: boolean;
  fontSize: 'sm' | 'md' | 'lg';
  reducedMotion: boolean;
  aiProvider: AIProviderId;
  customGeminiKey?: string;
  ollamaUrl?: string;
  ollamaModel?: string;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  sessionMinutes: number;
  breakMinutes: number;
  autoBreak: boolean;
  dailyReminderTime?: string;
  weeklyReport: boolean;
  dataSync: 'local' | 'cloud';
  language: 'en' | 'es' | 'fr' | 'de';
  highContrast: boolean;
  dyslexiaFont: boolean;
  readingTint: 'none' | 'sepia' | 'yellow' | 'blue';
  contentApiUrl?: string;
  openNotebookUrl?: string;
  openNotebookApiKey?: string;
}

export interface UserModel {
  learningStyle: UserProfile['learningStyle'];
  difficultyPreference: 'adaptive' | 'easy' | 'medium' | 'hard';
  sessionTargetMinutes: number;
  actualSessionLength: number;
  bestTimeOfDay: 'morning' | 'afternoon' | 'evening' | 'night' | 'unknown';
  struggleTopics: TopicSignal[];
  strongTopics: TopicSignal[];
  engagementScore: number;
  preferredModalities: ModalityScore;
  lastUpdated: number;
}

export interface TopicSignal {
  topic: string;
  subject: string;
  signal: 'struggle' | 'strong';
  confidence: number;
  lastSeen: number;
  evidence: ('low_quiz' | 'confusion_log' | 'slow_recall' | 'high_quiz' | 'fast_recall' | 'completed_mock')[];
}

export interface ModalityScore {
  cards: number;
  quiz: number;
  recall: number;
  mock: number;
  tutor: number;
}

export interface CalibrationEntry {
  id: string;
  source: 'flashcard' | 'quiz';
  confidence: number;
  correct: boolean;
  timestamp: number;
}

export interface Goal {
  id: string;
  userId: string;
  title: string;
  subject: string;
  description?: string;
  deadline: number;
  targetHours: number;
  priority: 'high' | 'medium' | 'low';
  status: 'active' | 'completed' | 'archived';
  progress: number;
  milestones: Milestone[];
  aiPlan?: StudyPlan;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export interface Milestone {
  id: string;
  goalId: string;
  title: string;
  description?: string;
  targetDate: number;
  status: 'pending' | 'in_progress' | 'completed';
  completedAt?: number;
}

export interface StudyPlan {
  id: string;
  goalId: string;
  subject: string;
  daysUntilDeadline: number;
  dailyMinutes: number;
  intensity: 'light' | 'moderate' | 'intense';
  phases: PlanPhase[];
  generatedAt: number;
}

export interface PlanPhase {
  id: string;
  name: string;
  description: string;
  startDay: number;
  endDay: number;
  topics: string[];
  recommendedActivities: ('cards' | 'quiz' | 'recall' | 'mock' | 'notes' | 'tutor')[];
  estimatedMinutes: number;
}

export interface Task {
  id: string;
  userId: string;
  goalId?: string;
  title: string;
  subject: string;
  description?: string;
  dueDate?: number;
  estimatedMinutes: number;
  actualMinutes?: number;
  status: 'todo' | 'in_progress' | 'done' | 'archived';
  priority: 'high' | 'medium' | 'low';
  tags: string[];
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export interface StudySession {
  id: string;
  userId: string;
  goalId?: string;
  taskId?: string;
  subject: string;
  topic?: string;
  mode: LearnModeId | 'notes' | 'tutor' | 'custom';
  plannedMinutes: number;
  actualMinutes: number;
  quality: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  notes?: string;
  mood?: 1 | 2 | 3 | 4 | 5;
  energy?: 1 | 2 | 3 | 4 | 5;
  startedAt: number;
  endedAt?: number;
  createdAt: number;
}

export type FlashcardType = 'basic' | 'reversed' | 'cloze' | 'custom';

export interface Flashcard {
  id: string;
  userId: string;
  deckId: string;
  type: FlashcardType;
  question: string;
  answer: string;
  subject: string;
  tags: string[];
  ease: number;
  interval: number;
  repetitions: number;
  dueDate: number;
  lastReviewed?: number;
  createdAt: number;
  updatedAt: number;
  // Anki-style fields
  clozeDeletionCount?: number;
  templateId?: string;
  customFields?: Record<string, string>;
  // RemNote-style
  remId?: string;
  parentRemId?: string;
}

export interface Deck {
  id: string;
  userId: string;
  name: string;
  subject: string;
  description?: string;
  cardCount: number;
  dueCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface Quiz {
  id: string;
  userId: string;
  subject: string;
  topic: string;
  level: 'easy' | 'medium' | 'hard';
  type: 'multiple' | 'truefalse' | 'written' | 'fillblank' | 'mixed';
  questionCount: number;
  questions: QuizQuestion[];
  timeLimit?: number;
  createdAt: number;
}

export interface QuizQuestion {
  id: string;
  question: string;
  type: 'multiple' | 'truefalse' | 'written' | 'fillblank';
  options?: string[];
  correctAnswer: string | string[] | number;
  explanation?: string;
  subject: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface QuizAttempt {
  id: string;
  userId: string;
  quizId: string;
  subject: string;
  topic: string;
  answers: QuizAnswer[];
  score: number;
  maxScore: number;
  percentage: number;
  timeSpent: number;
  completedAt: number;
}

export interface QuizAnswer {
  questionId: string;
  answer: string | string[];
  isCorrect: boolean;
  timeSpent: number;
  selectedOption?: number;
  confidence?: number;
  points?: number;
}

export interface RecallSession {
  id: string;
  userId: string;
  subject: string;
  topic: string;
  keywords: string[];
  response: string;
  score: number;
  feedback: string;
  timeSpent: number;
  createdAt: number;
}

export interface MockAnswer {
  questionId: string;
  answer: string | string[];
  isCorrect?: boolean;
  markedForReview: boolean;
  timeSpent: number;
}

export interface MockTest {
  id: string;
  userId: string;
  subject: string;
  level: 'easy' | 'medium' | 'hard';
  questionCount: number;
  duration: number;
  questions: QuizQuestion[];
  answers: MockAnswer[];
  score: number;
  maxScore: number;
  percentage: number;
  markedForReview: string[];
  startedAt: number;
  completedAt?: number;
  createdAt: number;
  updatedAt: number;
  status: 'in_progress' | 'completed' | 'abandoned';
}

export interface QuizGame {
  id: string;
  hostId: string;
  mode: GameMode;
  phase: GamePhase;
  questions: QuizQuestion[];
  currentQuestionIndex: number;
  timePerQuestion: number;
  players: QuizGamePlayer[];
  startedAt: number;
  questionStartTime: number;
  gameCode: string;
  settings: QuizGameSettings;
}

export interface QuizGamePlayer {
  id: string;
  name: string;
  score: number;
  streak: number;
  isHost: boolean;
  isEliminated: boolean;
  answers: QuizAnswer[];
}

export type GameMode = 'classic' | 'lightning' | 'team' | 'battle-royale' | 'speed-round';
export type GamePhase = 'lobby' | 'starting' | 'playing' | 'results' | 'ended';

export interface QuizGameSettings {
  questionCount: number;
  timePerQuestion: number;
  visibility: 'public' | 'private';
  allowLateJoin: boolean;
  showExplanations: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}

export interface QuizGameState extends QuizGame {
  // Extended state for active game management
}

export interface Note {
  id: string;
  userId: string;
  goalId?: string;
  title: string;
  subject: string;
  style: NoteStyleId;
  content: NoteContent;
  tags: string[];
  images: string[];
  isFavorite: boolean;
  createdAt: number;
  updatedAt: number;
  // Obsidian-style bi-directional linking
  backlinks?: string[]; // note IDs that link to this note
  forwardLinks?: string[]; // note IDs this note links to
  // Canvas/spatial positioning (Obsidian Canvas, RemNote)
  canvasPosition?: { x: number; y: number; width: number; height: number };
  // RemNote-style hierarchical bullet content
  outlineContent?: string; // raw outline text with :: for flashcard generation
}

export interface NoteContent {
  freeform?: string;
  outline?: string;
  cornell?: { cues: string; notes: string; summary: string };
  mapping?: { center: string; branches: MappingBranch[] };
  charting?: { headers: string[]; rows: string[][] };
  boxing?: { boxes: BoxingBox[] };
  sentence?: string[];
}

export interface MappingBranch {
  id: string;
  label: string;
  children: MappingBranch[];
  x?: number;
  y?: number;
}

export interface BoxingBox {
  id: string;
  title: string;
  content: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AIChat {
  id: string;
  userId: string;
  context: 'tutor' | 'generator' | 'coach' | 'voice' | 'subject';
  subject?: string;
  topic?: string;
  messages: AIMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface AIMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  metadata?: {
    tokens?: number;
    model?: string;
    provider?: string;
    cached?: boolean;
  };
}

export interface AIGeneration {
  id: string;
  userId: string;
  type: 'flashcards' | 'quiz' | 'study-guide' | 'study-plan' | 'mind-map' | 'film' | 'image' | 'concept-model';
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  status: 'pending' | 'completed' | 'failed';
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface ConfusionLogEntry {
  id: string;
  userId: string;
  subject: string;
  topic: string;
  concept: string;
  source: 'quiz' | 'flashcard' | 'recall' | 'mock' | 'tutor' | 'manual';
  severity: 1 | 2 | 3 | 4 | 5;
  resolved: boolean;
  resolvedAt?: number;
  createdAt: number;
}

export interface ReviewQueueItem {
  id: string;
  userId: string;
  subject: string;
  topic: string;
  concept: string;
  source: string;
  count: number;
  addedAt: number;
  dueDate: number;
  lastReviewed?: number;
  reviewCount: number;
  ease: number;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  subject?: string;
  ownerId: string;
  memberIds: string[];
  isPublic: boolean;
  joinCode?: string;
  createdAt: number;
  updatedAt: number;
}

export interface GroupMembership {
  id: string;
  groupId: string;
  userId: string;
  role: 'owner' | 'admin' | 'member';
  joinedAt: number;
}

export interface SharedSession {
  id: string;
  groupId: string;
  subject: string;
  mode: 'pomodoro' | 'deep-work';
  durationMinutes: number;
  startedAt: number;
  endedAt?: number;
  participantIds: string[];
  status: 'scheduled' | 'active' | 'completed';
}

export interface KnowledgeNode {
  id: string;
  concept: string;
  subject: string;
  connections: string[]; // node IDs
  strength: number; // 0-1
  lastReviewed: number;
  masteryLevel: number; // 0-100
}

export interface WeaknessPrediction {
  subject: string;
  topic: string;
  riskLevel: 'low' | 'medium' | 'high';
  confidence: number;
  recommendedAction: string;
}

// Forest / Focus Gamification Types
export type TreeSpecies = 'oak' | 'pine' | 'cherry' | 'willow' | 'maple' | 'bamboo' | 'redwood' | 'bonsai';

export interface VirtualTree {
  id: string;
  userId: string;
  species: TreeSpecies;
  stage: 'seed' | 'sprout' | 'young' | 'mature' | 'ancient' | 'withered';
  plantedAt: number;
  maturedAt?: number;
  focusMinutes: number;
  requiredMinutes: number;
  sessionId?: string;
  isAlive: boolean;
  xpReward: number;
  coinsReward: number;
}

export interface VirtualForest {
  userId: string;
  trees: VirtualTree[];
  totalFocusHours: number;
  unlockedSpecies: TreeSpecies[];
  coins: number;
  currentStreak: number;
  longestStreak: number;
  ambientSound?: AmbientSoundType;
}

export type AmbientSoundType = 'off' | 'rain' | 'forest' | 'cafe' | 'white-noise' | 'binaural-beta' | 'binaural-alpha' | 'binaural-theta' | 'lofi' | 'none' | 'waves';

// Document Annotation Types (RemNote-style PDF/document reading)
export interface DocumentAnnotation {
  id: string;
  userId: string;
  documentId: string;
  documentName: string;
  documentType: 'pdf' | 'text' | 'webpage';
  pageNumber?: number;
  highlightText: string;
  note?: string;
  color: 'yellow' | 'green' | 'blue' | 'pink' | 'orange';
  position: { x: number; y: number; width: number; height: number };
  createdAt: number;
  // Auto-generated flashcards from highlights
  generatedFlashcardIds?: string[];
}

export interface StudyDocument {
  id: string;
  userId: string;
  name: string;
  type: 'pdf' | 'text' | 'webpage';
  content?: string; // extracted text
  url?: string;
  fileSize?: number;
  pageCount?: number;
  annotations: DocumentAnnotation[];
  createdAt: number;
  updatedAt: number;
}

// Quizlet-style study modes
export type QuizletMode = 'learn' | 'write' | 'spell' | 'match' | 'test';

export interface QuizletSession {
  id: string;
  userId: string;
  deckId: string;
  mode: QuizletMode;
  questions: QuizletQuestion[];
  currentIndex: number;
  correctCount: number;
  incorrectCount: number;
  streak: number;
  maxStreak: number;
  startedAt: number;
  completedAt?: number;
  // Learn mode specific
  masteredTerms?: string[];
  learningTerms?: string[];
  // Match mode specific
  matchPairs?: MatchPair[];
  matchedPairs?: string[];
}

export interface QuizletQuestion {
  term: string;
  definition: string;
  type: 'multiple' | 'written' | 'truefalse';
  options?: string[];
}

export interface MatchPair {
  id: string;
  term: string;
  definition: string;
  isMatched: boolean;
}

// Anki Import/Export
export interface AnkiExportData {
  version: number;
  exportedAt: number;
  decks: AnkiDeckExport[];
}

export interface AnkiDeckExport {
  name: string;
  description?: string;
  cards: AnkiCardExport[];
}

export interface AnkiCardExport {
  front: string;
  back: string;
  tags: string[];
  type: 'basic' | 'reversed' | 'cloze';
  clozeText?: string; // for cloze cards: "The {{c1::capital}} of France is {{c2::Paris}}."
}

export interface ExportData {
  version: number;
  exportedAt: number;
  user: UserProfile | null;
  settings: UserSettings;
  userModel: UserModel | null;
  goals: Goal[];
  tasks: Task[];
  sessions: StudySession[];
  notes: Note[];
  decks: Deck[];
  flashcards: Flashcard[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  recallSessions: RecallSession[];
  mockTests: MockTest[];
  aiChats: AIChat[];
  confusionLogs: ConfusionLogEntry[];
  calibrationLog: CalibrationEntry[];
}

export interface AnalyticsSnapshot {
  userId: string;
  date: string;
  studyMinutes: number;
  sessionsCount: number;
  tasksCompleted: number;
  flashcardsReviewed: number;
  quizzesTaken: number;
  recallsDone: number;
  averageQuality: number;
  currentStreak: number;
  xpGained: number;
}

export interface ExamEstimate {
  subject: string;
  estimatedScore: number;
  confidenceBand: number;
  basedOn: ('quiz' | 'mock' | 'flashcard' | 'session')[];
  lastUpdated: number;
  trend: 'improving' | 'stable' | 'declining';
}

export interface AppState {
  user: UserProfile | null;
  settings: UserSettings;
  userModel: UserModel | null;
  goals: Goal[];
  tasks: Task[];
  sessions: StudySession[];
  notes: Note[];
  decks: Deck[];
  flashcards: Flashcard[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  recallSessions: RecallSession[];
  mockTests: MockTest[];
  aiChats: AIChat[];
  confusionLogs: ConfusionLogEntry[];
  calibrationLog: CalibrationEntry[];
  currentTab: TabId;
  currentLearnMode: LearnModeId;
  currentNoteStyle: NoteStyleId;
  onboardingStep: number;
  isOnline: boolean;
  syncStatus: 'synced' | 'syncing' | 'offline' | 'error';
  lastSyncAt?: number;
  groups: Group[];
  groupMemberships: GroupMembership[];
  sharedSessions: SharedSession[];
  knowledgeNodes: KnowledgeNode[];
  weaknessPredictions: WeaknessPrediction[];
  // New integrations
  virtualForest: VirtualForest | null;
  studyDocuments: StudyDocument[];
  quizletSessions: QuizletSession[];
}

export type FeatureEvent =
  | { type: 'SESSION_STARTED'; payload: { session: StudySession } }
  | { type: 'SESSION_COMPLETED'; payload: { session: StudySession } }
  | { type: 'TASK_COMPLETED'; payload: { task: Task } }
  | { type: 'GOAL_CREATED'; payload: { goal: Goal } }
  | { type: 'GOAL_COMPLETED'; payload: { goal: Goal } }
  | { type: 'FLASHCARD_REVIEWED'; payload: { card: Flashcard; rating: number } }
  | { type: 'QUIZ_COMPLETED'; payload: { attempt: QuizAttempt } }
  | { type: 'RECALL_COMPLETED'; payload: { recall: RecallSession } }
  | { type: 'MOCK_COMPLETED'; payload: { mock: MockTest } }
  | { type: 'NOTE_CREATED'; payload: { note: Note } }
  | { type: 'CONFUSION_LOGGED'; payload: { entry: ConfusionLogEntry } }
  | { type: 'AI_CHAT_MESSAGE'; payload: { chat: AIChat; message: AIMessage } }
  | { type: 'SETTINGS_CHANGED'; payload: { settings: Partial<UserSettings> } }
  | { type: 'TAB_CHANGED'; payload: { tab: TabId } }
  | { type: 'ONBOARDING_STEP'; payload: { step: number } }
  | { type: 'USER_MODEL_UPDATED'; payload: { model: UserModel } };