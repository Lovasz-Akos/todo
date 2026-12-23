import { useEffect, useRef, useState } from 'react';
import type { Group, List, MyDaySuggestions, SortBy, Task } from '../shared/types.ts';
import { TaskRow } from './TaskRow.tsx';
import { SORT_LABELS, sortCompleted, sortTasks } from './sort.ts';
import { CheckIcon, ChevronIcon, DotsIcon, MenuIcon, PlusIcon, SunIcon } from './icons.tsx';
import { formatDue } from './dates.ts';

interface Props {
  title: string;
  subtitle?: string;
  list: List | null;
  gameLookupAvailable: boolean;
  groups: Group[];
  tasks: Task[] | null;
  sortBy: SortBy | 'myday';
  today: string;
  groupCompleted: boolean;
  completedOpen: boolean;
  suggestions: MyDaySuggestions | null;
  showListNames: boolean;
  listNames: Map<number, string>;
  selectedId: number | null;
  leaving: ReadonlySet<number>;
  entering: number | null;
  canAdd: boolean;
  emptyText: string;
  allDoneText: string;
  onMenu: () => void;
  onOpen: (task: Task) => void;
  onToggle: (task: Task, origin: DOMRect) => void;
  onStar: (task: Task) => void;
  onQuickAdd: (title: string) => void;
  onUpdateList: (patch: Partial<{ name: string; groupId: number | null; showCompleted: boolean; sortBy: SortBy; gameLookup: boolean }>) => void;
  onDeleteList: () => void;
  onToggleCompleted: () => void;
  onClearCompleted: (() => void) | null;
  onAddToMyDay: (task: Task) => void;
}

export function TaskListView(props: Props) {
  const { title, list, tasks, sortBy, selectedId, listNames, showListNames } = props;
  const [draft, setDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(title);
  const [suggestOpen, setSuggestOpen] = useState<boolean | null>(null);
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

  const grouped = props.groupCompleted;
  const open = sortTasks((tasks ?? []).filter((t) => !t.completed), sortBy);
  const completed = grouped ? sortCompleted((tasks ?? []).filter((t) => t.completed)) : [];
  const inline = grouped ? open : sortTasks(tasks ?? [], sortBy);
  const suggestionCount = props.suggestions
    ? props.suggestions.leftover.length + props.suggestions.due.length + props.suggestions.upcoming.length
    : 0;
  const showSuggestions = !!props.suggestions && (suggestOpen ?? (tasks !== null && open.length === 0));

  const row = (task: Task) => (
    <TaskRow
      key={task.id}
      task={task}
      selected={task.id === selectedId}
      leaving={props.leaving.has(task.id)}
      entering={task.id === props.entering}
      inMyDay={sortBy !== 'myday' && task.myDay === props.today && !task.completed}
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
          <div className="list-heading">
            <h1 className="list-title">{title}</h1>
            {props.subtitle && <div className="list-subtitle">{props.subtitle}</div>}
          </div>
        )}
        {props.suggestions && (
          <button
            type="button"
            className={`suggest-btn${showSuggestions ? ' on' : ''}`}
            aria-expanded={showSuggestions}
            onClick={() => setSuggestOpen(!showSuggestions)}
          >
            <SunIcon size={17} />
            Suggestions
            {suggestionCount > 0 && <span className="suggest-count">{suggestionCount}</span>}
          </button>
        )}
        {list && (
          <div className="list-menu" ref={menuRef}>
            <span className="sort-badge" title="Sort order">
              {sortBy !== 'manual' && sortBy !== 'myday' && SORT_LABELS[sortBy]}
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
                {props.gameLookupAvailable && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={list.gameLookup}
                    className="menu-item"
                    onClick={() => {
                      props.onUpdateList({ gameLookup: !list.gameLookup });
                      setMenuOpen(false);
                    }}
                  >
                    <span className="menu-mark">{list.gameLookup ? '●' : ''}</span>
                    Look up game length
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  disabled={completed.length === 0}
                  onClick={() => {
                    setMenuOpen(false);
                    props.onClearCompleted?.();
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
            {grouped && inline.length === 0 && completed.length > 0 && (
              <div className="all-done">
                <span className="all-done-badge">
                  <CheckIcon size={30} />
                </span>
                <strong>All done</strong>
                <span>{props.allDoneText}</span>
              </div>
            )}
            {grouped && completed.length > 0 && (
              <section className="completed-section">
                <div className="completed-bar">
                  <button
                    type="button"
                    className={`completed-toggle${props.completedOpen ? ' open' : ''}`}
                    aria-expanded={props.completedOpen}
                    onClick={props.onToggleCompleted}
                  >
                    <ChevronIcon />
                    Completed <span className="completed-count">{completed.length}</span>
                  </button>
                  {props.onClearCompleted && (
                    <button type="button" className="clear-btn" onClick={props.onClearCompleted}>
                      Clear
                    </button>
                  )}
                </div>
                {props.completedOpen && <ul className="task-list">{completed.map(row)}</ul>}
              </section>
            )}
            {showSuggestions && props.suggestions && (
              <Suggestions
                suggestions={props.suggestions}
                listNames={listNames}
                onOpen={props.onOpen}
                onAdd={props.onAddToMyDay}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}

function Suggestions({
  suggestions,
  listNames,
  onOpen,
  onAdd,
}: {
  suggestions: MyDaySuggestions;
  listNames: Map<number, string>;
  onOpen: (task: Task) => void;
  onAdd: (task: Task) => void;
}) {
  const sections: [string, Task[]][] = [
    ['Due today or overdue', suggestions.due],
    ['Left over from earlier days', suggestions.leftover],
    ['Coming up this week', suggestions.upcoming],
  ];
  const any = sections.some(([, tasks]) => tasks.length > 0);
  return (
    <section className="suggestions" aria-label="Suggestions for My Day">
      {!any && <div className="empty">No suggestions right now. Add tasks from any list with the sun button in their details.</div>}
      {sections
        .filter(([, tasks]) => tasks.length > 0)
        .map(([heading, tasks]) => (
          <div key={heading} className="suggest-group">
            <h2 className="suggest-heading">{heading}</h2>
            <ul className="task-list">
              {tasks.map((task) => {
                const due = task.dueDate ? formatDue(task.dueDate) : null;
                return (
                  <li key={task.id} className="task-row suggest-row" onClick={() => onOpen(task)}>
                    <div className="task-body">
                      <div className="task-title">{task.title}</div>
                      <div className="task-meta">
                        <span>{listNames.get(task.listId)}</span>
                        {due && <span className={due.overdue ? 'overdue' : undefined}>{due.label}</span>}
                        {task.myDay && !due && <span>In My Day {formatDue(task.myDay).label.toLowerCase()}</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="add-hit"
                      aria-label={`Add "${task.title}" to My Day`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onAdd(task);
                      }}
                    >
                      <PlusIcon />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
    </section>
  );
}
