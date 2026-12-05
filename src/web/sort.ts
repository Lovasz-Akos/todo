import type { SortBy, Task } from '../shared/types.ts';

const byPosition = (a: Task, b: Task) => a.position - b.position || a.id - b.id;

const comparators: Record<SortBy, (a: Task, b: Task) => number> = {
  manual: byPosition,
  importance: (a, b) => Number(b.important) - Number(a.important) || byPosition(a, b),
  due: (a, b) => {
    if (a.dueDate === b.dueDate) return byPosition(a, b);
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  },
  title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) || byPosition(a, b),
  created: (a, b) => b.createdAt.localeCompare(a.createdAt) || byPosition(a, b),
};

const byMyDayAdded = (a: Task, b: Task) => (b.myDayAt ?? '').localeCompare(a.myDayAt ?? '') || b.id - a.id;

export function sortTasks(tasks: Task[], sortBy: SortBy | 'myday'): Task[] {
  return [...tasks].sort(sortBy === 'myday' ? byMyDayAdded : comparators[sortBy]);
}

export function sortCompleted(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '') || byPosition(a, b));
}

export const SORT_LABELS: Record<SortBy, string> = {
  manual: 'Default order',
  importance: 'Importance',
  due: 'Due date',
  title: 'Alphabetical',
  created: 'Newest first',
};
