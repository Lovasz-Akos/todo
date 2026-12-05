import type { AppState } from '../shared/types.ts';

export interface Item {
  type: 'list' | 'group';
  id: number;
}

// Ungrouped lists and groups share the top level; each group keeps its own list order.
export interface Layout {
  top: Item[];
  children: Record<number, number[]>;
}

export type Target = { kind: 'before' | 'after'; ref: Item } | { kind: 'into'; groupId: number } | { kind: 'end' };

export const sameItem = (a: Item, b: Item) => a.type === b.type && a.id === b.id;

export function buildLayout(state: AppState): Layout {
  const groupIds = new Set(state.groups.map((g) => g.id));
  const byPosition = <T extends { position: number; id: number }>(a: T, b: T) => a.position - b.position || a.id - b.id;
  const top = [
    ...state.lists
      .filter((l) => l.groupId === null || !groupIds.has(l.groupId))
      .sort(byPosition)
      .map((l) => ({ type: 'list' as const, id: l.id, position: l.position })),
    ...[...state.groups].sort(byPosition).map((g) => ({ type: 'group' as const, id: g.id, position: g.position })),
  ]
    .sort((a, b) => a.position - b.position)
    .map(({ type, id }) => ({ type, id }));
  const children: Record<number, number[]> = {};
  for (const g of state.groups) {
    children[g.id] = state.lists
      .filter((l) => l.groupId === g.id)
      .sort(byPosition)
      .map((l) => l.id);
  }
  return { top, children };
}

export function applyMove(layout: Layout, item: Item, target: Target): Layout {
  const top = layout.top.filter((i) => !sameItem(i, item));
  const children: Record<number, number[]> = {};
  for (const [g, ids] of Object.entries(layout.children)) {
    children[Number(g)] = item.type === 'list' ? ids.filter((id) => id !== item.id) : [...ids];
  }

  if (target.kind === 'end') top.push(item);
  else if (target.kind === 'into') {
    if (item.type === 'list') children[target.groupId]?.push(item.id);
  } else {
    const offset = target.kind === 'after' ? 1 : 0;
    const at = top.findIndex((i) => sameItem(i, target.ref));
    if (at >= 0) top.splice(at + offset, 0, item);
    else if (item.type === 'list' && target.ref.type === 'list') {
      for (const ids of Object.values(children)) {
        const i = ids.indexOf(target.ref.id);
        if (i >= 0) {
          ids.splice(i + offset, 0, item.id);
          break;
        }
      }
    }
  }
  return { top, children };
}

export function layoutToState(state: AppState, layout: Layout): AppState {
  const listPlace = new Map<number, { groupId: number | null; position: number }>();
  const groupPos = new Map<number, number>();
  layout.top.forEach((item, i) =>
    item.type === 'list' ? listPlace.set(item.id, { groupId: null, position: i + 1 }) : groupPos.set(item.id, i + 1),
  );
  for (const [g, ids] of Object.entries(layout.children)) {
    ids.forEach((id, i) => listPlace.set(id, { groupId: Number(g), position: i + 1 }));
  }
  return {
    ...state,
    groups: state.groups.map((g) => ({ ...g, position: groupPos.get(g.id) ?? g.position })),
    lists: state.lists.map((l) => ({ ...l, ...listPlace.get(l.id) })),
  };
}
