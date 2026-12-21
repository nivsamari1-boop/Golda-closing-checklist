import crypto from 'node:crypto';
import { BRANCHES, DEFAULT_BRANCH_ID, getBranch } from '../shared/branches.js';
import { formatIsraelDateTime } from './time.js';

export const BRANCH_NAME = BRANCHES[DEFAULT_BRANCH_ID].name;
export const MANAGE_URL = 'https://golda-closing-checklist.onrender.com/manage';
export const WEBHOOK_TIMEOUT_MS = 8000;

export function readNotifyWebhookUrl(source = process.env.NOTIFY_WEBHOOK_URL) {
  return String(source ?? '').trim();
}

export function readNotifyWebhookSecret(source = process.env.NOTIFY_WEBHOOK_SECRET) {
  return String(source ?? '').trim();
}

export function buildClosingReportPayload({
  reportId,
  dateIsrael,
  submittedAt,
  employees,
  shiftManager,
  notes,
  totalTasks,
  photoCount,
  branchId = DEFAULT_BRANCH_ID,
  branch,
}) {
  const resolved = getBranch(branchId) || BRANCHES[DEFAULT_BRANCH_ID];
  return {
    event: 'closing_report_submitted',
    branch: branch || resolved.name,
    branchId: resolved.id,
    reportId,
    dateIsrael,
    submittedAtIsrael: formatIsraelDateTime(submittedAt),
    employees,
    shiftManager,
    notes,
    totalTasks,
    photoCount,
    manageUrl: MANAGE_URL,
  };
}

export function signWebhookBody(rawJsonBody, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const digest = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawJsonBody}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

export function notifyClosingReportSubmitted(details) {
  try {
    const url = readNotifyWebhookUrl();
    if (!url) return;

    const payload = buildClosingReportPayload(details);
    const rawJsonBody = JSON.stringify(payload);
    const secret = readNotifyWebhookSecret();
    const headers = { 'Content-Type': 'application/json' };
    if (secret) {
      headers['X-Golda-Signature'] = signWebhookBody(rawJsonBody, secret);
    }

    void sendWebhook(url, headers, rawJsonBody);
  } catch (error) {
    console.error(`Closing report webhook failed: ${error?.message || String(error)}`);
  }
}

async function sendWebhook(url, headers, rawJsonBody) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: rawJsonBody,
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error(`Closing report webhook failed with HTTP ${response.status}`);
    }
  } catch (error) {
    const message = error?.name === 'AbortError' ? 'timed out' : error?.message || String(error);
    console.error(`Closing report webhook failed: ${message}`);
  } finally {
    clearTimeout(timer);
  }
}
