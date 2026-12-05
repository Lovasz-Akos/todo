import { useState } from 'react';
import type { AppState, Group, List } from '../shared/types.ts';
import type { View } from './route.ts';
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
}

export function Sidebar(props: Props) {
  const { state, view, onNavigate, onToggleGroup, onCreateList, onCreateGroup } = props;
  const [creating, setCreating] = useState<'list' | 'group' | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [query, setQuery] = useState(view.kind === 'search' ? view.q : '');

  const ungrouped = state.lists.filter((l) => l.groupId === null);
  const isActive = (v: View) =>
    v.kind === view.kind && (v.kind !== 'list' || (view.kind === 'list' && v.listId === view.listId));

  const listItem = (list: List) => (
    <li key={list.id}>
      <button
        type="button"
        className={`nav-item${isActive({ kind: 'list', listId: list.id }) ? ' active' : ''}`}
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

      <ul className="nav-list nav-lists">
        {ungrouped.map(listItem)}
        {state.groups.map((group) => {
          const lists = state.lists.filter((l) => l.groupId === group.id);
          return (
            <li key={group.id} className={`nav-group${group.collapsed ? ' collapsed' : ''}`}>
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
                <div className="group-head-row">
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
                  {lists.length ? lists.map(listItem) : <li className="nav-empty">No lists</li>}
                </ul>
              )}
            </li>
          );
        })}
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
