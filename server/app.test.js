import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from './index.js';
import { countSeedPhotos, countSeedTasks, SEED_SECTIONS } from './seed.js';

const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/aAAgBAQABPxA=',
  'base64',
);

let server;
let baseUrl;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golda-test-'));
  const app = createApp({ dataDir });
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

async function json(pathname, options) {
  const response = await fetch(`${baseUrl}${pathname}`, options);
  const body = await response.json();
  return { response, body };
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
  assert.equal(body.sections[0].tasks[0].requiresPhoto, true);
  assert.equal(body.sections[8].title, 'אחמ״ש מוודא');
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

  const list = await json('/api/reports?q=ניב');
  assert.equal(list.body.reports.length, 1);
  assert.equal(list.body.reports[0].employeeNames, 'נועה ויואב');

  const detail = await json(`/api/reports/${submitted.body.id}`);
  assert.equal(detail.response.status, 200);
  assert.equal(detail.body.notes, 'חסר חלב שיבולת שועל');
  const photos = detail.body.sections.flatMap((section) => section.tasks.flatMap((task) => task.photos));
  assert.equal(photos.length, 12);

  const photoResponse = await fetch(`${baseUrl}${photos[0].url}`);
  assert.equal(photoResponse.status, 200);
});

test('checklist edits apply to new closings without changing historical reports', async () => {
  const checklist = (await json('/api/checklist')).body;
  const firstTask = checklist.sections[0].tasks[0];
  const originalTitle = firstTask.title;

  const patched = await json(`/api/tasks/${firstTask.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'משימה מעודכנת לבדיקה', requiresPhoto: false }),
  });
  assert.equal(patched.response.status, 200);
  assert.equal(patched.body.requiresPhoto, false);

  const updated = (await json('/api/checklist')).body;
  assert.equal(updated.sections[0].tasks[0].title, 'משימה מעודכנת לבדיקה');

  const reports = (await json('/api/reports')).body.reports;
  const detail = (await json(`/api/reports/${reports[0].id}`)).body;
  assert.equal(detail.sections[0].tasks[0].title, originalTitle);
  assert.equal(detail.sections[0].tasks[0].requiresPhoto, true);
});

test('persists data after reopening the same database directory', async () => {
  const app = createApp({ dataDir });
  const reopen = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const { port } = reopen.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/reports`);
  const body = await response.json();
  assert.equal(body.reports.length, 1);
  await new Promise((resolve, reject) => reopen.close((error) => (error ? reject(error) : resolve())));
});
