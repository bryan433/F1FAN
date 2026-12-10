/**
 * Short Spanish relative times for news metadata ("hace 2 h", "hace 3 días", "4 dic").
 * Pure functions: `now` is injectable so tests stay deterministic.
 */
import { getChileDateTimeParts } from './timezone';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

const toTime = value => {
  if (value === null || value === undefined || value === '') return NaN;
  return value instanceof Date ? value.getTime() : Date.parse(value);
};

/**
 * Relative age of an ISO date in Spanish, or null when the date is missing or invalid.
 * Dates older than a week fall back to a short calendar date (year only when it differs).
 * @param {string|Date|null} value
 * @param {number} [now]
 * @returns {string|null}
 */
export function formatRelativeTime(value, now = Date.now()) {
  const time = toTime(value);
  if (!Number.isFinite(time)) return null;
  const diff = now - time;
  // Small clock skews (a feed a few minutes ahead) read as "just now", never as the future.
  if (diff < MINUTE) return 'hace un momento';
  if (diff < HOUR) return `hace ${Math.floor(diff / MINUTE)} min`;
  if (diff < DAY) return `hace ${Math.floor(diff / HOUR)} h`;
  if (diff < 7 * DAY) {
    const days = Math.floor(diff / DAY);
    return days === 1 ? 'hace 1 día' : `hace ${days} días`;
  }
  const date = new Date(time);
  const label = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return date.getUTCFullYear() === new Date(now).getUTCFullYear() ? label : `${label} ${date.getUTCFullYear()}`;
}

/**
 * Date and time a copy was saved, in Santiago time ("2026-12-10 14:05"), or null if invalid.
 * Matches the format the standings and calendar screens use for saved copies.
 */
export function formatSavedAt(value) {
  const parts = getChileDateTimeParts(value);
  return parts ? `${parts.fechaChile} ${parts.horaChile}` : null;
}

/**
 * Calendar day of a race ('2025-12-07' -> '7 dic 2025'). Other values are returned unchanged,
 * and a missing value gives null.
 */
export function formatRaceDay(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : value;
}

export default { formatRelativeTime, formatSavedAt, formatRaceDay };
