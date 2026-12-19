import { describe, expect, it } from 'vitest';
import type { PlanEvent, PlanRow } from '@wecooked/shared';
import { weekDays } from '../../lib/plan';
import { barColumns, betweenSlot, eventDates } from './planParts';

const week = weekDays('2026-11-16'); // Mon 16 – Sun 22 Nov

describe('event bars on the week grid', () => {
  it('cover the days of the event; column 2 is the first day', () => {
    expect(barColumns({ from: '2026-11-16', to: '2026-11-16' }, week)).toBe('2 / 3');
    expect(barColumns({ from: '2026-11-21', to: '2026-11-22' }, week)).toBe('7 / 9');
    expect(barColumns({ from: '2026-11-18', to: '2026-11-20' }, week)).toBe('4 / 7');
  });

  it('are cut at the edges of the week', () => {
    expect(barColumns({ from: '2026-11-10', to: '2026-11-17' }, week)).toBe('2 / 4');
    expect(barColumns({ from: '2026-11-20', to: '2026-11-30' }, week)).toBe('6 / 9');
    expect(barColumns({ from: '2026-11-01', to: '2026-12-31' }, week)).toBe('2 / 9');
  });
});

describe('event labels', () => {
  const ev = (from: string, to: string) => ({ from, to }) as PlanEvent;
  it('name the days', () => {
    expect(eventDates(ev('2026-11-21', '2026-11-21'))).toBe('Sat 21 Nov');
    expect(eventDates(ev('2026-11-21', '2026-11-22'))).toBe('Sat 21 – Sun 22 Nov');
    expect(eventDates(ev('2026-11-30', '2026-12-02'))).toBe('Mon 30 Nov – Wed 2 Dec');
  });
});

describe('between-meals slots', () => {
  const rows = [{ id: 1 }, { id: 2 }] as PlanRow[];
  it('keep their row, or go to the top of the day when the row is gone', () => {
    expect(betweenSlot({ afterRowId: 2 } as PlanEvent, rows)).toBe(2);
    expect(betweenSlot({ afterRowId: 9 } as PlanEvent, rows)).toBeNull();
    expect(betweenSlot({ afterRowId: null } as PlanEvent, rows)).toBeNull();
  });
});
