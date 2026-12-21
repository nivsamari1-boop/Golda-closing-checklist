const ISRAEL_TZ = 'Asia/Jerusalem';

export function israelDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ISRAEL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatIsraelLongDate(date = new Date()) {
  return new Intl.DateTimeFormat('he-IL', {
    timeZone: ISRAEL_TZ,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function formatIsraelDateTime(isoString) {
  return new Intl.DateTimeFormat('he-IL', {
    timeZone: ISRAEL_TZ,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(isoString));
}

export function formatIsraelShort(isoString) {
  return new Intl.DateTimeFormat('he-IL', {
    timeZone: ISRAEL_TZ,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(isoString));
}
