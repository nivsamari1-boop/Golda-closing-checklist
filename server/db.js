import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BRANCHES, DEFAULT_BRANCH_ID } from '../shared/branches.js';
import { SEED_SECTIONS_BY_BRANCH } from './seed.js';

export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'photos'), { recursive: true });

  const db = new DatabaseSync(path.join(dataDir, 'golda.sqlite'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      branch_id TEXT NOT NULL DEFAULT 'piano'
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      requires_photo INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      original_name TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submitted_at TEXT NOT NULL,
      date_israel TEXT NOT NULL,
      employee_names TEXT NOT NULL,
      shift_manager TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      snapshot_json TEXT NOT NULL,
      branch_id TEXT NOT NULL DEFAULT 'piano',
      branch_name TEXT NOT NULL DEFAULT 'גולדה פיאנו נתניה'
    );

    CREATE TABLE IF NOT EXISTS report_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      photo_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      section_title TEXT NOT NULL,
      task_title TEXT NOT NULL,
      task_id INTEGER,
      required INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS manager_sessions (
      id_hash TEXT PRIMARY KEY,
      pin_fingerprint TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);

  migrateSchema(db);
  seedIfNeeded(db);
  return db;
}

function tableColumns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
}

function ensureColumn(db, table, column, definition) {
  if (!tableColumns(db, table).includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migrateSchema(db) {
  ensureColumn(db, 'sections', 'branch_id', "TEXT NOT NULL DEFAULT 'piano'");
  ensureColumn(db, 'reports', 'branch_id', "TEXT NOT NULL DEFAULT 'piano'");
  ensureColumn(db, 'reports', 'branch_name', "TEXT NOT NULL DEFAULT 'גולדה פיאנו נתניה'");
}

function seedBranchChecklist(db, branchId) {
  const sections = SEED_SECTIONS_BY_BRANCH[branchId];
  if (!sections) return;

  const insertSection = db.prepare(
    'INSERT INTO sections (title, sort_order, branch_id) VALUES (?, ?, ?)',
  );
  const insertTask = db.prepare(
    'INSERT INTO tasks (section_id, title, requires_photo, sort_order) VALUES (?, ?, ?, ?)',
  );

  sections.forEach((section, sectionIndex) => {
    const result = insertSection.run(section.title, sectionIndex + 1, branchId);
    const sectionId = Number(result.lastInsertRowid);
    section.tasks.forEach((task, taskIndex) => {
      insertTask.run(sectionId, task.title, task.requiresPhoto ? 1 : 0, taskIndex + 1);
    });
  });
}

function seedIfNeeded(db) {
  db.exec('BEGIN');
  try {
    const seeded = db.prepare('SELECT value FROM meta WHERE key = ?').get('seeded');
    if (seeded?.value !== '1') {
      const pianoCount = db
        .prepare('SELECT COUNT(*) AS count FROM sections WHERE branch_id = ?')
        .get(DEFAULT_BRANCH_ID).count;
      if (pianoCount === 0) {
        seedBranchChecklist(db, DEFAULT_BRANCH_ID);
      }
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('seeded', '1');
    }

    const haariSeeded = db.prepare('SELECT value FROM meta WHERE key = ?').get('seeded_haari');
    if (haariSeeded?.value !== '1') {
      const haariCount = db.prepare('SELECT COUNT(*) AS count FROM sections WHERE branch_id = ?').get('haari').count;
      if (haariCount === 0) {
        seedBranchChecklist(db, 'haari');
      }
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('seeded_haari', '1');
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function getChecklist(db, branchId = DEFAULT_BRANCH_ID) {
  const sections = db
    .prepare(
      'SELECT id, title, sort_order AS sortOrder, branch_id AS branchId FROM sections WHERE branch_id = ? ORDER BY sort_order, id',
    )
    .all(branchId);
  const tasks = db
    .prepare(
      `SELECT id, section_id AS sectionId, title, requires_photo AS requiresPhoto, sort_order AS sortOrder
       FROM tasks ORDER BY sort_order, id`,
    )
    .all();

  return sections.map((section) => ({
    id: section.id,
    title: section.title,
    sortOrder: section.sortOrder,
    branchId: section.branchId,
    tasks: tasks
      .filter((task) => task.sectionId === section.id)
      .map((task) => ({
        id: task.id,
        sectionId: task.sectionId,
        title: task.title,
        requiresPhoto: Boolean(task.requiresPhoto),
        sortOrder: task.sortOrder,
      })),
  }));
}

export function nextSortOrder(db, table, whereSql = '', params = []) {
  const row = db
    .prepare(`SELECT COALESCE(MAX(sort_order), 0) AS maxSort FROM ${table} ${whereSql}`)
    .get(...params);
  return Number(row.maxSort) + 1;
}

export function moveRow(db, table, id, direction, scopeSql = '', scopeParams = []) {
  const current = db.prepare(`SELECT id, sort_order AS sortOrder FROM ${table} WHERE id = ?`).get(id);
  if (!current) return false;

  const neighbor =
    direction === 'up'
      ? db
          .prepare(
            `SELECT id, sort_order AS sortOrder FROM ${table}
             WHERE sort_order < ? ${scopeSql}
             ORDER BY sort_order DESC, id DESC LIMIT 1`,
          )
          .get(current.sortOrder, ...scopeParams)
      : db
          .prepare(
            `SELECT id, sort_order AS sortOrder FROM ${table}
             WHERE sort_order > ? ${scopeSql}
             ORDER BY sort_order ASC, id ASC LIMIT 1`,
          )
          .get(current.sortOrder, ...scopeParams);

  if (!neighbor) return true;

  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`).run(neighbor.sortOrder, current.id);
    db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`).run(current.sortOrder, neighbor.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return true;
}

export function branchNameFor(branchId) {
  return BRANCHES[branchId]?.name || BRANCHES[DEFAULT_BRANCH_ID].name;
}
