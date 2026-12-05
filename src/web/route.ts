export type View =
  | { kind: 'myday' }
  | { kind: 'list'; listId: number }
  | { kind: 'important' }
  | { kind: 'planned' }
  | { kind: 'search'; q: string };

export interface Route {
  view: View | null;
  taskId: number | null;
}

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const taskIndex = parts.indexOf('task');
  const taskId = taskIndex >= 0 ? Number(parts[taskIndex + 1]) || null : null;
  const head = taskIndex >= 0 ? parts.slice(0, taskIndex) : parts;
  let view: View | null = null;
  if (head[0] === 'list' && Number(head[1])) view = { kind: 'list', listId: Number(head[1]) };
  else if (head[0] === 'myday') view = { kind: 'myday' };
  else if (head[0] === 'important') view = { kind: 'important' };
  else if (head[0] === 'planned') view = { kind: 'planned' };
  else if (head[0] === 'search' && head[1]) view = { kind: 'search', q: head[1] };
  return { view, taskId };
}

export function toHash({ view, taskId }: Route): string {
  let hash = '#/';
  if (view?.kind === 'list') hash += `list/${view.listId}`;
  else if (view?.kind === 'search') hash += `search/${encodeURIComponent(view.q)}`;
  else if (view) hash += view.kind;
  if (taskId) hash += `/task/${taskId}`;
  return hash;
}
