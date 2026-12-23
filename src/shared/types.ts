export type SortBy = 'manual' | 'importance' | 'due' | 'title' | 'created';

export type ThemeMode = 'system' | 'light' | 'dark';
export type Accent = 'teal' | 'ocean' | 'violet' | 'rose' | 'amber' | 'forest' | 'graphite';
export type Motion = 'off' | 'subtle' | 'fancy';
export type SoundKind = 'off' | 'chime' | 'pop' | 'blip';

export interface Settings {
  theme: ThemeMode;
  accent: Accent;
  motion: Motion;
  sound: SoundKind;
  volume: number;
  confetti: boolean;
}

export interface Group {
  id: number;
  name: string;
  position: number;
  collapsed: boolean;
}

export interface List {
  id: number;
  groupId: number | null;
  name: string;
  position: number;
  showCompleted: boolean;
  sortBy: SortBy;
  gameLookup: boolean;
  openCount: number;
}

export interface Task {
  id: number;
  listId: number;
  title: string;
  note: string;
  important: boolean;
  dueDate: string | null;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  position: number;
  myDay: string | null;
  myDayAt: string | null;
  stepsTotal: number;
  stepsDone: number;
}

export interface Step {
  id: number;
  taskId: number;
  title: string;
  completed: boolean;
  position: number;
}

export interface TaskDetail extends Task {
  steps: Step[];
}

export interface AppState {
  groups: Group[];
  lists: List[];
  myDayCount: number;
  gameLookupAvailable: boolean;
}

export interface MyDaySuggestions {
  leftover: Task[];
  due: Task[];
  upcoming: Task[];
}

export interface ImportStep {
  externalId: string;
  title: string;
  completed: boolean;
  position: number;
  createdAt: string | null;
}

export interface ImportTask {
  externalId: string;
  listExternalId: string;
  title: string;
  note: string;
  important: boolean;
  dueDate: string | null;
  completed: boolean;
  completedAt: string | null;
  createdAt: string | null;
  position: number;
  steps: ImportStep[];
}

export interface ImportPayload {
  source: string;
  groups: { externalId: string; name: string; position: number; collapsed: boolean }[];
  lists: {
    externalId: string;
    groupExternalId: string | null;
    name: string;
    position: number;
    showCompleted: boolean;
    sortBy: SortBy;
  }[];
  tasks: ImportTask[];
}

export interface ImportResult {
  created: { groups: number; lists: number; tasks: number; steps: number };
  skipped: { groups: number; lists: number; tasks: number };
}

export interface ImportedTaskSnapshot {
  externalId: string;
  listExternalId: string;
  title: string;
  note: string;
  important: boolean;
  dueDate: string | null;
  completed: boolean;
  steps: { externalId: string; title: string; completed: boolean }[];
}
