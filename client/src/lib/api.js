async function parseResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'הבקשה נכשלה');
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

export async function fetchManagerSession() {
  return parseResponse(await fetch('/api/manager/session'));
}

export async function loginManager(pin) {
  return parseResponse(
    await fetch('/api/manager/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    }),
  );
}

export async function logoutManager() {
  return parseResponse(await fetch('/api/manager/logout', { method: 'POST' }));
}

export async function fetchChecklist(branchId = '') {
  const params = new URLSearchParams();
  if (branchId) params.set('branch', branchId);
  const query = params.toString();
  return parseResponse(await fetch(`/api/checklist${query ? `?${query}` : ''}`));
}

export async function uploadPhoto(blob, filename = 'photo.jpg') {
  const form = new FormData();
  form.append('photo', blob, filename);
  return parseResponse(
    await fetch('/api/photos', {
      method: 'POST',
      body: form,
    }),
  );
}

export async function deletePhoto(photoId) {
  return parseResponse(await fetch(`/api/photos/${photoId}`, { method: 'DELETE' }));
}

export async function submitReport(payload) {
  return parseResponse(
    await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
}

export async function fetchReports({ date = '', q = '', branch = '' } = {}) {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  if (q) params.set('q', q);
  if (branch) params.set('branch', branch);
  const query = params.toString();
  return parseResponse(await fetch(`/api/reports${query ? `?${query}` : ''}`));
}

export async function fetchReport(id) {
  return parseResponse(await fetch(`/api/reports/${id}`));
}

export async function createSection(title, branchId = '') {
  return parseResponse(
    await fetch('/api/sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, branchId: branchId || undefined }),
    }),
  );
}

export async function updateSection(id, title) {
  return parseResponse(
    await fetch(`/api/sections/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }),
  );
}

export async function deleteSection(id) {
  return parseResponse(await fetch(`/api/sections/${id}`, { method: 'DELETE' }));
}

export async function moveSection(id, direction) {
  return parseResponse(
    await fetch(`/api/sections/${id}/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direction }),
    }),
  );
}

export async function createTask(sectionId, title, requiresPhoto = false) {
  return parseResponse(
    await fetch(`/api/sections/${sectionId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, requiresPhoto }),
    }),
  );
}

export async function updateTask(id, patch) {
  return parseResponse(
    await fetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  );
}

export async function deleteTask(id) {
  return parseResponse(await fetch(`/api/tasks/${id}`, { method: 'DELETE' }));
}

export async function moveTask(id, direction) {
  return parseResponse(
    await fetch(`/api/tasks/${id}/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direction }),
    }),
  );
}
