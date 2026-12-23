import type { AppState, Group, List, MyDaySuggestions, SortBy, Step, Task, TaskDetail } from '../shared/types.ts';
import type { Layout } from './sidebarOrder.ts';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  state: (today: string) => request<AppState>('GET', `/api/state?today=${today}`),

  createGroup: (name: string) => request<Group>('POST', '/api/groups', { name }),
  updateGroup: (id: number, patch: Partial<Pick<Group, 'name' | 'collapsed'>>) => request<Group>('PATCH', `/api/groups/${id}`, patch),
  deleteGroup: (id: number) => request<void>('DELETE', `/api/groups/${id}`),

  createList: (name: string, groupId: number | null) => request<List>('POST', '/api/lists', { name, groupId }),
  updateList: (id: number, patch: Partial<{ name: string; groupId: number | null; showCompleted: boolean; sortBy: SortBy; gameLookup: boolean }>) =>
    request<List>('PATCH', `/api/lists/${id}`, patch),
  deleteList: (id: number) => request<void>('DELETE', `/api/lists/${id}`),
  reorderSidebar: (layout: Layout) => request<void>('PUT', '/api/sidebar', { top: layout.top, groups: layout.children }),

  listTasks: (listId: number) => request<Task[]>('GET', `/api/lists/${listId}/tasks`),
  clearCompleted: (listId: number) => request<{ deleted: number }>('DELETE', `/api/lists/${listId}/completed`),
  important: () => request<Task[]>('GET', '/api/views/important'),
  planned: () => request<Task[]>('GET', '/api/views/planned'),
  myDay: (today: string) => request<Task[]>('GET', `/api/views/myday?today=${today}`),
  suggestions: (today: string) => request<MyDaySuggestions>('GET', `/api/views/myday/suggestions?today=${today}`),
  search: (q: string) => request<Task[]>('GET', `/api/search?q=${encodeURIComponent(q)}`),

  createTask: (listId: number, title: string, extra: { important?: boolean; dueDate?: string; myDay?: string } = {}) =>
    request<Task>('POST', `/api/lists/${listId}/tasks`, { title, ...extra }),
  task: (id: number) => request<TaskDetail>('GET', `/api/tasks/${id}`),
  updateTask: (
    id: number,
    patch: Partial<{
      title: string;
      note: string;
      important: boolean;
      dueDate: string | null;
      myDay: string | null;
      completed: boolean;
      listId: number;
    }>,
  ) => request<TaskDetail>('PATCH', `/api/tasks/${id}`, patch),
  gameLength: (id: number) => request<TaskDetail>('POST', `/api/tasks/${id}/game-length`),
  deleteTask: (id: number) => request<void>('DELETE', `/api/tasks/${id}`),

  addStep: (taskId: number, title: string) => request<Step>('POST', `/api/tasks/${taskId}/steps`, { title }),
  updateStep: (id: number, patch: Partial<{ title: string; completed: boolean }>) => request<Step>('PATCH', `/api/steps/${id}`, patch),
  deleteStep: (id: number) => request<void>('DELETE', `/api/steps/${id}`),
};
