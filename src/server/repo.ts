import { transaction, type Db } from './db.ts';
import type {
  AppState,
  Group,
  ImportedTaskSnapshot,
  ImportPayload,
  ImportResult,
  List,
  MyDaySuggestions,
  SortBy,
  Step,
  Task,
  TaskDetail,
} from '../shared/types.ts';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const SORTS: SortBy[] = ['manual', 'importance', 'due', 'title', 'created'];

const CAN_ACCESS_LIST = `(l.owner_id = ? OR EXISTS (SELECT 1 FROM list_members m WHERE m.list_id = l.id AND m.user_id = ?))`;

const TASK_SELECT = `
  SELECT t.*,
    (SELECT count(*) FROM steps s WHERE s.task_id = t.id) AS steps_total,
    (SELECT count(*) FROM steps s WHERE s.task_id = t.id AND s.completed = 1) AS steps_done
  FROM tasks t JOIN lists l ON l.id = t.list_id`;

type Row = Record<string, any>;

const now = () => new Date().toISOString();

function toGroup(r: Row): Group {
  return { id: r.id, name: r.name, position: r.position, collapsed: !!r.collapsed };
}

function toList(r: Row): List {
  return {
    id: r.id,
    groupId: r.group_id,
    name: r.name,
    position: r.position,
    showCompleted: !!r.show_completed,
    sortBy: r.sort_by,
    gameLookup: !!r.game_lookup,
    openCount: r.open_count ?? 0,
  };
}

function toTask(r: Row): Task {
  return {
    id: r.id,
    listId: r.list_id,
    title: r.title,
    note: r.note,
    important: !!r.important,
    dueDate: r.due_date,
    completed: !!r.completed,
    completedAt: r.completed_at,
    createdAt: r.created_at,
    position: r.position,
    myDay: r.my_day,
    myDayAt: r.my_day_at,
    stepsTotal: r.steps_total ?? 0,
    stepsDone: r.steps_done ?? 0,
  };
}

function toStep(r: Row): Step {
  return { id: r.id, taskId: r.task_id, title: r.title, completed: !!r.completed, position: r.position };
}

function cleanTitle(title: unknown): string {
  if (typeof title !== 'string' || !title.trim()) throw new HttpError(400, 'Title is required');
  return title.trim();
}

function cleanDate(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  throw new HttpError(400, 'Dates must be YYYY-MM-DD');
}

export class Repo {
  private readonly db: Db;
  private readonly gameLookupAvailable: boolean;
  constructor(db: Db, gameLookupAvailable: boolean) {
    this.db = db;
    this.gameLookupAvailable = gameLookupAvailable;
  }

  private one(sql: string, ...params: any[]): Row | undefined {
    return this.db.prepare(sql).get(...params) as Row | undefined;
  }

  private all(sql: string, ...params: any[]): Row[] {
    return this.db.prepare(sql).all(...params) as Row[];
  }

  private run(sql: string, ...params: any[]) {
    return this.db.prepare(sql).run(...params);
  }

  private requireList(userId: number, listId: number, ownerOnly = false): Row {
    const list = this.one(
      `SELECT l.* FROM lists l WHERE l.id = ? AND ${ownerOnly ? 'l.owner_id = ?' : CAN_ACCESS_LIST}`,
      listId,
      userId,
      ...(ownerOnly ? [] : [userId]),
    );
    if (!list) throw new HttpError(404, 'List not found');
    return list;
  }

  private requireTask(userId: number, taskId: number): Row {
    const task = this.one(`${TASK_SELECT} WHERE t.id = ? AND ${CAN_ACCESS_LIST}`, taskId, userId, userId);
    if (!task) throw new HttpError(404, 'Task not found');
    return task;
  }

  private requireStep(userId: number, stepId: number): Row {
    const step = this.one(
      `SELECT s.* FROM steps s JOIN tasks t ON t.id = s.task_id JOIN lists l ON l.id = t.list_id WHERE s.id = ? AND ${CAN_ACCESS_LIST}`,
      stepId,
      userId,
      userId,
    );
    if (!step) throw new HttpError(404, 'Step not found');
    return step;
  }

  private requireGroup(userId: number, groupId: number): Row {
    const group = this.one('SELECT * FROM groups WHERE id = ? AND owner_id = ?', groupId, userId);
    if (!group) throw new HttpError(404, 'Group not found');
    return group;
  }

  // Stored as an opaque JSON object; the client fills in defaults and ignores unknown keys.
  getSettings(userId: number): Record<string, unknown> {
    const row = this.one('SELECT settings FROM users WHERE id = ?', userId);
    if (!row) throw new HttpError(404, 'User not found');
    return JSON.parse(row.settings);
  }

  saveSettings(userId: number, body: unknown): Record<string, unknown> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Settings must be an object');
    const json = JSON.stringify(body);
    if (json.length > 8192) throw new HttpError(400, 'Settings are too large');
    this.run('UPDATE users SET settings = ? WHERE id = ?', json, userId);
    return this.getSettings(userId);
  }

  getState(userId: number, today: string | null): AppState {
    const groups = this.all('SELECT * FROM groups WHERE owner_id = ? ORDER BY position, id', userId).map(toGroup);
    const lists = this.all(
      `SELECT l.*, (SELECT count(*) FROM tasks t WHERE t.list_id = l.id AND t.completed = 0) AS open_count
       FROM lists l WHERE ${CAN_ACCESS_LIST} ORDER BY l.position, l.id`,
      userId,
      userId,
    ).map(toList);
    const { n } = this.one(
      `SELECT count(*) AS n FROM tasks t JOIN lists l ON l.id = t.list_id WHERE t.my_day = ? AND t.completed = 0 AND ${CAN_ACCESS_LIST}`,
      today,
      userId,
      userId,
    )!;
    return { groups, lists, myDayCount: n, gameLookupAvailable: this.gameLookupAvailable };
  }

  myDayTasks(userId: number, today: string): Task[] {
    return this.all(`${TASK_SELECT} WHERE t.my_day = ? AND ${CAN_ACCESS_LIST} ORDER BY t.my_day_at DESC, t.id DESC`, today, userId, userId).map(
      toTask,
    );
  }

  myDaySuggestions(userId: number, today: string): MyDaySuggestions {
    const open = `t.completed = 0 AND (t.my_day IS NULL OR t.my_day != ?) AND ${CAN_ACCESS_LIST}`;
    const due = this.all(`${TASK_SELECT} WHERE t.due_date <= ? AND ${open} ORDER BY t.due_date, t.position`, today, today, userId, userId);
    const upcoming = this.all(
      `${TASK_SELECT} WHERE t.due_date > ? AND t.due_date <= date(?, '+7 days') AND ${open} ORDER BY t.due_date, t.position`,
      today,
      today,
      today,
      userId,
      userId,
    );
    const leftover = this.all(
      `${TASK_SELECT} WHERE t.my_day < ? AND (t.due_date IS NULL OR t.due_date > date(?, '+7 days')) AND ${open}
       ORDER BY t.my_day DESC, t.my_day_at DESC LIMIT 50`,
      today,
      today,
      today,
      userId,
      userId,
    );
    return { leftover: leftover.map(toTask), due: due.map(toTask), upcoming: upcoming.map(toTask) };
  }

  private nextPosition(userId: number, groupId: number | null): number {
    if (groupId !== null) return this.one('SELECT coalesce(max(position), 0) + 1 AS pos FROM lists WHERE group_id = ?', groupId)!.pos;
    return this.one(
      `SELECT coalesce(max(p), 0) + 1 AS pos FROM (
         SELECT position AS p FROM lists WHERE owner_id = ? AND group_id IS NULL
         UNION ALL SELECT position FROM groups WHERE owner_id = ?)`,
      userId,
      userId,
    )!.pos;
  }

  createGroup(userId: number, body: { name?: unknown }): Group {
    const name = cleanTitle(body.name);
    const pos = this.nextPosition(userId, null);
    const { lastInsertRowid } = this.run('INSERT INTO groups (owner_id, name, position) VALUES (?, ?, ?)', userId, name, pos);
    return toGroup(this.requireGroup(userId, Number(lastInsertRowid)));
  }

  updateGroup(userId: number, groupId: number, body: { name?: unknown; collapsed?: unknown }): Group {
    this.requireGroup(userId, groupId);
    if (body.name !== undefined) this.run('UPDATE groups SET name = ? WHERE id = ?', cleanTitle(body.name), groupId);
    if (body.collapsed !== undefined) this.run('UPDATE groups SET collapsed = ? WHERE id = ?', body.collapsed ? 1 : 0, groupId);
    return toGroup(this.requireGroup(userId, groupId));
  }

  deleteGroup(userId: number, groupId: number): void {
    const group = this.requireGroup(userId, groupId);
    transaction(this.db, () => {
      const lists = this.all('SELECT id FROM lists WHERE group_id = ? ORDER BY position, id', groupId);
      lists.forEach((l, i) =>
        this.run('UPDATE lists SET group_id = NULL, position = ? WHERE id = ?', group.position + (i + 1) / (lists.length + 1), l.id),
      );
      this.run('DELETE FROM groups WHERE id = ?', groupId);
    });
  }

  reorderSidebar(userId: number, body: { top?: unknown; groups?: unknown }): void {
    const top = Array.isArray(body.top) ? body.top : [];
    const groups = body.groups && typeof body.groups === 'object' ? (body.groups as Record<string, unknown>) : {};
    transaction(this.db, () => {
      top.forEach((item: { type?: unknown; id?: unknown }, i) => {
        const id = Number(item?.id);
        if (item?.type === 'group') {
          this.requireGroup(userId, id);
          this.run('UPDATE groups SET position = ? WHERE id = ?', i + 1, id);
        } else if (item?.type === 'list') {
          this.requireList(userId, id, true);
          this.run('UPDATE lists SET group_id = NULL, position = ? WHERE id = ?', i + 1, id);
        } else throw new HttpError(400, 'Each top item needs a type of list or group');
      });
      for (const [key, ids] of Object.entries(groups)) {
        const groupId = Number(key);
        this.requireGroup(userId, groupId);
        if (!Array.isArray(ids)) throw new HttpError(400, 'Group entries must be lists of ids');
        ids.forEach((listId, i) => {
          this.requireList(userId, Number(listId), true);
          this.run('UPDATE lists SET group_id = ?, position = ? WHERE id = ?', groupId, i + 1, Number(listId));
        });
      }
    });
  }

  createList(userId: number, body: { name?: unknown; groupId?: unknown }): List {
    const name = cleanTitle(body.name);
    const groupId = body.groupId == null ? null : Number(body.groupId);
    if (groupId !== null) this.requireGroup(userId, groupId);
    const pos = this.nextPosition(userId, groupId);
    const { lastInsertRowid } = this.run(
      'INSERT INTO lists (owner_id, group_id, name, position) VALUES (?, ?, ?, ?)',
      userId,
      groupId,
      name,
      pos,
    );
    return toList(this.requireList(userId, Number(lastInsertRowid)));
  }

  updateList(
    userId: number,
    listId: number,
    body: { name?: unknown; groupId?: unknown; showCompleted?: unknown; sortBy?: unknown; gameLookup?: unknown },
  ): List {
    const list = this.requireList(userId, listId);
    if (body.name !== undefined) this.run('UPDATE lists SET name = ? WHERE id = ?', cleanTitle(body.name), listId);
    if (body.groupId !== undefined) {
      const groupId = body.groupId === null ? null : Number(body.groupId);
      if (groupId !== null) this.requireGroup(userId, groupId);
      if (groupId !== list.group_id)
        this.run('UPDATE lists SET group_id = ?, position = ? WHERE id = ?', groupId, this.nextPosition(userId, groupId), listId);
    }
    if (body.showCompleted !== undefined)
      this.run('UPDATE lists SET show_completed = ? WHERE id = ?', body.showCompleted ? 1 : 0, listId);
    if (body.sortBy !== undefined) {
      if (!SORTS.includes(body.sortBy as SortBy)) throw new HttpError(400, 'Unknown sort');
      this.run('UPDATE lists SET sort_by = ? WHERE id = ?', body.sortBy as string, listId);
    }
    if (body.gameLookup !== undefined)
      this.run('UPDATE lists SET game_lookup = ? WHERE id = ?', body.gameLookup ? 1 : 0, listId);
    return this.getState(userId, null).lists.find((l) => l.id === listId)!;
  }

  deleteList(userId: number, listId: number): void {
    this.requireList(userId, listId, true);
    this.run('DELETE FROM lists WHERE id = ?', listId);
  }

  listTasks(userId: number, listId: number): Task[] {
    this.requireList(userId, listId);
    return this.all(`${TASK_SELECT} WHERE t.list_id = ? ORDER BY t.position, t.id`, listId).map(toTask);
  }

  clearCompleted(userId: number, listId: number): { deleted: number } {
    this.requireList(userId, listId);
    const { changes } = this.run('DELETE FROM tasks WHERE list_id = ? AND completed = 1', listId);
    return { deleted: Number(changes) };
  }

  importantTasks(userId: number): Task[] {
    return this.all(
      `${TASK_SELECT} WHERE t.important = 1 AND t.completed = 0 AND ${CAN_ACCESS_LIST} ORDER BY l.position, t.position`,
      userId,
      userId,
    ).map(toTask);
  }

  plannedTasks(userId: number): Task[] {
    return this.all(
      `${TASK_SELECT} WHERE t.due_date IS NOT NULL AND t.completed = 0 AND ${CAN_ACCESS_LIST} ORDER BY t.due_date, t.position`,
      userId,
      userId,
    ).map(toTask);
  }

  searchTasks(userId: number, query: string): Task[] {
    const q = query.trim();
    if (!q) return [];
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    return this.all(
      `${TASK_SELECT} WHERE (t.title LIKE ? ESCAPE '\\' OR t.note LIKE ? ESCAPE '\\'
         OR EXISTS (SELECT 1 FROM steps s WHERE s.task_id = t.id AND s.title LIKE ? ESCAPE '\\'))
       AND ${CAN_ACCESS_LIST} ORDER BY t.completed, l.position, t.position LIMIT 200`,
      like,
      like,
      like,
      userId,
      userId,
    ).map(toTask);
  }

  createTask(
    userId: number,
    listId: number,
    body: { title?: unknown; important?: unknown; dueDate?: unknown; myDay?: unknown },
  ): Task {
    this.requireList(userId, listId);
    const title = cleanTitle(body.title);
    const dueDate = body.dueDate === undefined ? null : cleanDate(body.dueDate);
    const myDay = body.myDay === undefined ? null : cleanDate(body.myDay);
    const { pos } = this.one('SELECT coalesce(min(position), 1) - 1 AS pos FROM tasks WHERE list_id = ?', listId)!;
    const { lastInsertRowid } = this.run(
      'INSERT INTO tasks (list_id, created_by, title, important, due_date, my_day, my_day_at, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      listId,
      userId,
      title,
      body.important ? 1 : 0,
      dueDate,
      myDay,
      myDay ? now() : null,
      pos,
    );
    return toTask(this.requireTask(userId, Number(lastInsertRowid)));
  }

  getTask(userId: number, taskId: number): TaskDetail {
    const task = toTask(this.requireTask(userId, taskId));
    const steps = this.all('SELECT * FROM steps WHERE task_id = ? ORDER BY position, id', taskId).map(toStep);
    return { ...task, steps };
  }

  updateTask(
    userId: number,
    taskId: number,
    body: {
      title?: unknown;
      note?: unknown;
      important?: unknown;
      dueDate?: unknown;
      myDay?: unknown;
      completed?: unknown;
      listId?: unknown;
    },
  ): TaskDetail {
    const task = this.requireTask(userId, taskId);
    const sets: string[] = [];
    const params: any[] = [];
    const set = (column: string, value: any) => {
      sets.push(`${column} = ?`);
      params.push(value);
    };
    if (body.title !== undefined) set('title', cleanTitle(body.title));
    if (body.note !== undefined) set('note', typeof body.note === 'string' ? body.note : '');
    if (body.important !== undefined) set('important', body.important ? 1 : 0);
    if (body.dueDate !== undefined) set('due_date', cleanDate(body.dueDate));
    if (body.myDay !== undefined) {
      const myDay = cleanDate(body.myDay);
      set('my_day', myDay);
      set('my_day_at', myDay ? now() : null);
    }
    if (body.completed !== undefined && !!body.completed !== !!task.completed) {
      set('completed', body.completed ? 1 : 0);
      set('completed_at', body.completed ? now() : null);
    }
    if (body.listId !== undefined && Number(body.listId) !== task.list_id) {
      const listId = Number(body.listId);
      this.requireList(userId, listId);
      const { pos } = this.one('SELECT coalesce(min(position), 1) - 1 AS pos FROM tasks WHERE list_id = ?', listId)!;
      set('list_id', listId);
      set('position', pos);
    }
    if (sets.length) {
      set('updated_at', now());
      this.run(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`, ...params, taskId);
    }
    return this.getTask(userId, taskId);
  }

  fillEmptyNote(userId: number, taskId: number, note: string): TaskDetail {
    this.requireTask(userId, taskId);
    this.run("UPDATE tasks SET note = ?, updated_at = ? WHERE id = ? AND trim(note) = ''", note, now(), taskId);
    return this.getTask(userId, taskId);
  }

  deleteTask(userId: number, taskId: number): void {
    this.requireTask(userId, taskId);
    this.run('DELETE FROM tasks WHERE id = ?', taskId);
  }

  addStep(userId: number, taskId: number, body: { title?: unknown }): Step {
    this.requireTask(userId, taskId);
    const title = cleanTitle(body.title);
    const { pos } = this.one('SELECT coalesce(max(position), 0) + 1 AS pos FROM steps WHERE task_id = ?', taskId)!;
    const { lastInsertRowid } = this.run('INSERT INTO steps (task_id, title, position) VALUES (?, ?, ?)', taskId, title, pos);
    return toStep(this.requireStep(userId, Number(lastInsertRowid)));
  }

  updateStep(userId: number, stepId: number, body: { title?: unknown; completed?: unknown }): Step {
    this.requireStep(userId, stepId);
    if (body.title !== undefined) this.run('UPDATE steps SET title = ? WHERE id = ?', cleanTitle(body.title), stepId);
    if (body.completed !== undefined) this.run('UPDATE steps SET completed = ? WHERE id = ?', body.completed ? 1 : 0, stepId);
    return toStep(this.requireStep(userId, stepId));
  }

  deleteStep(userId: number, stepId: number): void {
    this.requireStep(userId, stepId);
    this.run('DELETE FROM steps WHERE id = ?', stepId);
  }

  importData(userId: number, payload: ImportPayload): ImportResult {
    const source = payload.source;
    if (!source) throw new HttpError(400, 'source is required');
    const result: ImportResult = {
      created: { groups: 0, lists: 0, tasks: 0, steps: 0 },
      skipped: { groups: 0, lists: 0, tasks: 0 },
    };

    return transaction(this.db, () => {
      const groupIds = new Map<string, number>();
      for (const g of payload.groups) {
        const existing = this.one(
          'SELECT id FROM groups WHERE owner_id = ? AND external_source = ? AND external_id = ?',
          userId,
          source,
          g.externalId,
        );
        if (existing) {
          groupIds.set(g.externalId, existing.id);
          result.skipped.groups++;
          continue;
        }
        const { lastInsertRowid } = this.run(
          'INSERT INTO groups (owner_id, name, position, collapsed, external_source, external_id) VALUES (?, ?, ?, ?, ?, ?)',
          userId,
          g.name,
          g.position,
          g.collapsed ? 1 : 0,
          source,
          g.externalId,
        );
        groupIds.set(g.externalId, Number(lastInsertRowid));
        result.created.groups++;
      }

      const listIds = new Map<string, number>();
      for (const l of payload.lists) {
        const existing = this.one(
          'SELECT id FROM lists WHERE owner_id = ? AND external_source = ? AND external_id = ?',
          userId,
          source,
          l.externalId,
        );
        if (existing) {
          listIds.set(l.externalId, existing.id);
          result.skipped.lists++;
          continue;
        }
        const { lastInsertRowid } = this.run(
          `INSERT INTO lists (owner_id, group_id, name, position, show_completed, sort_by, external_source, external_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          userId,
          l.groupExternalId ? (groupIds.get(l.groupExternalId) ?? null) : null,
          l.name,
          l.position,
          l.showCompleted ? 1 : 0,
          SORTS.includes(l.sortBy) ? l.sortBy : 'manual',
          source,
          l.externalId,
        );
        listIds.set(l.externalId, Number(lastInsertRowid));
        result.created.lists++;
      }

      for (const t of payload.tasks) {
        const listId = listIds.get(t.listExternalId);
        if (listId === undefined) throw new HttpError(400, `Task ${t.externalId} references an unknown list`);
        const existing = this.one(
          'SELECT id FROM tasks WHERE list_id = ? AND external_source = ? AND external_id = ?',
          listId,
          source,
          t.externalId,
        );
        if (existing) {
          result.skipped.tasks++;
          continue;
        }
        const createdAt = t.createdAt ?? now();
        const { lastInsertRowid } = this.run(
          `INSERT INTO tasks (list_id, created_by, title, note, important, due_date, completed, completed_at, position,
             external_source, external_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          listId,
          userId,
          t.title,
          t.note,
          t.important ? 1 : 0,
          t.dueDate,
          t.completed ? 1 : 0,
          t.completed ? (t.completedAt ?? createdAt) : null,
          t.position,
          source,
          t.externalId,
          createdAt,
          createdAt,
        );
        result.created.tasks++;
        for (const s of t.steps) {
          this.run(
            `INSERT INTO steps (task_id, title, completed, position, external_source, external_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            Number(lastInsertRowid),
            s.title,
            s.completed ? 1 : 0,
            s.position,
            source,
            s.externalId,
            s.createdAt ?? createdAt,
          );
          result.created.steps++;
        }
      }
      return result;
    });
  }

  importedSnapshot(userId: number, source: string): ImportedTaskSnapshot[] {
    const tasks = this.all(
      `SELECT t.id, t.external_id, l.external_id AS list_external_id, t.title, t.note, t.important, t.due_date, t.completed
       FROM tasks t JOIN lists l ON l.id = t.list_id
       WHERE l.owner_id = ? AND t.external_source = ? AND l.external_source = ?`,
      userId,
      source,
      source,
    );
    const steps = this.all(
      `SELECT s.task_id, s.external_id, s.title, s.completed FROM steps s
       JOIN tasks t ON t.id = s.task_id JOIN lists l ON l.id = t.list_id
       WHERE l.owner_id = ? AND t.external_source = ? AND s.external_source = ? ORDER BY s.position`,
      userId,
      source,
      source,
    );
    const byTask = new Map<number, ImportedTaskSnapshot['steps']>();
    for (const s of steps) {
      const list = byTask.get(s.task_id) ?? [];
      list.push({ externalId: s.external_id, title: s.title, completed: !!s.completed });
      byTask.set(s.task_id, list);
    }
    return tasks.map((t) => ({
      externalId: t.external_id,
      listExternalId: t.list_external_id,
      title: t.title,
      note: t.note,
      important: !!t.important,
      dueDate: t.due_date,
      completed: !!t.completed,
      steps: byTask.get(t.id) ?? [],
    }));
  }
}
