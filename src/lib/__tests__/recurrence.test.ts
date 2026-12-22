import { describe, it, expect } from 'vitest';
import { expandRecurrenceDates, matchesRecurrenceDate } from '../recurrence';
import { diffMinutesBetweenTimes, formatDateBR, formatSecondsClock } from '../dates';

describe('Motor de Recorrência ATLAS', () => {
  it('expande tarefa diária respeitando exceções e término', () => {
    const dates = expandRecurrenceDates(
      {
        is_recurring: true,
        scheduled_date: '2026-12-01',
        recurrence_start_date: '2026-12-01',
        recurrence_end_date: '2026-12-05',
        recurrence_rule: {
          frequency: 'daily',
          interval: 1,
          exceptionDates: ['2026-12-03'],
        },
      },
      '2026-12-01',
      '2026-12-10',
    );
    expect(dates).toEqual(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05']);
  });

  it('expande dias específicos da semana corretamente (seg, qua, sex)', () => {
    const dates = expandRecurrenceDates(
      {
        is_recurring: true,
        scheduled_date: '2026-12-21', // Segunda
        recurrence_start_date: '2026-12-21',
        recurrence_end_date: '2026-12-27',
        recurrence_rule: {
          frequency: 'weekdays',
          interval: 1,
          daysOfWeek: [1, 3, 5],
        },
      },
      '2026-12-21',
      '2026-12-27',
    );
    expect(dates).toEqual(['2026-12-21', '2026-12-23', '2026-12-25']);
  });

  it('trata recorrência mensal em dia 31 para meses mais curtos (fevereiro)', () => {
    expect(
      matchesRecurrenceDate('2027-02-28', '2027-01-31', null, {
        frequency: 'monthly',
        interval: 1,
        dayOfMonth: 31,
      }),
    ).toBe(true);
  });
});

describe('Helpers de Data e Tempo ATLAS', () => {
  it('formata datas no padrão brasileiro DD/MM/AAAA', () => {
    expect(formatDateBR('2026-12-21')).toBe('21/12/2026');
  });

  it('calcula diferença de minutos entre horários 24h', () => {
    expect(diffMinutesBetweenTimes('08:30', '10:00')).toBe(90);
    expect(diffMinutesBetweenTimes('10:00', '09:00')).toBeNull();
  });

  it('formata segundos para relógio HH:MM:SS', () => {
    expect(formatSecondsClock(3665)).toBe('01:01:05');
  });
});
