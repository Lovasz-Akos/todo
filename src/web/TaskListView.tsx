import { useEffect, useRef, useState } from 'react';
import type { Group, List, SortBy, Task } from '../shared/types.ts';
import { TaskRow } from './TaskRow.tsx';
import { SORT_LABELS, sortCompleted, sortTasks } from './sort.ts';
import { CheckIcon, ChevronIcon, DotsIcon, MenuIcon, PlusIcon } from './icons.tsx';

interface Props {
  title: string;
  list: List | null;
  groups: Group[];
  tasks: Task[] | null;
  sortBy: SortBy;
  showListNames: boolean;
  listNames: Map<number, string>;
  selectedId: number | null;
  leaving: ReadonlySet<number>;
  entering: number | null;
  canAdd: boolean;
  emptyText: string;
  onMenu: () => void;
  onOpen: (task: Task) => void;
  onToggle: (task: Task, origin: DOMRect) => void;
  onStar: (task: Task) => void;
  onQuickAdd: (title: string) => void;
  onUpdateList: (patch: Partial<{ name: string; groupId: number | null; showCompleted: boolean; sortBy: SortBy }>) => void;
  onDeleteList: () => void;
  onClearCompleted: () => void;
}

export function TaskListView(props: Props) {
  const { title, list, tasks, sortBy, selectedId, listNames, showListNames } = props;
  const [draft, setDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(title);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setName(title);
    setRenaming(false);
    setMenuOpen(false);
  }, [title, list?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  const open = sortTasks((tasks ?? []).filter((t) => !t.completed), sortBy);
  const completed = list ? sortCompleted((tasks ?? []).filter((t) => t.completed)) : [];
  const inline = list ? open : sortTasks(tasks ?? [], sortBy);

  const row = (task: Task) => (
    <TaskRow
      key={task.id}
      task={task}
      selected={task.id === selectedId}
      leaving={props.leaving.has(task.id)}
      entering={task.id === props.entering}
      listName={showListNames ? listNames.get(task.listId) : undefined}
      onOpen={() => props.onOpen(task)}
      onToggle={(origin) => props.onToggle(task, origin)}
      onStar={() => props.onStar(task)}
    />
  );

  const saveName = () => {
    setRenaming(false);
    const trimmed = name.trim();
    if (trimmed && trimmed !== title) props.onUpdateList({ name: trimmed });
    else setName(title);
  };

  return (
    <main className="list-view">
      <header className="list-header">
        <button type="button" className="icon-btn menu-btn" onClick={props.onMenu} aria-label="Show lists">
          <MenuIcon />
        </button>
        {renaming ? (
          <input
            className="list-title-input"
            autoFocus
            value={name}
            aria-label="List name"
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                setName(title);
                setRenaming(false);
              }
            }}
          />
        ) : (
          <h1 className="list-title">{title}</h1>
        )}
        {list && (
          <div className="list-menu" ref={menuRef}>
            <span className="sort-badge" title="Sort order">
              {sortBy !== 'manual' && SORT_LABELS[sortBy]}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label="List options"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <DotsIcon />
            </button>
            {menuOpen && (
              <div className="menu" role="menu">
                <div className="menu-heading">Sort by</div>
                {(Object.keys(SORT_LABELS) as SortBy[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sortBy === s}
                    className="menu-item"
                    onClick={() => {
                      props.onUpdateList({ sortBy: s });
                      setMenuOpen(false);
                    }}
                  >
                    <span className="menu-mark">{sortBy === s ? '●' : ''}</span>
                    {SORT_LABELS[s]}
                  </button>
                ))}
                <div className="menu-sep" />
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={list.showCompleted}
                  className="menu-item"
                  onClick={() => {
                    props.onUpdateList({ showCompleted: !list.showCompleted });
                    setMenuOpen(false);
                  }}
                >
                  <span className="menu-mark" />
                  {list.showCompleted ? 'Hide completed tasks' : 'Show completed tasks'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  disabled={completed.length === 0}
                  onClick={() => {
                    setMenuOpen(false);
                    props.onClearCompleted();
                  }}
                >
                  <span className="menu-mark" />
                  Clear completed tasks{completed.length ? ` (${completed.length})` : ''}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    setRenaming(true);
                    setMenuOpen(false);
                  }}
                >
                  <span className="menu-mark" />
                  Rename list
                </button>
                <label className="menu-item menu-select">
                  <span className="menu-mark" />
                  Group
                  <select
                    value={list.groupId ?? ''}
                    onChange={(e) => {
                      props.onUpdateList({ groupId: e.target.value ? Number(e.target.value) : null });
                      setMenuOpen(false);
                    }}
                  >
                    <option value="">None</option>
                    {props.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="menu-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item danger"
                  onClick={() => {
                    setMenuOpen(false);
                    props.onDeleteList();
                  }}
                >
                  <span className="menu-mark" />
                  Delete list
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {props.canAdd && (
        <form
          className="quick-add"
          onSubmit={(e) => {
            e.preventDefault();
            const value = draft.trim();
            if (!value) return;
            props.onQuickAdd(value);
            setDraft('');
          }}
        >
          <PlusIcon />
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a task" aria-label="Add a task" />
        </form>
      )}

      <div className="task-scroll">
        {tasks === null ? (
          <div className="empty">Loading…</div>
        ) : (
          <>
            <ul className="task-list">{inline.map(row)}</ul>
            {inline.length === 0 && completed.length === 0 && <div className="empty">{props.emptyText}</div>}
            {list && inline.length === 0 && completed.length > 0 && (
              <div className="all-done">
                <span className="all-done-badge">
                  <CheckIcon size={30} />
                </span>
                <strong>All done</strong>
                <span>Every task in this list is complete.</span>
              </div>
            )}
            {list && completed.length > 0 && (
              <section className="completed-section">
                <div className="completed-bar">
                  <button
                    type="button"
                    className={`completed-toggle${list.showCompleted ? ' open' : ''}`}
                    aria-expanded={list.showCompleted}
                    onClick={() => props.onUpdateList({ showCompleted: !list.showCompleted })}
                  >
                    <ChevronIcon />
                    Completed <span className="completed-count">{completed.length}</span>
                  </button>
                  <button type="button" className="clear-btn" onClick={props.onClearCompleted}>
                    Clear
                  </button>
                </div>
                {list.showCompleted && <ul className="task-list">{completed.map(row)}</ul>}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
