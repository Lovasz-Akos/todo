import { useMemo, useRef, useState } from 'react';
import type { AppState, Group, List } from '../shared/types.ts';
import type { View } from './route.ts';
import { applyMove, buildLayout, sameItem, type Item, type Layout, type Target } from './sidebarOrder.ts';
import {
  CalendarIcon,
  ChevronIcon,
  DotsIcon,
  FolderIcon,
  GearIcon,
  ListIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  SunIcon,
  TrashIcon,
} from './icons.tsx';

function GroupRename({ group, onDone, onDelete }: { group: Group; onDone: (name: string) => void; onDelete: () => void }) {
  const [name, setName] = useState(group.name);
  return (
    <form
      className="create-form group-rename"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(name.trim());
      }}
    >
      <input
        autoFocus
        value={name}
        aria-label="Group name"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onDone('')}
      />
      <button type="submit" className="chip">
        Save
      </button>
      <button type="button" className="icon-btn danger" aria-label={`Delete group ${group.name}`} onClick={onDelete}>
        <TrashIcon />
      </button>
    </form>
  );
}

interface Props {
  state: AppState;
  view: View;
  onNavigate: (view: View) => void;
  onToggleGroup: (group: Group) => void;
  onCreateList: (name: string) => void;
  onCreateGroup: (name: string) => void;
  onRenameGroup: (group: Group, name: string) => void;
  onDeleteGroup: (group: Group) => void;
  onOpenSettings: () => void;
  onReorder: (layout: Layout) => void;
}

const HOLD_MS = 400;
const TOUCH_SLOP = 8;
const MOUSE_SLOP = 6;
const EDGE = 40;

interface Drag {
  item: Item;
  el: HTMLElement;
  pointerId: number;
  x0: number;
  y0: number;
  grabY: number;
  active: boolean;
  timer: number;
  ghost: HTMLElement | null;
  target: Target | null;
  mark: { el: HTMLElement; cls: string } | null;
  scroll: number;
  x: number;
  y: number;
}

const parseItem = (value: string | undefined): Item | null => {
  const [type, id] = (value ?? '').split(':');
  return type === 'list' || type === 'group' ? { type, id: Number(id) } : null;
};

// Finds where the dragged item would land under the pointer and which element shows the drop indicator.
function dropAt(container: HTMLElement, x: number, y: number, item: Item, layout: Layout, groups: Map<number, Group>) {
  const hit = document.elementFromPoint(x, y);
  if (!hit || !container.contains(hit)) return null;
  const groupLi = hit.closest<HTMLElement>('[data-group-li]');
  const groupId = groupLi ? Number(groupLi.dataset.groupLi) : null;
  if (item.type === 'group' && groupId === item.id) return null;

  if (item.type === 'group' && groupLi && groupId !== null) {
    const r = groupLi.getBoundingClientRect();
    const where = y < r.top + r.height / 2 ? 'before' : 'after';
    return { target: { kind: where, ref: { type: 'group', id: groupId } } as Target, mark: { el: groupLi, cls: `drop-${where}` } };
  }

  const into = hit.closest<HTMLElement>('[data-into]');
  if (into) return { target: { kind: 'into', groupId: Number(into.dataset.into) } as Target, mark: { el: into, cls: 'drop-into' } };

  const el = hit.closest<HTMLElement>('[data-drag]');
  const over = parseItem(el?.dataset.drag);
  if (!el || !over) {
    const last = layout.top.at(-1);
    if (last && sameItem(last, item)) return null;
    const end = container.querySelector<HTMLElement>('[data-end]')!;
    return { target: { kind: 'end' } as Target, mark: { el: end, cls: 'drop-before' } };
  }
  if (sameItem(over, item)) return null;

  const r = el.getBoundingClientRect();
  const f = (y - r.top) / r.height;
  if (over.type === 'group') {
    const collapsed = groups.get(over.id)?.collapsed;
    if (f < 0.25) return { target: { kind: 'before', ref: over } as Target, mark: { el: groupLi!, cls: 'drop-before' } };
    if (collapsed && f > 0.75) return { target: { kind: 'after', ref: over } as Target, mark: { el: groupLi!, cls: 'drop-after' } };
    return { target: { kind: 'into', groupId: over.id } as Target, mark: { el, cls: 'drop-into' } };
  }
  const where = f < 0.5 ? 'before' : 'after';
  return { target: { kind: where, ref: over } as Target, mark: { el, cls: `drop-${where}` } };
}

export function Sidebar(props: Props) {
  const { state, view, onNavigate, onToggleGroup, onCreateList, onCreateGroup } = props;
  const [creating, setCreating] = useState<'list' | 'group' | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [query, setQuery] = useState(view.kind === 'search' ? view.q : '');
  const [dragging, setDragging] = useState<Item | null>(null);

  const layout = useMemo(() => buildLayout(state), [state]);
  const listsById = useMemo(() => new Map(state.lists.map((l) => [l.id, l])), [state.lists]);
  const groupsById = useMemo(() => new Map(state.groups.map((g) => [g.id, g])), [state.groups]);

  const containerRef = useRef<HTMLUListElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const latest = useRef({ layout, groupsById, onReorder: props.onReorder });
  latest.current = { layout, groupsById, onReorder: props.onReorder };

  const startDrag = (e: React.PointerEvent<HTMLUListElement>) => {
    if (e.button !== 0 || dragRef.current) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-drag]');
    const item = parseItem(el?.dataset.drag);
    if (!el || !item || (e.target as HTMLElement).closest('input, .group-edit')) return;
    const container = containerRef.current!;
    const touch = e.pointerType !== 'mouse';

    const drag: Drag = {
      item,
      el,
      pointerId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      grabY: e.clientY - el.getBoundingClientRect().top,
      active: false,
      timer: 0,
      ghost: null,
      target: null,
      mark: null,
      scroll: 0,
      x: e.clientX,
      y: e.clientY,
    };
    dragRef.current = drag;

    const setMark = (mark: Drag['mark']) => {
      if (drag.mark?.el === mark?.el && drag.mark?.cls === mark?.cls) return;
      drag.mark?.el.classList.remove(drag.mark.cls);
      mark?.el.classList.add(mark.cls);
      drag.mark = mark;
    };

    const update = () => {
      if (drag.ghost) drag.ghost.style.transform = `translateY(${drag.y - drag.grabY}px)`;
      const found = dropAt(container, drag.x, drag.y, drag.item, latest.current.layout, latest.current.groupsById);
      drag.target = found?.target ?? null;
      setMark(found?.mark ?? null);
    };

    const activate = () => {
      drag.active = true;
      navigator.vibrate?.(15);
      const r = el.getBoundingClientRect();
      const ghost = el.cloneNode(true) as HTMLElement;
      ghost.classList.add('drag-ghost');
      ghost.style.left = `${r.left + 16}px`;
      ghost.style.width = `${r.width}px`;
      document.body.append(ghost);
      drag.ghost = ghost;
      setDragging(item);
      drag.scroll = window.setInterval(() => {
        const box = container.getBoundingClientRect();
        const dy = drag.y < box.top + EDGE ? -1 : drag.y > box.bottom - EDGE ? 1 : 0;
        if (!dy) return;
        container.scrollTop += dy * 8;
        update();
      }, 16);
      update();
    };

    const finish = (drop: boolean) => {
      clearTimeout(drag.timer);
      clearInterval(drag.scroll);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('contextmenu', onContextMenu);
      setMark(null);
      drag.ghost?.remove();
      dragRef.current = null;
      if (!drag.active) return;
      setDragging(null);
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      if (!drop || !drag.target) return;
      const { layout: current, onReorder } = latest.current;
      const next = applyMove(current, drag.item, drag.target);
      if (JSON.stringify(next) !== JSON.stringify(current)) onReorder(next);
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== drag.pointerId) return;
      drag.x = ev.clientX;
      drag.y = ev.clientY;
      if (drag.active) return update();
      const moved = Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0);
      if (touch && moved > TOUCH_SLOP) finish(false);
      else if (!touch && moved > MOUSE_SLOP) activate();
    };
    const onUp = (ev: PointerEvent) => ev.pointerId === drag.pointerId && finish(true);
    const onCancel = () => finish(false);
    // Once a touch drag is live, stop the browser from scrolling the page instead.
    const onTouchMove = (ev: TouchEvent) => drag.active && ev.cancelable && ev.preventDefault();
    const onContextMenu = (ev: Event) => ev.preventDefault();

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('contextmenu', onContextMenu);
    if (touch) drag.timer = window.setTimeout(activate, HOLD_MS);
  };

  const isActive = (v: View) =>
    v.kind === view.kind && (v.kind !== 'list' || (view.kind === 'list' && v.listId === view.listId));

  const isDragged = (item: Item) => dragging !== null && sameItem(dragging, item);

  const listItem = (list: List) => (
    <li key={list.id}>
      <button
        type="button"
        data-drag={`list:${list.id}`}
        className={`nav-item${isActive({ kind: 'list', listId: list.id }) ? ' active' : ''}${
          isDragged({ type: 'list', id: list.id }) ? ' dragged' : ''
        }`}
        onClick={() => onNavigate({ kind: 'list', listId: list.id })}
      >
        <ListIcon />
        <span className="nav-label">{list.name}</span>
        {list.openCount > 0 && <span className="nav-count">{list.openCount}</span>}
      </button>
    </li>
  );

  const submit = () => {
    const value = name.trim();
    if (value) (creating === 'group' ? onCreateGroup : onCreateList)(value);
    setCreating(null);
    setName('');
  };

  return (
    <nav className="sidebar" aria-label="Lists">
      <form
        className="search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) onNavigate({ kind: 'search', q: query.trim() });
        }}
      >
        <SearchIcon />
        <input
          type="search"
          value={query}
          placeholder="Search"
          aria-label="Search tasks"
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim()) onNavigate({ kind: 'search', q: e.target.value.trim() });
          }}
        />
      </form>

      <ul className="nav-list">
        <li>
          <button
            type="button"
            className={`nav-item${isActive({ kind: 'myday' }) ? ' active' : ''}`}
            onClick={() => onNavigate({ kind: 'myday' })}
          >
            <SunIcon />
            <span className="nav-label">My Day</span>
            {state.myDayCount > 0 && <span className="nav-count">{state.myDayCount}</span>}
          </button>
        </li>
        <li>
          <button
            type="button"
            className={`nav-item${isActive({ kind: 'important' }) ? ' active' : ''}`}
            onClick={() => onNavigate({ kind: 'important' })}
          >
            <StarIcon size={18} filled={false} />
            <span className="nav-label">Important</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            className={`nav-item${isActive({ kind: 'planned' }) ? ' active' : ''}`}
            onClick={() => onNavigate({ kind: 'planned' })}
          >
            <CalendarIcon />
            <span className="nav-label">Planned</span>
          </button>
        </li>
      </ul>

      <div className="nav-divider" />

      <ul
        ref={containerRef}
        className={`nav-list nav-lists${dragging ? ' is-dragging' : ''}`}
        onPointerDown={startDrag}
        onClickCapture={(e) => {
          if (!suppressClick.current) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {layout.top.map((item) => {
          if (item.type === 'list') return listItem(listsById.get(item.id)!);
          const group = groupsById.get(item.id)!;
          const lists = layout.children[group.id].map((id) => listsById.get(id)!);
          return (
            <li
              key={`g${group.id}`}
              data-group-li={group.id}
              className={`nav-group${group.collapsed ? ' collapsed' : ''}${isDragged(item) ? ' dragged' : ''}`}
            >
              {renamingGroup === group.id ? (
                <GroupRename
                  group={group}
                  onDone={(value) => {
                    setRenamingGroup(null);
                    if (value && value !== group.name) props.onRenameGroup(group, value);
                  }}
                  onDelete={() => {
                    setRenamingGroup(null);
                    props.onDeleteGroup(group);
                  }}
                />
              ) : (
                <div className="group-head-row" data-drag={`group:${group.id}`}>
                  <button
                    type="button"
                    className="nav-item group-head"
                    aria-expanded={!group.collapsed}
                    onClick={() => onToggleGroup(group)}
                  >
                    <FolderIcon />
                    <span className="nav-label">{group.name}</span>
                    <span className="group-chevron">
                      <ChevronIcon />
                    </span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn subtle group-edit"
                    aria-label={`Edit group ${group.name}`}
                    title="Rename or delete group"
                    onClick={() => setRenamingGroup(group.id)}
                  >
                    <DotsIcon size={18} />
                  </button>
                </div>
              )}
              {!group.collapsed && (
                <ul className="nav-list group-lists">
                  {lists.length ? (
                    lists.map(listItem)
                  ) : (
                    <li className="nav-empty" data-into={group.id}>
                      No lists
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
        <li className="nav-end" data-end aria-hidden="true" />
      </ul>

      <div className="sidebar-footer">
        {creating ? (
          <form
            className="create-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <input
              autoFocus
              value={name}
              placeholder={creating === 'group' ? 'Group name' : 'List name'}
              onChange={(e) => setName(e.target.value)}
              onBlur={submit}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setName('');
                  setCreating(null);
                }
              }}
            />
          </form>
        ) : (
          <>
            <button type="button" className="new-btn" onClick={() => setCreating('list')}>
              <PlusIcon size={18} /> New list
            </button>
            <button type="button" className="icon-btn" onClick={() => setCreating('group')} aria-label="New group" title="New group">
              <FolderIcon />
            </button>
            <button type="button" className="icon-btn" onClick={props.onOpenSettings} aria-label="Settings" title="Settings">
              <GearIcon />
            </button>
          </>
        )}
      </div>
    </nav>
  );
}
