export const APP_NAME = 'Study Hub';
export const APP_VERSION = '2.0.0';

export interface TabDefinition {
  id: string;
  label: string;
  icon: string;
  order: number;
  group: TabGroupId;
  /** One-line description used in the top bar and the command palette. */
  blurb: string;
  advanced?: boolean;
}

export const TAB_GROUPS = [
  { id: 'home', label: 'Home' },
  { id: 'study', label: 'Study' },
  { id: 'courses', label: 'Courses' },
  { id: 'create', label: 'Create' },
  { id: 'insights', label: 'Insights' },
  { id: 'community', label: 'Community' },
  { id: 'system', label: 'System' },
] as const;

export type TabGroupId = (typeof TAB_GROUPS)[number]['id'];

export const TABS: readonly TabDefinition[] = [
  { id: 'today', label: 'Today', icon: 'sun', order: 1, group: 'home', blurb: 'Your daily focus' },
  { id: 'plan', label: 'Plan', icon: 'calendar', order: 2, group: 'home', blurb: 'Goals & tasks' },
  { id: 'coursework', label: 'Coursework', icon: 'graduation-cap', order: 3, group: 'home', blurb: 'Assignments, grade forecast, resources & places' },
  { id: 'learn', label: 'Learn', icon: 'book-open', order: 4, group: 'study', blurb: 'Cards, quizzes, recall, mocks, tutor' },
  { id: 'library', label: 'Library', icon: 'library', order: 5, group: 'study', blurb: 'Your sets: text, images, code, anything' },
  { id: 'mastery', label: 'Mastery', icon: 'brain-circuit', order: 6, group: 'study', blurb: 'Adaptive word-mastery for any content' },
  { id: 'arcade', label: 'Arcade', icon: 'gamepad-2', order: 7, group: 'study', blurb: 'Live games, match, blast & more' },
  { id: 'warmup', label: 'Warm-up', icon: 'zap', order: 8, group: 'study', blurb: 'Brain warm-up games, focus check & sticky notes' },
  { id: 'qbank', label: 'Question Banks', icon: 'list-checks', order: 9, group: 'study', blurb: 'Curated exam banks, online trivia & study map' },
  { id: 'path', label: 'Paths', icon: 'route', order: 10, group: 'courses', blurb: 'Guided skill paths & daily lessons' },
  { id: 'code', label: 'Code Quest', icon: 'terminal', order: 11, group: 'courses', blurb: 'Learn to code by building' },
  { id: 'lab', label: 'Sim Lab', icon: 'flask-conical', order: 12, group: 'courses', blurb: 'Interactive simulations' },
  { id: 'video', label: 'Video Lessons', icon: 'play-circle', order: 13, group: 'courses', blurb: 'Videos with built-in questions' },
  { id: 'speak', label: 'Speak', icon: 'mic', order: 14, group: 'courses', blurb: 'Pronunciation & listening practice' },
  { id: 'notes', label: 'Notes', icon: 'file-text', order: 15, group: 'create', blurb: 'Capture knowledge' },
  { id: 'notebooks', label: 'Notebooks', icon: 'notebook-pen', order: 16, group: 'create', blurb: 'Chat with your own sources, with citations' },
  { id: 'workspace', label: 'Workspace', icon: 'layout-dashboard', order: 17, group: 'create', blurb: 'Pages, calendar, sticky boards & whiteboard' },
  { id: 'analytics', label: 'Analytics', icon: 'bar-chart', order: 18, group: 'insights', blurb: 'Insights & progress' },
  { id: 'coach', label: 'Coach', icon: 'heart-handshake', order: 19, group: 'insights', blurb: 'Reflections, essay feedback, study guides & session log' },
  { id: 'ai-lab', label: 'AI Lab', icon: 'cpu', order: 20, group: 'insights', blurb: 'AI experiments', advanced: true },
  { id: 'social', label: 'Social', icon: 'users', order: 21, group: 'community', blurb: 'Friends & leaderboards' },
  { id: 'groups', label: 'Groups', icon: 'layout-grid', order: 22, group: 'community', blurb: 'Study groups' },
  { id: 'export', label: 'Export', icon: 'download', order: 23, group: 'system', blurb: 'Back up & move your data' },
  { id: 'settings', label: 'Settings', icon: 'settings', order: 24, group: 'system', blurb: 'Preferences' },
] as const;

export type TabId = (typeof TABS)[number]['id'];

export const LEARN_MODES = [
  { id: 'cards', label: 'Flashcards', icon: 'layers' },
  { id: 'quiz', label: 'Quiz', icon: 'help-circle' },
  { id: 'recall', label: 'Recall', icon: 'brain' },
  { id: 'mock', label: 'Mock Test', icon: 'timer' },
  { id: 'tutor', label: 'AI Tutor', icon: 'message-square' },
] as const;

export type LearnModeId = (typeof LEARN_MODES)[number]['id'];

export const NOTE_STYLES = [
  { id: 'freeform', label: 'Freeform', icon: 'pen-tool' },
  { id: 'outline', label: 'Outline', icon: 'list-ordered' },
  { id: 'cornell', label: 'Cornell', icon: 'layout-template' },
  { id: 'mapping', label: 'Mapping', icon: 'git-branch' },
  { id: 'charting', label: 'Charting', icon: 'table' },
  { id: 'boxing', label: 'Boxing', icon: 'square' },
  { id: 'sentence', label: 'Sentence', icon: 'type' },
] as const;

export type NoteStyleId = (typeof NOTE_STYLES)[number]['id'];

export const SUBJECTS = [
  'Mathematics', 'Physics', 'Chemistry', 'Biology', 'Computer Science',
  'History', 'Literature', 'English', 'Psychology', 'Economics',
  'Art', 'Music', 'Languages', 'Philosophy', 'Statistics'
] as const;

export const THEMES = [
  { id: 'teal', name: 'Teal', accent: '#0f766e' },
  { id: 'slate', name: 'Slate', accent: '#475569' },
  { id: 'warm', name: 'Warm', accent: '#b45309' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

export const DENSITIES = [
  { id: 'comfortable', name: 'Comfortable', space: 1 },
  { id: 'compact', name: 'Compact', space: 0.75 },
] as const;

export type DensityId = (typeof DENSITIES)[number]['id'];

export const AI_PROVIDERS = [
  { id: 'gemini', name: 'Gemini (Cloud)', requiresKey: false },
  { id: 'local', name: 'Local (Ollama)', requiresKey: false, requiresLocal: true },
] as const;

export type AIProviderId = (typeof AI_PROVIDERS)[number]['id'];

export const STORAGE_KEYS = {
  USER: 'studyhub_user',
  USER_MODEL: 'studyhub_user_model',
  SETTINGS: 'studyhub_settings',
  ONBOARDING_COMPLETE: 'studyhub_onboarding_complete',
  LAST_TAB: 'studyhub_last_tab',
  GOALS: 'studyhub_goals',
  TASKS: 'studyhub_tasks',
  SESSIONS: 'studyhub_sessions',
  NOTES: 'studyhub_notes',
  DECKS: 'studyhub_decks',
  FLASHCARDS: 'studyhub_flashcards',
  CALIBRATION: 'studyhub_calibration',
} as const;

export const AI_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
export const MAX_AI_CACHE_ENTRIES = 50;

export const SM2_PARAMS = {
  INITIAL_EASE: 2.5,
  MIN_EASE: 1.3,
  EASY_BONUS: 1.3,
  HARD_PENALTY: 0.85,
  AGAIN_PENALTY: 0.0,
} as const;

export const DEFAULT_SESSION_MINUTES = 25;
export const DEFAULT_BREAK_MINUTES = 5;

// Forest / Virtual Tree Types
export const TREE_SPECIES = [
  { id: 'oak', name: 'Oak', emoji: '🌳', unlockHours: 0, growthMinutes: 25, xpReward: 50, coinsReward: 10 },
  { id: 'pine', name: 'Pine', emoji: '🌲', unlockHours: 5, growthMinutes: 30, xpReward: 60, coinsReward: 15 },
  { id: 'cherry', name: 'Cherry Blossom', emoji: '🌸', unlockHours: 15, growthMinutes: 35, xpReward: 80, coinsReward: 25 },
  { id: 'willow', name: 'Willow', emoji: '🌿', unlockHours: 30, growthMinutes: 40, xpReward: 100, coinsReward: 40 },
  { id: 'maple', name: 'Maple', emoji: '🍁', unlockHours: 50, growthMinutes: 45, xpReward: 120, coinsReward: 60 },
  { id: 'bamboo', name: 'Bamboo', emoji: '🎋', unlockHours: 75, growthMinutes: 50, xpReward: 150, coinsReward: 80 },
  { id: 'redwood', name: 'Redwood', emoji: '🌲', unlockHours: 100, growthMinutes: 60, xpReward: 200, coinsReward: 120 },
  { id: 'bonsai', name: 'Bonsai', emoji: '🪴', unlockHours: 150, growthMinutes: 25, xpReward: 250, coinsReward: 200 },
] as const;

export type TreeSpeciesId = (typeof TREE_SPECIES)[number]['id'];

export const AMBIENT_SOUNDS = [
  { id: 'off', name: 'Off (Silent)', icon: 'volume-x' },
  { id: 'rain', name: 'Soft Rain', icon: 'cloud-rain' },
  { id: 'forest', name: 'Forest Ambience', icon: 'trees' },
  { id: 'cafe', name: 'Coffee Shop', icon: 'coffee' },
  { id: 'white-noise', name: 'White Noise', icon: 'radio' },
  { id: 'binaural-beta', name: 'Focus (Beta 14-30Hz)', icon: 'brain' },
  { id: 'binaural-alpha', name: 'Relax (Alpha 8-14Hz)', icon: 'moon' },
  { id: 'binaural-theta', name: 'Deep Focus (Theta 4-8Hz)', icon: 'zap' },
  { id: 'lofi', name: 'Lo-Fi Beats', icon: 'music' },
  { id: 'waves', name: 'Ocean Waves', icon: 'waves' },
] as const;

export type AmbientSoundId = (typeof AMBIENT_SOUNDS)[number]['id'];

export const ONBOARDING_STEPS = [
  { id: 'profile', title: 'Your Profile', description: 'Name, major, study goals' },
  { id: 'subjects', title: 'Your Subjects', description: 'Pick 3–5 subjects you study' },
  { id: 'first-goal', title: 'First Goal', description: 'Set your first study target' },
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number]['id'];