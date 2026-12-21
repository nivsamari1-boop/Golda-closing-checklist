import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import {
  clearSessionCookie,
  clientKey,
  createLoginRateLimiter,
  createSessionId,
  fingerprintsEqual,
  hashSessionId,
  parseCookies,
  pinFingerprint,
  pinsEqual,
  readManagerPin,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  setSessionCookie,
} from './auth.js';
import { DEFAULT_BRANCH_ID, getBranch, resolveBranchId } from '../shared/branches.js';
import { branchNameFor, getChecklist, moveRow, nextSortOrder, openDatabase } from './db.js';
import { notifyClosingReportSubmitted } from './notify.js';
import { israelDateString } from './time.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CLIENT_DIST = path.join(ROOT_DIR, 'client', 'dist');
const DEFAULT_DATA_DIR = path.join(ROOT_DIR, 'data');
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);

function jsonError(res, status, message, extra = {}) {
  return res.status(status).json({ error: message, ...extra });
}

function cleanText(value, max = 500) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function photoPublicUrl(filename) {
  return `/uploads/${filename}`;
}

function requestedBranchId(value, { required = false } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return required ? null : DEFAULT_BRANCH_ID;
  }
  return resolveBranchId(value, null);
}

export function createApp({ dataDir = DEFAULT_DATA_DIR, managerPin } = {}) {
  const db = openDatabase(dataDir);
  const photosDir = path.join(dataDir, 'photos');
  const app = express();
  const loginLimiter = createLoginRateLimiter();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  function currentManagerPin() {
    return readManagerPin(managerPin !== undefined ? managerPin : process.env.MANAGER_PIN);
  }

  function readSessionId(req) {
    return parseCookies(req.headers.cookie)[SESSION_COOKIE] || '';
  }

  function isManagerAuthenticated(req) {
    const pin = currentManagerPin();
    if (!pin) return false;
    const sessionId = readSessionId(req);
    if (!/^[0-9a-f]{64}$/.test(sessionId)) return false;

    const now = Date.now();
    db.prepare('DELETE FROM manager_sessions WHERE expires_at <= ?').run(now);
    const row = db
      .prepare('SELECT pin_fingerprint AS pinFingerprint, expires_at AS expiresAt FROM manager_sessions WHERE id_hash = ?')
      .get(hashSessionId(sessionId));
    if (!row || row.expiresAt <= now) return false;
    return fingerprintsEqual(row.pinFingerprint, pinFingerprint(pin));
  }

  function destroySession(req) {
    const sessionId = readSessionId(req);
    if (!sessionId) return;
    db.prepare('DELETE FROM manager_sessions WHERE id_hash = ?').run(hashSessionId(sessionId));
  }

  function requireManager(req, res, next) {
    if (!isManagerAuthenticated(req)) {
      return jsonError(res, 401, 'נדרשת כניסת מנהל');
    }
    next();
  }

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, photosDir),
      filename: (_req, file, cb) => {
        const ext = mimeToExt(file.mimetype);
        cb(null, `${crypto.randomUUID()}${ext}`);
      },
    }),
    limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (ALLOWED_MIME.has(file.mimetype) || file.mimetype.startsWith('image/')) {
        cb(null, true);
        return;
      }
      cb(new Error('יש להעלות קובץ תמונה בלבד'));
    },
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, dateIsrael: israelDateString() });
  });

  app.get('/api/manager/session', (req, res) => {
    const pinConfigured = Boolean(currentManagerPin());
    res.json({
      authenticated: pinConfigured && isManagerAuthenticated(req),
      pinConfigured,
    });
  });

  app.post('/api/manager/login', (req, res) => {
    const pin = currentManagerPin();
    if (!pin) {
      return jsonError(res, 503, 'קוד מנהל לא הוגדר עדיין בשרת', { pinConfigured: false });
    }

    const key = clientKey(req);
    const limit = loginLimiter.status(key);
    if (limit.blocked) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      return jsonError(res, 429, 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.');
    }

    const submitted = String(req.body?.pin ?? '').trim();
    if (!submitted || !pinsEqual(submitted, pin)) {
      loginLimiter.fail(key);
      return jsonError(res, 401, 'הקוד שגוי. נסו שוב.');
    }

    loginLimiter.succeed(key);
    destroySession(req);
    const sessionId = createSessionId();
    db.prepare(
      'INSERT INTO manager_sessions (id_hash, pin_fingerprint, expires_at) VALUES (?, ?, ?)',
    ).run(hashSessionId(sessionId), pinFingerprint(pin), Date.now() + SESSION_TTL_MS);
    setSessionCookie(req, res, sessionId);
    res.json({ ok: true, authenticated: true });
  });

  app.post('/api/manager/logout', (req, res) => {
    destroySession(req);
    clearSessionCookie(req, res);
    res.json({ ok: true, authenticated: false });
  });

  app.get('/api/checklist', (req, res) => {
    const branchId = requestedBranchId(req.query.branch);
    if (!branchId) return jsonError(res, 400, 'סניף לא תקין');
    const branch = getBranch(branchId);
    res.json({
      sections: getChecklist(db, branchId),
      dateIsrael: israelDateString(),
      branchId,
      branchName: branch.name,
    });
  });

  app.post('/api/sections', requireManager, (req, res) => {
    const title = cleanText(req.body?.title, 120);
    if (!title) return jsonError(res, 400, 'יש להזין שם לתחנה');
    const branchId = requestedBranchId(req.body?.branchId);
    if (!branchId) return jsonError(res, 400, 'סניף לא תקין');
    const sortOrder = nextSortOrder(db, 'sections', 'WHERE branch_id = ?', [branchId]);
    const result = db
      .prepare('INSERT INTO sections (title, sort_order, branch_id) VALUES (?, ?, ?)')
      .run(title, sortOrder, branchId);
    res.status(201).json({
      id: Number(result.lastInsertRowid),
      title,
      sortOrder,
      branchId,
      tasks: [],
    });
  });

  app.patch('/api/sections/:id', requireManager, (req, res) => {
    const id = Number(req.params.id);
    const section = db.prepare('SELECT id FROM sections WHERE id = ?').get(id);
    if (!section) return jsonError(res, 404, 'התחנה לא נמצאה');
    const title = cleanText(req.body?.title, 120);
    if (!title) return jsonError(res, 400, 'יש להזין שם לתחנה');
    db.prepare('UPDATE sections SET title = ? WHERE id = ?').run(title, id);
    res.json({ ok: true });
  });

  app.delete('/api/sections/:id', requireManager, (req, res) => {
    const id = Number(req.params.id);
    const section = db.prepare('SELECT id FROM sections WHERE id = ?').get(id);
    if (!section) return jsonError(res, 404, 'התחנה לא נמצאה');
    db.prepare('DELETE FROM tasks WHERE section_id = ?').run(id);
    db.prepare('DELETE FROM sections WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  app.post('/api/sections/:id/move', requireManager, (req, res) => {
    const id = Number(req.params.id);
    const direction = req.body?.direction === 'up' ? 'up' : req.body?.direction === 'down' ? 'down' : null;
    if (!direction) return jsonError(res, 400, 'כיוון לא תקין');
    const section = db.prepare('SELECT id, branch_id AS branchId FROM sections WHERE id = ?').get(id);
    if (!section) return jsonError(res, 404, 'התחנה לא נמצאה');
    const moved = moveRow(db, 'sections', id, direction, 'AND branch_id = ?', [section.branchId]);
    if (!moved) return jsonError(res, 404, 'התחנה לא נמצאה');
    res.json({ sections: getChecklist(db, section.branchId) });
  });

  app.post('/api/sections/:id/tasks', requireManager, (req, res) => {
    const sectionId = Number(req.params.id);
    const section = db.prepare('SELECT id FROM sections WHERE id = ?').get(sectionId);
    if (!section) return jsonError(res, 404, 'התחנה לא נמצאה');
    const title = cleanText(req.body?.title, 300);
    if (!title) return jsonError(res, 400, 'יש להזין שם למשימה');
    const requiresPhoto = req.body?.requiresPhoto ? 1 : 0;
    const sortOrder = nextSortOrder(db, 'tasks', 'WHERE section_id = ?', [sectionId]);
    const result = db
      .prepare('INSERT INTO tasks (section_id, title, requires_photo, sort_order) VALUES (?, ?, ?, ?)')
      .run(sectionId, title, requiresPhoto, sortOrder);
    res.status(201).json({
      id: Number(result.lastInsertRowid),
      sectionId,
      title,
      requiresPhoto: Boolean(requiresPhoto),
      sortOrder,
    });
  });

  app.patch('/api/tasks/:id', requireManager, (req, res) => {
    const id = Number(req.params.id);
    const task = db.prepare('SELECT id, title, requires_photo AS requiresPhoto FROM tasks WHERE id = ?').get(id);
    if (!task) return jsonError(res, 404, 'המשימה לא נמצאה');

    const title = req.body?.title === undefined ? task.title : cleanText(req.body.title, 300);
    if (!title) return jsonError(res, 400, 'יש להזין שם למשימה');
    const requiresPhoto =
      req.body?.requiresPhoto === undefined ? task.requiresPhoto : req.body.requiresPhoto ? 1 : 0;

    db.prepare('UPDATE tasks SET title = ?, requires_photo = ? WHERE id = ?').run(title, requiresPhoto, id);
    res.json({
      id,
      title,
      requiresPhoto: Boolean(requiresPhoto),
    });
  });

  app.delete('/api/tasks/:id', requireManager, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    if (!result.changes) return jsonError(res, 404, 'המשימה לא נמצאה');
    res.json({ ok: true });
  });

  app.post('/api/tasks/:id/move', requireManager, (req, res) => {
    const id = Number(req.params.id);
    const direction = req.body?.direction === 'up' ? 'up' : req.body?.direction === 'down' ? 'down' : null;
    if (!direction) return jsonError(res, 400, 'כיוון לא תקין');
    const task = db.prepare('SELECT id, section_id AS sectionId FROM tasks WHERE id = ?').get(id);
    if (!task) return jsonError(res, 404, 'המשימה לא נמצאה');
    moveRow(db, 'tasks', id, direction, 'AND section_id = ?', [task.sectionId]);
    const section = db.prepare('SELECT branch_id AS branchId FROM sections WHERE id = ?').get(task.sectionId);
    res.json({ sections: getChecklist(db, section?.branchId || DEFAULT_BRANCH_ID) });
  });

  app.post('/api/photos', (req, res) => {
    upload.single('photo')(req, res, (error) => {
      if (error) {
        const message =
          error.code === 'LIMIT_FILE_SIZE' ? 'התמונה גדולה מדי. נסו לצלם שוב.' : error.message || 'העלאת התמונה נכשלה';
        return jsonError(res, 400, message);
      }
      if (!req.file) return jsonError(res, 400, 'לא התקבלה תמונה');

      const id = path.parse(req.file.filename).name;
      const createdAt = new Date().toISOString();
      db.prepare(
        'INSERT INTO photos (id, filename, mime_type, original_name, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(id, req.file.filename, req.file.mimetype, req.file.originalname || null, createdAt);

      res.status(201).json({
        id,
        url: photoPublicUrl(req.file.filename),
        filename: req.file.filename,
        createdAt,
      });
    });
  });

  app.delete('/api/photos/:id', (req, res) => {
    const photo = db.prepare('SELECT id, filename FROM photos WHERE id = ?').get(req.params.id);
    if (!photo) return jsonError(res, 404, 'התמונה לא נמצאה');
    const used = db.prepare('SELECT id FROM report_photos WHERE photo_id = ? LIMIT 1').get(photo.id);
    if (used) return jsonError(res, 409, 'לא ניתן למחוק תמונה שכבר נשמרה בדוח');
    db.prepare('DELETE FROM photos WHERE id = ?').run(photo.id);
    const filePath = path.join(photosDir, photo.filename);
    fs.promises.unlink(filePath).catch(() => {});
    res.json({ ok: true });
  });

  app.post('/api/reports', (req, res) => {
    const employeeNames = cleanText(req.body?.employeeNames, 200);
    const shiftManager = cleanText(req.body?.shiftManager, 120);
    const notes = String(req.body?.notes ?? '').trim().slice(0, 4000);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const branchId = requestedBranchId(req.body?.branchId);
    if (!branchId) return jsonError(res, 400, 'סניף לא תקין');
    const branchName = branchNameFor(branchId);

    if (!employeeNames) return jsonError(res, 400, 'יש למלא שמות עובדים');
    if (!shiftManager) return jsonError(res, 400, 'יש למלא שם אחמ״ש');

    const checklist = getChecklist(db, branchId);
    const tasks = checklist.flatMap((section) =>
      section.tasks.map((task) => ({ ...task, sectionTitle: section.title, sectionId: section.id })),
    );

    if (tasks.length === 0) return jsonError(res, 400, 'אין משימות בצ׳קליסט');

    const itemByTaskId = new Map(items.map((item) => [Number(item.taskId), item]));
    const missingTasks = [];
    const missingPhotos = [];
    const snapshotSections = [];

    for (const section of checklist) {
      const snapshotTasks = [];
      for (const task of section.tasks) {
        const item = itemByTaskId.get(task.id) || {};
        const checked = Boolean(item.checked);
        const photoIds = Array.isArray(item.photoIds) ? item.photoIds.map(String) : [];
        const photos = [];

        for (const photoId of photoIds) {
          const photo = db.prepare('SELECT id, filename FROM photos WHERE id = ?').get(photoId);
          if (photo) photos.push(photo);
        }

        if (!checked) missingTasks.push({ id: task.id, title: task.title, sectionTitle: section.title });
        if (task.requiresPhoto && photos.length === 0) {
          missingPhotos.push({ id: task.id, title: task.title, sectionTitle: section.title });
        }

        snapshotTasks.push({
          id: task.id,
          title: task.title,
          requiresPhoto: task.requiresPhoto,
          checked,
          photos: photos.map((photo) => ({
            id: photo.id,
            url: photoPublicUrl(photo.filename),
            filename: photo.filename,
          })),
        });
      }
      snapshotSections.push({
        id: section.id,
        title: section.title,
        tasks: snapshotTasks,
      });
    }

    if (missingTasks.length || missingPhotos.length) {
      return jsonError(res, 400, 'לא ניתן לשלוח את הצ׳קליסט לפני השלמת כל המשימות והתמונות הנדרשות', {
        missingTasks,
        missingPhotos,
      });
    }

    const submittedAt = new Date().toISOString();
    const dateIsrael = israelDateString(new Date(submittedAt));
    const snapshot = {
      employeeNames,
      shiftManager,
      notes,
      submittedAt,
      dateIsrael,
      branchId,
      branchName,
      sections: snapshotSections,
    };

    let reportId;
    db.exec('BEGIN');
    try {
      const result = db
        .prepare(
          `INSERT INTO reports (submitted_at, date_israel, employee_names, shift_manager, notes, snapshot_json, branch_id, branch_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          submittedAt,
          dateIsrael,
          employeeNames,
          shiftManager,
          notes,
          JSON.stringify(snapshot),
          branchId,
          branchName,
        );
      reportId = Number(result.lastInsertRowid);
      const insertPhoto = db.prepare(
        `INSERT INTO report_photos (report_id, photo_id, filename, section_title, task_title, task_id, required)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const section of snapshotSections) {
        for (const task of section.tasks) {
          for (const photo of task.photos) {
            insertPhoto.run(
              reportId,
              photo.id,
              photo.filename,
              section.title,
              task.title,
              task.id,
              task.requiresPhoto ? 1 : 0,
            );
          }
        }
      }

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    const photoCount = snapshotSections.reduce(
      (sum, section) =>
        sum + section.tasks.reduce((taskSum, task) => taskSum + (task.photos?.length || 0), 0),
      0,
    );
    res.status(201).json({ id: reportId, submittedAt, dateIsrael, branchId, branchName });
    notifyClosingReportSubmitted({
      reportId,
      dateIsrael,
      submittedAt,
      employees: employeeNames,
      shiftManager,
      notes,
      totalTasks: tasks.length,
      photoCount,
      branchId,
      branch: branchName,
    });
  });

  app.get('/api/reports', requireManager, (req, res) => {
    const date = cleanText(req.query.date, 20);
    const q = cleanText(req.query.q, 80).toLowerCase();
    const branchFilter = req.query.branch === undefined || String(req.query.branch).trim() === ''
      ? ''
      : requestedBranchId(req.query.branch, { required: true });
    if (req.query.branch !== undefined && String(req.query.branch).trim() !== '' && !branchFilter) {
      return jsonError(res, 400, 'סניף לא תקין');
    }
    let rows = db
      .prepare(
        `SELECT id, submitted_at AS submittedAt, date_israel AS dateIsrael,
                employee_names AS employeeNames, shift_manager AS shiftManager, notes, snapshot_json AS snapshotJson,
                branch_id AS branchId, branch_name AS branchName
         FROM reports ORDER BY submitted_at DESC, id DESC`,
      )
      .all();

    if (date) rows = rows.filter((row) => row.dateIsrael === date);
    if (branchFilter) rows = rows.filter((row) => row.branchId === branchFilter);
    if (q) {
      rows = rows.filter(
        (row) =>
          row.employeeNames.toLowerCase().includes(q) || row.shiftManager.toLowerCase().includes(q),
      );
    }

    res.json({
      reports: rows.map((row) => summarizeReport(row)),
    });
  });

  app.get('/api/reports/:id', requireManager, (req, res) => {
    const row = db
      .prepare(
        `SELECT id, submitted_at AS submittedAt, date_israel AS dateIsrael,
                employee_names AS employeeNames, shift_manager AS shiftManager, notes, snapshot_json AS snapshotJson,
                branch_id AS branchId, branch_name AS branchName
         FROM reports WHERE id = ?`,
      )
      .get(Number(req.params.id));
    if (!row) return jsonError(res, 404, 'הדוח לא נמצא');
    res.json(hydrateReport(row));
  });

  app.use('/uploads', express.static(photosDir, { fallthrough: false, maxAge: '7d' }));

  if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST));
    const spaIndex = path.join(CLIENT_DIST, 'index.html');
    const sendSpa = (_req, res) => {
      res.sendFile(spaIndex);
    };
    app.get(['/', '/piano', '/haari', '/manage', '/manage/{*path}', '/success/:id'], sendSpa);
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(spaIndex);
    });
  } else {
    const notBuilt = (_req, res) => {
      res
        .status(503)
        .type('html')
        .send('<p dir="rtl">האפליקציה עדיין לא נבנתה. הריצו npm run build ואז npm start.</p>');
    };
    app.get(['/', '/piano', '/haari', '/manage', '/manage/{*path}'], notBuilt);
  }

  app.use((error, _req, res, _next) => {
    console.error(error);
    jsonError(res, 500, 'אירעה שגיאה בשרת');
  });

  app.locals.db = db;
  app.locals.dataDir = dataDir;
  return app;
}

function summarizeReport(row) {
  const snapshot = JSON.parse(row.snapshotJson);
  const tasks = snapshot.sections.flatMap((section) => section.tasks);
  const photos = tasks.flatMap((task) => task.photos || []);
  return {
    id: row.id,
    submittedAt: row.submittedAt,
    dateIsrael: row.dateIsrael,
    employeeNames: row.employeeNames,
    shiftManager: row.shiftManager,
    notes: row.notes,
    branchId: row.branchId || DEFAULT_BRANCH_ID,
    branchName: row.branchName || branchNameFor(row.branchId || DEFAULT_BRANCH_ID),
    taskCount: tasks.length,
    checkedCount: tasks.filter((task) => task.checked).length,
    photoCount: photos.length,
    requiredPhotoCount: tasks.filter((task) => task.requiresPhoto).length,
  };
}

function hydrateReport(row) {
  const snapshot = JSON.parse(row.snapshotJson);
  return {
    id: row.id,
    submittedAt: row.submittedAt,
    dateIsrael: row.dateIsrael,
    employeeNames: row.employeeNames,
    shiftManager: row.shiftManager,
    notes: row.notes,
    branchId: row.branchId || snapshot.branchId || DEFAULT_BRANCH_ID,
    branchName: row.branchName || snapshot.branchName || branchNameFor(row.branchId || DEFAULT_BRANCH_ID),
    sections: snapshot.sections,
  };
}

function mimeToExt(mime) {
  if (mime === 'image/png') return '.png';
  if (mime === 'image/webp') return '.webp';
  if (mime === 'image/heic' || mime === 'image/heif') return '.heic';
  return '.jpg';
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const port = Number(process.env.PORT) || 3000;
  const dataDir = process.env.DATA_DIR?.trim() || DEFAULT_DATA_DIR;
  const app = createApp({ dataDir });
  app.listen(port, '0.0.0.0', () => {
    console.log(`Golda closing checklist listening on 0.0.0.0:${port}`);
    console.log(`Persistent data directory: ${dataDir}`);
  });
}
