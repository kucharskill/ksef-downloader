import { DateTime } from 'luxon';

export function dateBoundary(value: string, end = false): number {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!dateOnly && !/(Z|[+-]\d{2}:\d{2})$/i.test(value))
    throw new Error('Datetime requires a UTC offset');
  let date = DateTime.fromISO(value, { zone: 'Europe/Warsaw', setZone: !dateOnly });
  if (!date.isValid) throw new Error(`Invalid date: ${value}`);
  if (dateOnly) date = end ? date.endOf('day') : date.startOf('day');
  return date.toMillis();
}

export function iso(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}
