import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { SESSION_COOKIE } from './auth.js';
import { createApp } from './index.js';
import { BRANCH_NAME, MANAGE_URL } from './notify.js';
import { countSeedPhotos, countSeedTasks, HAARI_SEED_SECTIONS, SEED_SECTIONS } from './seed.js';
import { formatIsraelDateTime } from './time.js';
import { BRANCHES } from '../shared/branches.js';

const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/aAAgBAQABPxA=',
  'base64',
);
const TEST_PIN = '2468';

let server;
let baseUrl;
let dataDir;
let managerCookie = '';

before(async () => {
  delete process.env.NOTIFY_WEBHOOK_URL;
  delete process.env.NOTIFY_WEBHOOK_SECRET;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golda-test-'));
  const app = createApp({ dataDir, managerPin: TEST_PIN });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function cookieHeaderFrom(response) {
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
}

async function json(pathname, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.cookie) headers.Cookie = options.cookie;
  const response = await fetch(`${baseUrl}${pathname}`, { ...options, headers });
  const body = await response.json();
  return { response, body };
}

async function login(pin = TEST_PIN, url = baseUrl) {
  const response = await fetch(`${url}/api/manager/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`login failed: ${response.status} ${body.error || ''}`);
  }
  return { response, body, cookie: cookieHeaderFrom(response) };
}

async function withTempApp(options, run) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golda-auth-'));
  const app = createApp({ dataDir: tempDir, ...options });
  const instance = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const { port } = instance.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => instance.close((error) => (error ? reject(error) : resolve())));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

test('seeds the exact Golda closing checklist', async () => {
  assert.equal(SEED_SECTIONS.length, 9);
  assert.equal(countSeedTasks(), 89);
  assert.equal(countSeedPhotos(), 12);

  const { response, body } = await json('/api/checklist');
  assert.equal(response.status, 200);
  assert.equal(body.sections.length, 9);
  assert.equal(
    body.sections.reduce((sum, section) => sum + section.tasks.length, 0),
    89,
  );
  assert.equal(body.sections[0].title, 'סגירת מטבח');
  assert.equal(body.sections[0].tasks[0].title, 'ניקיון עמדות נירוסטה במטבח (סקוץ׳ וסבון)');
  assert.equal(body.sections[0].tasks[0].requiresPhoto, true);
  assert.equal(body.sections[8].title, 'אחמ״ש מוודא');
  assert.equal(body.branchId, 'piano');
  assert.equal(body.branchName, BRANCHES.piano.name);
});

test('unauthenticated manager endpoints return 401', async () => {
  const checklist = (await json('/api/checklist')).body;
  const sectionId = checklist.sections[0].id;
  const taskId = checklist.sections[0].tasks[0].id;

  const endpoints = [
    ['/api/reports', { method: 'GET' }],
    ['/api/reports/1', { method: 'GET' }],
    ['/api/sections', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'תחנה' }) }],
    [`/api/sections/${sectionId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'תחנה' }) }],
    [`/api/sections/${sectionId}`, { method: 'DELETE' }],
    [`/api/sections/${sectionId}/move`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ direction: 'down' }) }],
    [`/api/sections/${sectionId}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'משימה' }) }],
    [`/api/tasks/${taskId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'משימה' }) }],
    [`/api/tasks/${taskId}`, { method: 'DELETE' }],
    [`/api/tasks/${taskId}/move`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ direction: 'down' }) }],
  ];

  for (const [pathname, options] of endpoints) {
    const { response, body } = await json(pathname, options);
    assert.equal(response.status, 401, pathname);
    assert.equal(body.error, 'נדרשת כניסת מנהל');
  }
});

test('manager login sets a session cookie and logout clears it', async () => {
  const sessionBefore = await json('/api/manager/session');
  assert.equal(sessionBefore.body.authenticated, false);
  assert.equal(sessionBefore.body.pinConfigured, true);

  const wrongResponse = await fetch(`${baseUrl}/api/manager/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '0000' }),
  });
  const wrongBody = await wrongResponse.json();
  assert.equal(wrongResponse.status, 401);
  assert.equal(wrongBody.error, 'הקוד שגוי. נסו שוב.');

  const signedIn = await login();
  assert.equal(signedIn.response.status, 200);
  assert.equal(signedIn.body.authenticated, true);
  assert.match(signedIn.cookie, new RegExp(`^${SESSION_COOKIE}=[^;]+`));
  const setCookie = signedIn.response.headers.getSetCookie()[0];
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Max-Age=2592000/);
  assert.doesNotMatch(setCookie, /(?:^|;\s*)Secure(?:;|$)/i);

  managerCookie = signedIn.cookie;
  const sessionAfter = await json('/api/manager/session', { cookie: managerCookie });
  assert.equal(sessionAfter.body.authenticated, true);

  const reports = await json('/api/reports', { cookie: managerCookie });
  assert.equal(reports.response.status, 200);

  const logout = await fetch(`${baseUrl}/api/manager/logout`, {
    method: 'POST',
    headers: { Cookie: managerCookie },
  });
  assert.equal(logout.status, 200);
  const cleared = logout.headers.getSetCookie()[0];
  assert.match(cleared, new RegExp(`^${SESSION_COOKIE}=`));
  assert.match(cleared, /(?:Max-Age=0|Expires=Thu, 01 Jan 1970)/);

  const afterLogout = await json('/api/reports', { cookie: managerCookie });
  assert.equal(afterLogout.response.status, 401);

  const sessionLoggedOut = await json('/api/manager/session', { cookie: managerCookie });
  assert.equal(sessionLoggedOut.body.authenticated, false);
  managerCookie = '';
});

test('login cookie is Secure behind an HTTPS proxy', async () => {
  await withTempApp({ managerPin: TEST_PIN }, async (url) => {
    const response = await fetch(`${url}/api/manager/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({ pin: TEST_PIN }),
    });
    assert.equal(response.status, 200);
    const setCookie = response.headers.getSetCookie()[0];
    assert.match(setCookie, /(?:^|;\s*)Secure(?:;|$)/i);
  });
});

test('blocks manager login when MANAGER_PIN is unset', async () => {
  await withTempApp({ managerPin: '   ' }, async (url) => {
    const session = await fetch(`${url}/api/manager/session`);
    const sessionBody = await session.json();
    assert.equal(sessionBody.pinConfigured, false);
    assert.equal(sessionBody.authenticated, false);

    const loginResponse = await fetch(`${url}/api/manager/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2468' }),
    });
    const loginBody = await loginResponse.json();
    assert.equal(loginResponse.status, 503);
    assert.equal(loginBody.error, 'קוד מנהל לא הוגדר עדיין בשרת');

    const reports = await fetch(`${url}/api/reports`);
    assert.equal(reports.status, 401);

    const checklist = await fetch(`${url}/api/checklist`);
    assert.equal(checklist.status, 200);
  });
});

test('rate limits repeated failed manager logins', async () => {
  await withTempApp({ managerPin: TEST_PIN }, async (url) => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await fetch(`${url}/api/manager/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '0000' }),
      });
      assert.equal(response.status, 401);
    }

    const blocked = await fetch(`${url}/api/manager/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: TEST_PIN }),
    });
    const body = await blocked.json();
    assert.equal(blocked.status, 429);
    assert.equal(body.error, 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.');
  });
});

test('blocks incomplete submissions and accepts a full closing report', async () => {
  const checklist = (await json('/api/checklist')).body;
  const tasks = checklist.sections.flatMap((section) => section.tasks);

  const incomplete = await json('/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      employeeNames: 'נועה',
      shiftManager: 'יואב',
      notes: '',
      items: tasks.map((task) => ({ taskId: task.id, checked: false, photoIds: [] })),
    }),
  });
  assert.equal(incomplete.response.status, 400);
  assert.ok(incomplete.body.missingTasks.length > 0);
  assert.ok(incomplete.body.missingPhotos.length > 0);

  const photoIdsByTask = {};
  for (const task of tasks.filter((item) => item.requiresPhoto)) {
    const form = new FormData();
    form.append('photo', new Blob([TINY_JPEG], { type: 'image/jpeg' }), 'proof.jpg');
    const uploaded = await json('/api/photos', { method: 'POST', body: form });
    assert.equal(uploaded.response.status, 201);
    photoIdsByTask[task.id] = [uploaded.body.id];
  }

  const submitted = await json('/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      employeeNames: 'נועה ויואב',
      shiftManager: 'ניב',
      notes: 'חסר חלב שיבולת שועל',
      items: tasks.map((task) => ({
        taskId: task.id,
        checked: true,
        photoIds: photoIdsByTask[task.id] || [],
      })),
    }),
  });
  assert.equal(submitted.response.status, 201);

  if (!managerCookie) {
    managerCookie = (await login()).cookie;
  }

  const list = await json('/api/reports?q=ניב', { cookie: managerCookie });
  assert.equal(list.body.reports.length, 1);
  assert.equal(list.body.reports[0].employeeNames, 'נועה ויואב');
  assert.equal(list.body.reports[0].branchId, 'piano');
  assert.equal(list.body.reports[0].branchName, BRANCHES.piano.name);

  const detail = await json(`/api/reports/${submitted.body.id}`, { cookie: managerCookie });
  assert.equal(detail.response.status, 200);
  assert.equal(detail.body.notes, 'חסר חלב שיבולת שועל');
  assert.equal(detail.body.branchId, 'piano');
  assert.equal(detail.body.branchName, BRANCHES.piano.name);
  const photos = detail.body.sections.flatMap((section) => section.tasks.flatMap((task) => task.photos));
  assert.equal(photos.length, 12);

  const photoResponse = await fetch(`${baseUrl}${photos[0].url}`);
  assert.equal(photoResponse.status, 200);
});

test('checklist edits apply to new closings without changing historical reports', async () => {
  if (!managerCookie) {
    managerCookie = (await login()).cookie;
  }

  const checklist = (await json('/api/checklist')).body;
  const firstTask = checklist.sections[0].tasks[0];
  const originalTitle = firstTask.title;

  const patched = await json(`/api/tasks/${firstTask.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    cookie: managerCookie,
    body: JSON.stringify({ title: 'משימה מעודכנת לבדיקה', requiresPhoto: false }),
  });
  assert.equal(patched.response.status, 200);
  assert.equal(patched.body.requiresPhoto, false);

  const updated = (await json('/api/checklist')).body;
  assert.equal(updated.sections[0].tasks[0].title, 'משימה מעודכנת לבדיקה');

  const reports = (await json('/api/reports', { cookie: managerCookie })).body.reports;
  const detail = (await json(`/api/reports/${reports[0].id}`, { cookie: managerCookie })).body;
  assert.equal(detail.sections[0].tasks[0].title, originalTitle);
  assert.equal(detail.sections[0].tasks[0].requiresPhoto, true);
});

test('persists data after reopening the same database directory', async () => {
  const app = createApp({ dataDir, managerPin: TEST_PIN });
  const reopen = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const { port } = reopen.address();
  const url = `http://127.0.0.1:${port}`;
  const signedIn = await login(TEST_PIN, url);
  const response = await fetch(`${url}/api/reports`, { headers: { Cookie: signedIn.cookie } });
  const body = await response.json();
  assert.equal(body.reports.length, 1);
  await new Promise((resolve, reject) => reopen.close((error) => (error ? reject(error) : resolve())));
});

async function withEnv(vars, run) {
  const previous = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function listenHttp(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/webhook`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections?.();
      }),
  };
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('timed out waiting for condition');
}

async function submitFullClosingReport(url, overrides = {}) {
  const branchId = overrides.branchId || '';
  const checklistUrl = branchId ? `${url}/api/checklist?branch=${branchId}` : `${url}/api/checklist`;
  const checklistResponse = await fetch(checklistUrl);
  const checklist = await checklistResponse.json();
  const tasks = checklist.sections.flatMap((section) => section.tasks);
  const photoIdsByTask = {};

  for (const task of tasks.filter((item) => item.requiresPhoto)) {
    const form = new FormData();
    form.append('photo', new Blob([TINY_JPEG], { type: 'image/jpeg' }), 'proof.jpg');
    const uploaded = await fetch(`${url}/api/photos`, { method: 'POST', body: form });
    const uploadedBody = await uploaded.json();
    assert.equal(uploaded.status, 201);
    photoIdsByTask[task.id] = [uploadedBody.id];
  }

  const started = Date.now();
  const payload = {
    employeeNames: overrides.employeeNames || 'נועה ויואב',
    shiftManager: overrides.shiftManager || 'ניב',
    notes: overrides.notes ?? 'חסר חלב שיבולת שועל',
    items: tasks.map((task) => ({
      taskId: task.id,
      checked: true,
      photoIds: photoIdsByTask[task.id] || [],
    })),
  };
  if (overrides.branchId) payload.branchId = overrides.branchId;
  const response = await fetch(`${url}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await response.json();
  return {
    response,
    body,
    elapsedMs: Date.now() - started,
    taskCount: tasks.length,
    photoCount: tasks.filter((task) => task.requiresPhoto).length,
  };
}

function verifyGoldaSignature(header, rawBody, secret) {
  assert.match(header, /^t=\d+,v1=[0-9a-f]+$/);
  const match = header.match(/^t=(\d+),v1=([0-9a-f]+)$/);
  const timestamp = match[1];
  const digest = match[2];
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  assert.equal(digest, expected);
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  assert.ok(ageSec <= 30, `signature timestamp drifted by ${ageSec}s`);
}

test('sends a signed webhook after a closing report is submitted', async () => {
  const received = [];
  const webhook = await listenHttp(async (req, res) => {
    received.push({
      method: req.method,
      headers: req.headers,
      body: await readRequestBody(req),
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });

  try {
    await withEnv(
      {
        NOTIFY_WEBHOOK_URL: `  ${webhook.url}  `,
        NOTIFY_WEBHOOK_SECRET: '  test-webhook-secret  ',
      },
      async () => {
        await withTempApp({ managerPin: TEST_PIN }, async (url) => {
          const submitted = await submitFullClosingReport(url);
          assert.equal(submitted.response.status, 201);
          await waitFor(() => received.length === 1);

          const delivery = received[0];
          assert.equal(delivery.method, 'POST');
          assert.equal(delivery.headers['content-type'], 'application/json');
          verifyGoldaSignature(delivery.headers['x-golda-signature'], delivery.body, 'test-webhook-secret');

          const payload = JSON.parse(delivery.body);
          assert.equal(payload.event, 'closing_report_submitted');
          assert.equal(payload.branch, BRANCH_NAME);
          assert.equal(payload.branchId, 'piano');
          assert.equal(payload.reportId, submitted.body.id);
          assert.equal(payload.dateIsrael, submitted.body.dateIsrael);
          assert.equal(payload.submittedAtIsrael, formatIsraelDateTime(submitted.body.submittedAt));
          assert.equal(payload.employees, 'נועה ויואב');
          assert.equal(payload.shiftManager, 'ניב');
          assert.equal(payload.notes, 'חסר חלב שיבולת שועל');
          assert.equal(payload.totalTasks, submitted.taskCount);
          assert.equal(payload.photoCount, submitted.photoCount);
          assert.equal(payload.manageUrl, MANAGE_URL);
        });
      },
    );
  } finally {
    await webhook.close();
  }
});

test('report submission succeeds when the webhook endpoint fails', async () => {
  let hits = 0;
  const webhook = await listenHttp(async (req, res) => {
    hits += 1;
    await readRequestBody(req);
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('nope');
  });

  try {
    await withEnv({ NOTIFY_WEBHOOK_URL: webhook.url, NOTIFY_WEBHOOK_SECRET: undefined }, async () => {
      await withTempApp({ managerPin: TEST_PIN }, async (url) => {
        const submitted = await submitFullClosingReport(url);
        assert.equal(submitted.response.status, 201);
        assert.equal(typeof submitted.body.id, 'number');
        await waitFor(() => hits === 1);
      });
    });
  } finally {
    await webhook.close();
  }
});

test('report submission succeeds when the webhook endpoint times out', async () => {
  let hits = 0;
  const webhook = await listenHttp(async (req) => {
    hits += 1;
    await readRequestBody(req);
  });

  try {
    await withEnv({ NOTIFY_WEBHOOK_URL: webhook.url, NOTIFY_WEBHOOK_SECRET: undefined }, async () => {
      await withTempApp({ managerPin: TEST_PIN }, async (url) => {
        const submitted = await submitFullClosingReport(url);
        assert.equal(submitted.response.status, 201);
        assert.equal(typeof submitted.body.id, 'number');
        assert.ok(submitted.elapsedMs < 3000, `submission took ${submitted.elapsedMs}ms`);
        await waitFor(() => hits === 1);
      });
    });
  } finally {
    await webhook.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
});

test('seeds the exact HaAri closing checklist without changing Piano', async () => {
  assert.equal(HAARI_SEED_SECTIONS.length, 9);
  assert.equal(countSeedTasks(HAARI_SEED_SECTIONS), 89);
  assert.equal(countSeedPhotos(HAARI_SEED_SECTIONS), 12);

  const piano = (await json('/api/checklist?branch=piano')).body;
  const haari = await json('/api/checklist?branch=haari');
  assert.equal(haari.response.status, 200);
  assert.equal(haari.body.branchId, 'haari');
  assert.equal(haari.body.branchName, 'גולדה הארי נתניה');
  assert.equal(haari.body.sections.length, 9);
  assert.equal(
    haari.body.sections.reduce((sum, section) => sum + section.tasks.length, 0),
    89,
  );
  assert.equal(haari.body.sections[2].tasks[0].title, 'יישור כוסות לאותו גובה (12 כוסות בשורה).');
  assert.equal(haari.body.sections[8].title, 'אחמש מוודא');
  assert.equal(piano.sections[2].tasks[0].title, 'יישור כוסות לאותו גובה (21 כוסות בשורה)');
  assert.equal(piano.sections[8].title, 'אחמ״ש מוודא');

  const unknown = await json('/api/checklist?branch=unknown');
  assert.equal(unknown.response.status, 400);
});

test('submits Piano and HaAri reports, filters by branch, and defaults missing branch to Piano', async () => {
  if (!managerCookie) {
    managerCookie = (await login()).cookie;
  }

  const pianoSubmit = await submitFullClosingReport(baseUrl, {
    employeeNames: 'עובדי פיאנו',
    shiftManager: 'מנהל פיאנו',
    notes: 'סגירת פיאנו',
  });
  assert.equal(pianoSubmit.response.status, 201);
  assert.equal(pianoSubmit.body.branchId, 'piano');
  assert.equal(pianoSubmit.body.branchName, 'גולדה פיאנו נתניה');

  const haariSubmit = await submitFullClosingReport(baseUrl, {
    branchId: 'haari',
    employeeNames: 'עובדי הארי',
    shiftManager: 'מנהל הארי',
    notes: 'סגירת הארי',
  });
  assert.equal(haariSubmit.response.status, 201);
  assert.equal(haariSubmit.body.branchId, 'haari');
  assert.equal(haariSubmit.body.branchName, 'גולדה הארי נתניה');

  const invalid = await json('/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      employeeNames: 'נועה',
      shiftManager: 'יואב',
      branchId: 'unknown',
      items: [],
    }),
  });
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.body.error, 'סניף לא תקין');

  const haariOnly = await json('/api/reports?branch=haari', { cookie: managerCookie });
  assert.equal(haariOnly.response.status, 200);
  assert.ok(haariOnly.body.reports.length >= 1);
  assert.ok(haariOnly.body.reports.every((report) => report.branchId === 'haari'));
  assert.ok(haariOnly.body.reports.some((report) => report.employeeNames === 'עובדי הארי'));
  assert.equal(haariOnly.body.reports.find((report) => report.employeeNames === 'עובדי הארי').branchName, 'גולדה הארי נתניה');

  const pianoOnly = await json('/api/reports?branch=piano', { cookie: managerCookie });
  assert.ok(pianoOnly.body.reports.every((report) => report.branchId === 'piano'));
  assert.ok(pianoOnly.body.reports.some((report) => report.employeeNames === 'עובדי פיאנו'));

  const haariDetail = await json(`/api/reports/${haariSubmit.body.id}`, { cookie: managerCookie });
  assert.equal(haariDetail.body.branchId, 'haari');
  assert.equal(haariDetail.body.branchName, 'גולדה הארי נתניה');
  assert.equal(haariDetail.body.sections[8].title, 'אחמש מוודא');
});

test('migrates existing Piano reports when branch columns are missing', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golda-migrate-'));
  const sqlitePath = path.join(tempDir, 'golda.sqlite');
  const legacy = new DatabaseSync(sqlitePath);
  legacy.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    );
    CREATE TABLE tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      requires_photo INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL
    );
    CREATE TABLE photos (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      original_name TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submitted_at TEXT NOT NULL,
      date_israel TEXT NOT NULL,
      employee_names TEXT NOT NULL,
      shift_manager TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      snapshot_json TEXT NOT NULL
    );
    CREATE TABLE report_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL,
      photo_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      section_title TEXT NOT NULL,
      task_title TEXT NOT NULL,
      task_id INTEGER,
      required INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE manager_sessions (
      id_hash TEXT PRIMARY KEY,
      pin_fingerprint TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    INSERT INTO meta (key, value) VALUES ('seeded', '1');
    INSERT INTO sections (title, sort_order) VALUES ('סגירת מטבח', 1);
    INSERT INTO reports (submitted_at, date_israel, employee_names, shift_manager, notes, snapshot_json)
    VALUES (
      '2026-12-20T20:00:00.000Z',
      '2026-12-20',
      'עובד ותיק',
      'אחמש ותיק',
      'דוח ישן',
      '{"sections":[{"id":1,"title":"סגירת מטבח","tasks":[{"id":1,"title":"משימה","requiresPhoto":false,"checked":true,"photos":[]}]}]}'
    );
  `);
  legacy.close();

  try {
    const app = createApp({ dataDir: tempDir, managerPin: TEST_PIN });
    const instance = await new Promise((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const { port } = instance.address();
    const url = `http://127.0.0.1:${port}`;
    try {
      const signedIn = await login(TEST_PIN, url);
      const reportsResponse = await fetch(`${url}/api/reports`, { headers: { Cookie: signedIn.cookie } });
      const reportsBody = await reportsResponse.json();
      assert.equal(reportsResponse.status, 200);
      assert.equal(reportsBody.reports.length, 1);
      assert.equal(reportsBody.reports[0].employeeNames, 'עובד ותיק');
      assert.equal(reportsBody.reports[0].branchId, 'piano');
      assert.equal(reportsBody.reports[0].branchName, 'גולדה פיאנו נתניה');

      const pianoChecklist = await fetch(`${url}/api/checklist?branch=piano`);
      const pianoBody = await pianoChecklist.json();
      assert.equal(pianoBody.sections[0].title, 'סגירת מטבח');

      const haariChecklist = await fetch(`${url}/api/checklist?branch=haari`);
      const haariBody = await haariChecklist.json();
      assert.equal(haariBody.sections.length, 9);
      assert.equal(
        haariBody.sections.reduce((sum, section) => sum + section.tasks.length, 0),
        89,
      );
    } finally {
      await new Promise((resolve, reject) => instance.close((error) => (error ? reject(error) : resolve())));
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('sends the HaAri branch name in the webhook payload', async () => {
  const received = [];
  const webhook = await listenHttp(async (req, res) => {
    received.push({
      method: req.method,
      headers: req.headers,
      body: await readRequestBody(req),
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });

  try {
    await withEnv({ NOTIFY_WEBHOOK_URL: webhook.url, NOTIFY_WEBHOOK_SECRET: undefined }, async () => {
      await withTempApp({ managerPin: TEST_PIN }, async (url) => {
        const submitted = await submitFullClosingReport(url, { branchId: 'haari' });
        assert.equal(submitted.response.status, 201);
        await waitFor(() => received.length === 1);
        const payload = JSON.parse(received[0].body);
        assert.equal(payload.event, 'closing_report_submitted');
        assert.equal(payload.branch, 'גולדה הארי נתניה');
        assert.equal(payload.branchId, 'haari');
        assert.equal(payload.reportId, submitted.body.id);
      });
    });
  } finally {
    await webhook.close();
  }
});

test('report submission succeeds without an outbound webhook when NOTIFY_WEBHOOK_URL is unset', async () => {
  let hits = 0;
  const webhook = await listenHttp(async (req, res) => {
    hits += 1;
    await readRequestBody(req);
    res.writeHead(200);
    res.end('ok');
  });

  try {
    await withEnv({ NOTIFY_WEBHOOK_URL: undefined, NOTIFY_WEBHOOK_SECRET: 'unused-secret' }, async () => {
      await withTempApp({ managerPin: TEST_PIN }, async (url) => {
        const submitted = await submitFullClosingReport(url);
        assert.equal(submitted.response.status, 201);
        await new Promise((resolve) => setTimeout(resolve, 250));
        assert.equal(hits, 0);
      });
    });
  } finally {
    await webhook.close();
  }
});
