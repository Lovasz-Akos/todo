import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppState, Group, SortBy, Task, TaskDetail } from '../shared/types.ts';
import { api } from './api.ts';
import { Sidebar } from './Sidebar.tsx';
import { TaskListView } from './TaskListView.tsx';
import { DetailPanel } from './DetailPanel.tsx';
import { parseHash, toHash, type Route, type View } from './route.ts';
import { todayIso } from './dates.ts';

const sameView = (a: View | null, b: View | null) => JSON.stringify(a) === JSON.stringify(b);

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash));
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowEdit, setRowEdit] = useState<Task | null>(null);
  const refreshTimer = useRef<number>(0);

  const onError = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  const refreshState = useCallback(() => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => api.state().then(setState).catch(onError), 150);
  }, [onError]);

  useEffect(() => {
    api.state().then(setState).catch(onError);
    const onHash = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [onError]);

  const navigate = useCallback((next: Route, replace = false) => {
    const hash = toHash(next);
    if (hash === location.hash) return;
    if (replace) history.replaceState(null, '', hash);
    else history.pushState(null, '', hash);
    setRoute(parseHash(hash));
  }, []);

  const view: View | null = route.view ?? (state?.lists[0] ? { kind: 'list', listId: state.lists[0].id } : null);
  const list = view?.kind === 'list' ? (state?.lists.find((l) => l.id === view.listId) ?? null) : null;
  const viewKey = JSON.stringify(view);

  useEffect(() => {
    if (!view) return;
    let cancelled = false;
    setTasks(null);
    const load =
      view.kind === 'list'
        ? api.listTasks(view.listId)
        : view.kind === 'important'
          ? api.important()
          : view.kind === 'planned'
            ? api.planned()
            : api.search(view.q);
    const delay = view.kind === 'search' ? 200 : 0;
    const timer = setTimeout(
      () =>
        load
          .then((t) => !cancelled && setTasks(t))
          .catch((err) => {
            if (cancelled) return;
            onError(err);
            setTasks([]);
          }),
      delay,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [viewKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && route.taskId) navigate({ view: route.view, taskId: null }, true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [route, navigate]);

  const listNames = useMemo(() => new Map(state?.lists.map((l) => [l.id, l.name]) ?? []), [state]);

  const patchTask = useCallback(
    (updated: Task | TaskDetail) => {
      setTasks((cur) => {
        if (!cur) return cur;
        const { steps: _steps, ...task } = updated as TaskDetail;
        if (view?.kind === 'list' && task.listId !== view.listId) return cur.filter((t) => t.id !== task.id);
        return cur.map((t) => (t.id === task.id ? task : t));
      });
      refreshState();
    },
    [viewKey, refreshState],
  );

  const quickUpdate = (task: Task, patch: { completed?: boolean; important?: boolean }) => {
    setTasks((cur) => cur?.map((t) => (t.id === task.id ? { ...t, ...patch } : t)) ?? cur);
    setRowEdit({ ...task, ...patch });
    api.updateTask(task.id, patch).then(patchTask).catch(onError);
  };

  if (!state) {
    return <div className="boot">{error ? `Couldn't reach the server: ${error}` : 'Loading…'}</div>;
  }

  const defaultList = state.lists[0];
  const title =
    view?.kind === 'list'
      ? (list?.name ?? 'List not found')
      : view?.kind === 'important'
        ? 'Important'
        : view?.kind === 'planned'
          ? 'Planned'
          : view?.kind === 'search'
            ? `Searching for “${view.q}”`
            : 'No lists yet';
  const sortBy: SortBy = list ? list.sortBy : view?.kind === 'planned' ? 'due' : 'manual';

  const quickAdd = (value: string) => {
    const targetId = view?.kind === 'list' ? view.listId : defaultList?.id;
    if (!targetId) return;
    const extra =
      view?.kind === 'important' ? { important: true } : view?.kind === 'planned' ? { dueDate: todayIso() } : {};
    api
      .createTask(targetId, value, extra)
      .then((task) => {
        setTasks((cur) => (cur ? [task, ...cur] : [task]));
        refreshState();
      })
      .catch(onError);
  };

  const updateList = (patch: Parameters<typeof api.updateList>[1]) => {
    if (!list) return;
    setState((s) => s && { ...s, lists: s.lists.map((l) => (l.id === list.id ? { ...l, ...patch } : l)) });
    api.updateList(list.id, patch).then(refreshState).catch(onError);
  };

  const toggleGroup = (group: Group) => {
    setState((s) => s && { ...s, groups: s.groups.map((g) => (g.id === group.id ? { ...g, collapsed: !g.collapsed } : g)) });
    api.updateGroup(group.id, { collapsed: !group.collapsed }).catch(onError);
  };

  const go = (next: View) => {
    setDrawerOpen(false);
    navigate({ view: next, taskId: null }, sameView(next, view) || (next.kind === 'search' && view?.kind === 'search'));
  };

  const panelOpen = route.taskId !== null;

  return (
    <div className={`app${panelOpen ? ' panel-open' : ''}${drawerOpen ? ' drawer-open' : ''}`}>
      <Sidebar
        state={state}
        view={view ?? { kind: 'important' }}
        onNavigate={go}
        onToggleGroup={toggleGroup}
        onCreateList={(name) =>
          api
            .createList(name, null)
            .then((l) => {
              setState((s) => s && { ...s, lists: [...s.lists, l] });
              go({ kind: 'list', listId: l.id });
            })
            .catch(onError)
        }
        onCreateGroup={(name) => api.createGroup(name).then(refreshState).catch(onError)}
        onRenameGroup={(group, name) => api.updateGroup(group.id, { name }).then(refreshState).catch(onError)}
        onDeleteGroup={(group) => {
          if (!confirm(`Delete the group "${group.name}"? Its lists are kept and move out of the group.`)) return;
          api.deleteGroup(group.id).then(refreshState).catch(onError);
        }}
      />
      <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} />

      <TaskListView
        title={title}
        list={list}
        groups={state.groups}
        tasks={view ? tasks : []}
        sortBy={sortBy}
        showListNames={view?.kind !== 'list'}
        listNames={listNames}
        selectedId={route.taskId}
        canAdd={!!(list ?? (view && view.kind !== 'search' && defaultList))}
        emptyText={
          view?.kind === 'search' ? 'No matching tasks' : view?.kind === 'list' ? 'No tasks yet. Add one above.' : 'Nothing here'
        }
        onMenu={() => setDrawerOpen(true)}
        onOpen={(task) => navigate({ view: route.view ?? view, taskId: task.id }, panelOpen)}
        onToggle={(task) => quickUpdate(task, { completed: !task.completed })}
        onStar={(task) => quickUpdate(task, { important: !task.important })}
        onQuickAdd={quickAdd}
        onUpdateList={updateList}
        onDeleteList={() => {
          if (!list) return;
          if (!confirm(`Delete the list "${list.name}" and all ${list.openCount} open tasks in it? This can't be undone.`)) return;
          api
            .deleteList(list.id)
            .then(() => {
              navigate({ view: null, taskId: null }, true);
              refreshState();
            })
            .catch(onError);
        }}
      />

      {route.taskId !== null && (
        <DetailPanel
          key={route.taskId}
          taskId={route.taskId}
          external={rowEdit}
          lists={state.lists}
          onChanged={patchTask}
          onDeleted={(id) => {
            setTasks((cur) => cur?.filter((t) => t.id !== id) ?? cur);
            navigate({ view: route.view, taskId: null }, true);
            refreshState();
          }}
          onClose={() => navigate({ view: route.view, taskId: null }, true)}
          onError={onError}
        />
      )}

      {error && (
        <div className="toast" role="alert">
          {error}
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
    </div>
  );
}
