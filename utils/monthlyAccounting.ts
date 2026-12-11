import type { DailyAttendance, Worker } from '../types';

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function monthlyWorkers(workers: Worker[], attendance: DailyAttendance, key: string): Worker[] {
  const totals = new Map<string, number>();
  for (const [date, entries] of Object.entries(attendance)) {
    if (!date.startsWith(`${key}-`)) continue;
    for (const [id, raw] of Object.entries(entries || {})) {
      const value = Number(raw);
      if (Number.isFinite(value) && value >= 0) totals.set(id, (totals.get(id) || 0) + value);
    }
  }
  return workers.map(worker => ({ ...worker, dailyRate: typeof worker.dailyRateHistory?.[key] === 'number' ? worker.dailyRateHistory[key] : worker.dailyRate, daysWorked: totals.get(worker.id) || 0 }));
}

export function laborTotal(workers: Worker[]): number {
  return workers.reduce((sum, worker) => sum + worker.daysWorked * worker.dailyRate, 0);
}
