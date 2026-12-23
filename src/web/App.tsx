import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppState, Group, Motion, MyDaySuggestions, SortBy, Task, TaskDetail } from '../shared/types.ts';
import { api } from './api.ts';
import { Sidebar } from './Sidebar.tsx';
import { layoutToState } from './sidebarOrder.ts';
import { TaskListView } from './TaskListView.tsx';
import { DetailPanel } from './DetailPanel.tsx';
import { parseHash, toHash, type Route, type View } from './route.ts';
import { formatLongDate, todayIso } from './dates.ts';
import { SettingsDialog } from './SettingsDialog.tsx';
import { getSettings, loadSettings } from './settings.ts';
import { burst, confetti, playFanfare, playSound } from './effects.ts';

const LEAVE_MS: Record<Motion, number> = { off: 0, subtle: 180, fancy: 500 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const sameView = (a: View | null, b: View | null) => JSON.stringify(a) === JSON.stringify(b);

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash));
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowEdit, setRowEdit] = useState<Task | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
  const [entering, setEntering] = useState<number | null>(null);
  const [today, setToday] = useState(todayIso);
  const [suggestions, setSuggestions] = useState<MyDaySuggestions | null>(null);
  const [myDayShowCompleted, setMyDayShowCompleted] = useState(true);
  const refreshTimer = useRef<number>(0);
  const todayRef = useRef(today);
  todayRef.current = today;
  const viewKindRef = useRef<string | null>(null);

  const onError = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  const refreshState = useCallback(() => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => {
      api.state(todayRef.current).then(setState).catch(onError);
      if (viewKindRef.current === 'myday') api.suggestions(todayRef.current).then(setSuggestions).catch(onError);
    }, 150);
  }, [onError]);

  // My Day belongs to the local calendar day, so notice midnight passing while the app stays open.
  useEffect(() => {
    const check = () => setToday((cur) => (cur === todayIso() ? cur : todayIso()));
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  useEffect(() => {
    loadSettings();
    api.state(todayRef.current).then(setState).catch(onError);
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

  const view: View = route.view ?? { kind: 'myday' };
  const list = view.kind === 'list' ? (state?.lists.find((l) => l.id === view.listId) ?? null) : null;
  const viewKey = JSON.stringify(view) + (view.kind === 'myday' ? today : '');
  viewKindRef.current = view.kind;

  useEffect(() => {
    refreshState();
  }, [today]);

  // Changes made on another device show up in the taskbar badge when this window is next brought back.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && refreshState();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshState]);

  const myDayCount = state?.myDayCount;
  useEffect(() => {
    if (myDayCount === undefined || !('setAppBadge' in navigator)) return;
    (myDayCount > 0 ? navigator.setAppBadge(myDayCount) : navigator.clearAppBadge()).catch(() => {});
  }, [myDayCount]);

  useEffect(() => {
    let cancelled = false;
    setTasks(null);
    setSuggestions(null);
    if (view.kind === 'myday')
      api
        .suggestions(today)
        .then((s) => !cancelled && setSuggestions(s))
        .catch(onError);
    const load =
      view.kind === 'myday'
        ? api.myDay(today)
        : view.kind === 'list'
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
        if (view.kind === 'list' && task.listId !== view.listId) return cur.filter((t) => t.id !== task.id);
        if (view.kind === 'myday') {
          if (task.myDay !== todayRef.current) return cur.filter((t) => t.id !== task.id);
          if (!cur.some((t) => t.id === task.id)) return [task, ...cur];
        }
        return cur.map((t) => (t.id === task.id ? task : t));
      });
      refreshState();
    },
    [viewKey, refreshState],
  );

  const celebrate = (task: Task, origin?: DOMRect) => {
    const settings = getSettings();
    playSound();
    if (settings.motion === 'fancy' && origin) burst(origin.left + origin.width / 2, origin.top + origin.height / 2);
    const clearedList =
      (view.kind === 'list' || view.kind === 'myday') && !tasks?.some((t) => !t.completed && t.id !== task.id);
    if (clearedList && settings.confetti) {
      setTimeout(() => {
        confetti();
        playFanfare();
      }, settings.motion === 'fancy' ? 300 : 0);
    }
  };

  const quickUpdate = (task: Task, patch: { completed?: boolean; important?: boolean }, origin?: DOMRect) => {
    const completing = patch.completed === true;
    const dropsOut = completing && view.kind !== 'search';
    const delay = dropsOut ? LEAVE_MS[getSettings().motion] : 0;
    if (completing) celebrate(task, origin);
    setRowEdit({ ...task, ...patch });
    if (delay) setLeaving((s) => new Set(s).add(task.id));
    else setTasks((cur) => cur?.map((t) => (t.id === task.id ? { ...t, ...patch } : t)) ?? cur);
    Promise.all([api.updateTask(task.id, patch), wait(delay)])
      .then(([updated]) => {
        if (dropsOut && view.kind !== 'list' && view.kind !== 'myday')
          setTasks((cur) => cur?.filter((t) => t.id !== updated.id) ?? cur);
        patchTask(updated);
      })
      .catch(onError)
      .finally(() => {
        if (delay)
          setLeaving((s) => {
            const next = new Set(s);
            next.delete(task.id);
            return next;
          });
      });
  };

  const addToMyDay = (task: Task) => {
    api
      .updateTask(task.id, { myDay: today })
      .then((updated) => {
        setSuggestions(
          (s) =>
            s && {
              leftover: s.leftover.filter((t) => t.id !== task.id),
              due: s.due.filter((t) => t.id !== task.id),
              upcoming: s.upcoming.filter((t) => t.id !== task.id),
            },
        );
        setEntering(task.id);
        setTimeout(() => setEntering((id) => (id === task.id ? null : id)), 400);
        patchTask(updated);
      })
      .catch(onError);
  };

  const clearCompleted = () => {
    if (!list) return;
    const count = tasks?.filter((t) => t.completed).length ?? 0;
    if (!count) return;
    if (!confirm(`Permanently delete ${count} completed task${count === 1 ? '' : 's'} in "${list.name}"? This can't be undone.`)) return;
    api
      .clearCompleted(list.id)
      .then(() => {
        const removed = new Set(tasks?.filter((t) => t.completed).map((t) => t.id));
        setTasks((cur) => cur?.filter((t) => !t.completed) ?? cur);
        if (route.taskId && removed.has(route.taskId)) navigate({ view: route.view, taskId: null }, true);
      })
      .catch(onError);
  };

  if (!state) {
    return <div className="boot">{error ? `Couldn't reach the server: ${error}` : 'Loading…'}</div>;
  }

  const defaultList = state.lists[0];
  const title =
    view.kind === 'myday'
      ? 'My Day'
      : view.kind === 'list'
        ? (list?.name ?? 'List not found')
        : view.kind === 'important'
          ? 'Important'
          : view.kind === 'planned'
            ? 'Planned'
            : `Searching for “${view.q}”`;
  const sortBy: SortBy | 'myday' = list ? list.sortBy : view.kind === 'myday' ? 'myday' : view.kind === 'planned' ? 'due' : 'manual';

  const quickAdd = (value: string) => {
    const targetId = view.kind === 'list' ? view.listId : defaultList?.id;
    if (!targetId) return;
    const extra =
      view.kind === 'myday'
        ? { myDay: today }
        : view.kind === 'important'
          ? { important: true }
          : view.kind === 'planned'
            ? { dueDate: today }
            : {};
    api
      .createTask(targetId, value, extra)
      .then((task) => {
        setTasks((cur) => (cur ? [task, ...cur] : [task]));
        setEntering(task.id);
        setTimeout(() => setEntering((id) => (id === task.id ? null : id)), 400);
        refreshState();
        if (state.gameLookupAvailable && state.lists.find((l) => l.id === targetId)?.gameLookup) lookUpGame(task.id);
      })
      .catch(onError);
  };

  // A miss is no reason to interrupt someone adding tasks; the Look up button in the details explains it.
  const lookUpGame = (taskId: number) => {
    api
      .gameLength(taskId)
      .then(({ steps: _steps, ...task }) => {
        setTasks((cur) => cur?.map((t) => (t.id === task.id ? task : t)) ?? cur);
        setRowEdit(task);
      })
      .catch(() => {});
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
        view={view}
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
        onOpenSettings={() => {
          setDrawerOpen(false);
          setSettingsOpen(true);
        }}
        onRenameGroup={(group, name) => api.updateGroup(group.id, { name }).then(refreshState).catch(onError)}
        onReorder={(layout) => {
          setState((s) => s && layoutToState(s, layout));
          api
            .reorderSidebar(layout)
            .then(refreshState)
            .catch((err) => {
              onError(err);
              refreshState();
            });
        }}
        onDeleteGroup={(group) => {
          if (!confirm(`Delete the group "${group.name}"? Its lists are kept and move out of the group.`)) return;
          api.deleteGroup(group.id).then(refreshState).catch(onError);
        }}
      />
      <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} />

      <TaskListView
        title={title}
        subtitle={view.kind === 'myday' ? formatLongDate(today) : undefined}
        list={list}
        gameLookupAvailable={state.gameLookupAvailable}
        groups={state.groups}
        tasks={tasks}
        sortBy={sortBy}
        today={today}
        groupCompleted={view.kind === 'list' || view.kind === 'myday'}
        completedOpen={list ? list.showCompleted : myDayShowCompleted}
        suggestions={view.kind === 'myday' ? suggestions : null}
        showListNames={view.kind !== 'list'}
        listNames={listNames}
        selectedId={route.taskId}
        leaving={leaving}
        entering={entering}
        canAdd={!!(list ?? (view.kind !== 'search' && defaultList))}
        emptyText={
          view.kind === 'myday'
            ? 'A fresh day. Add a task, or pick some from the suggestions.'
            : view.kind === 'search'
              ? 'No matching tasks'
              : view.kind === 'list'
                ? 'No tasks yet. Add one above.'
                : 'Nothing here'
        }
        allDoneText={view.kind === 'myday' ? 'Everything planned for today is done.' : 'Every task in this list is complete.'}
        onMenu={() => setDrawerOpen(true)}
        onOpen={(task) => navigate({ view: route.view ?? view, taskId: task.id }, panelOpen)}
        onToggle={(task, origin) => quickUpdate(task, { completed: !task.completed }, origin)}
        onStar={(task) => quickUpdate(task, { important: !task.important })}
        onQuickAdd={quickAdd}
        onUpdateList={updateList}
        onToggleCompleted={() =>
          list ? updateList({ showCompleted: !list.showCompleted }) : setMyDayShowCompleted((open) => !open)
        }
        onClearCompleted={list ? clearCompleted : null}
        onAddToMyDay={addToMyDay}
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
          today={today}
          lists={state.lists}
          gameLookupAvailable={state.gameLookupAvailable}
          onChanged={patchTask}
          onCelebrate={celebrate}
          onDeleted={(id) => {
            setTasks((cur) => cur?.filter((t) => t.id !== id) ?? cur);
            navigate({ view: route.view, taskId: null }, true);
            refreshState();
          }}
          onClose={() => navigate({ view: route.view, taskId: null }, true)}
          onError={onError}
        />
      )}

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} onError={onError} />}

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
