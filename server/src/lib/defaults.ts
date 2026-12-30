import { DEFAULT_GRADING_SCALE } from './services.js';

export const defaultSchoolSettings = {
  motto: 'Knowledge. Character. Service.',
  currency: 'NGN',
  timezone: 'Africa/Lagos',
  caMax: 40,
  examMax: 60,
  caWeight: 40,
  examWeight: 60,
  attendanceOpenTime: '07:30',
  attendanceCloseTime: '10:00',
  addressLine2: '',
  website: '',
  gradingScale: DEFAULT_GRADING_SCALE,
  notifications: { email: false, sms: false, push: false },
};

export function mergeSettings(current: unknown, patch: Record<string, unknown>): Record<string, unknown> {
  const base = current && typeof current === 'object' && !Array.isArray(current) ? (current as Record<string, unknown>) : {};
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      next[key] &&
      typeof next[key] === 'object' &&
      !Array.isArray(next[key])
    ) {
      next[key] = { ...(next[key] as Record<string, unknown>), ...(value as Record<string, unknown>) };
    } else if (value !== undefined) {
      next[key] = value;
    }
  }
  return next;
}

export function initialSessionDates(now = new Date()): {
  name: string;
  startDate: Date;
  endDate: Date;
  terms: { name: string; startDate: Date; endDate: Date; isCurrent: boolean }[];
} {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const startYear = month >= 8 ? year : year - 1;
  const name = `${startYear}/${startYear + 1}`;
  return {
    name,
    startDate: new Date(Date.UTC(startYear, 8, 1)),
    endDate: new Date(Date.UTC(startYear + 1, 6, 31)),
    terms: [
      { name: 'First Term', startDate: new Date(Date.UTC(startYear, 8, 1)), endDate: new Date(Date.UTC(startYear, 11, 15)), isCurrent: month >= 8 && month <= 11 },
      { name: 'Second Term', startDate: new Date(Date.UTC(startYear + 1, 0, 6)), endDate: new Date(Date.UTC(startYear + 1, 3, 5)), isCurrent: month <= 3 },
      { name: 'Third Term', startDate: new Date(Date.UTC(startYear + 1, 3, 20)), endDate: new Date(Date.UTC(startYear + 1, 6, 25)), isCurrent: month >= 4 && month <= 6 },
    ],
  };
}
