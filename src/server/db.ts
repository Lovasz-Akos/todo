import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const migrations: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  INSERT INTO users (id, name) VALUES (1, 'me');

  CREATE TABLE groups (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    position REAL NOT NULL DEFAULT 0,
    collapsed INTEGER NOT NULL DEFAULT 0,
    external_source TEXT,
    external_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE lists (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    position REAL NOT NULL DEFAULT 0,
    show_completed INTEGER NOT NULL DEFAULT 0,
    sort_by TEXT NOT NULL DEFAULT 'manual',
    external_source TEXT,
    external_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  -- Stage 2: lists shared with other users. The owner is not listed here.
  CREATE TABLE list_members (
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'editor',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (list_id, user_id)
  );

  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY,
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    created_by INTEGER REFERENCES users(id),
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    important INTEGER NOT NULL DEFAULT 0,
    due_date TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    position REAL NOT NULL DEFAULT 0,
    external_source TEXT,
    external_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX tasks_list ON tasks(list_id, completed, position);

  CREATE TABLE steps (
    id INTEGER PRIMARY KEY,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL DEFAULT 0,
    external_source TEXT,
    external_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX steps_task ON steps(task_id, position);

  CREATE UNIQUE INDEX groups_ext ON groups(owner_id, external_source, external_id) WHERE external_id IS NOT NULL;
  CREATE UNIQUE INDEX lists_ext ON lists(owner_id, external_source, external_id) WHERE external_id IS NOT NULL;
  CREATE UNIQUE INDEX tasks_ext ON tasks(list_id, external_source, external_id) WHERE external_id IS NOT NULL;
  CREATE UNIQUE INDEX steps_ext ON steps(task_id, external_source, external_id) WHERE external_id IS NOT NULL;
  `,
  `
  ALTER TABLE users ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';
  `,
  `
  -- my_day is the local date (YYYY-MM-DD) the task was put in My Day; it drops out on its own the next day.
  ALTER TABLE tasks ADD COLUMN my_day TEXT;
  ALTER TABLE tasks ADD COLUMN my_day_at TEXT;
  CREATE INDEX tasks_my_day ON tasks(my_day) WHERE my_day IS NOT NULL;
  `,
  `
  -- Ungrouped lists and groups now share one top-level order; lists inside a group are ordered within it.
  -- Renumber so the sidebar keeps its current look (ungrouped lists first, then groups).
  UPDATE lists SET position = (
    SELECT rn FROM (SELECT id, row_number() OVER (PARTITION BY owner_id, group_id ORDER BY position, id) AS rn FROM lists) r
    WHERE r.id = lists.id
  );
  UPDATE groups SET position = (
    SELECT count(*) FROM lists l WHERE l.owner_id = groups.owner_id AND l.group_id IS NULL
  ) + (
    SELECT rn FROM (SELECT id, row_number() OVER (PARTITION BY owner_id ORDER BY position, id) AS rn FROM groups) r
    WHERE r.id = groups.id
  );
  `,
  `
  ALTER TABLE lists ADD COLUMN game_lookup INTEGER NOT NULL DEFAULT 0;
  `,
];

export type Db = DatabaseSync;

export function openDb(dataDir: string): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'todo.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = user_version; v < migrations.length; v++) {
    transaction(db, () => {
      db.exec(migrations[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return db;
}

export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
