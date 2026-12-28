import { describe, it, expect } from 'vitest';
import {
  calculateAutoDistribution,
  calculateSessionNetSeconds,
  pickDefaultStudyCycle,
  sortStudyCycles,
} from '@/features/studies/studiesApi';

describe('Cronômetro Persistente de Estudos (Desconto de Pausas)', () => {
  it('desconta corretamente múltiplas pausas encerradas', () => {
    const start = '2026-12-21T10:00:00.000Z';
    const end = '2026-12-21T11:00:00.000Z'; // 3600s brutos
    const pauses = [
      { paused_at: '2026-12-21T10:15:00.000Z', resumed_at: '2026-12-21T10:25:00.000Z' }, // 600s
      { paused_at: '2026-12-21T10:40:00.000Z', resumed_at: '2026-12-21T10:45:00.000Z' }, // 300s
    ];

    const res = calculateSessionNetSeconds(
      { started_at: start, ended_at: end, status: 'completed' },
      pauses,
    );
    expect(res.pausedSeconds).toBe(900);
    expect(res.netSeconds).toBe(2700);
  });

  it('congela o tempo líquido corretamente enquanto a sessão está pausada', () => {
    const start = '2026-12-21T10:00:00.000Z';
    const pauseAt = '2026-12-21T10:20:00.000Z'; // 1200s estudados
    const laterNowMs = new Date('2026-12-21T10:50:00.000Z').getTime();

    const res = calculateSessionNetSeconds(
      { started_at: start, ended_at: null, status: 'paused' },
      [{ paused_at: pauseAt, resumed_at: null }],
      laterNowMs,
    );
    expect(res.netSeconds).toBe(1200);
  });
});

describe('Distribuição Proporcional de Ciclos de Estudos', () => {
  it('distribui 20h semanais (1200 min) proporcionalmente à prioridade', () => {
    const dist = calculateAutoDistribution(
      [
        { subject_id: 'port', priority: 2 },
        { subject_id: 'const', priority: 4 },
        { subject_id: 'adm', priority: 2 },
      ],
      1200,
    );
    const total = Object.values(dist).reduce((a, b) => a + b, 0);
    expect(total).toBe(1200);
    expect(dist.const).toBeGreaterThan(dist.port);
    expect(dist.port).toBe(300);
    expect(dist.const).toBe(600);
    expect(dist.adm).toBe(300);
  });

  it('ordena ciclos cronologicamente da Semana 01 até a última semana', () => {
    const sorted = sortStudyCycles([
      {
        id: 'w15',
        name: 'ANPD — Semana 15 (06/04 a 10/04) — Fase 3 Revisão',
        start_date: '2027-04-06',
        end_date: '2027-04-10',
        status: 'active' as const,
        created_at: '2026-12-28T15:20:00Z',
      },
      {
        id: 'w02',
        name: 'ANPD — Semana 02 (05/01 a 11/01) — Fase 1 Base',
        start_date: '2027-01-05',
        end_date: '2027-01-11',
        status: 'active' as const,
        created_at: '2026-12-28T14:53:00Z',
      },
      {
        id: 'w01',
        name: 'ANPD — Semana 01 (29/12 a 04/01) — Fase 1 Base',
        start_date: '2026-12-29',
        end_date: '2027-01-04',
        status: 'active' as const,
        created_at: '2026-12-28T14:51:00Z',
      },
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['w01', 'w02', 'w15']);
  });

  it('seleciona a Semana 01 como padrão antes do início e a semana vigente durante o plano', () => {
    const sorted = sortStudyCycles([
      {
        id: 'w01',
        name: 'ANPD — Semana 01',
        start_date: '2026-12-29',
        end_date: '2027-01-04',
        status: 'active' as const,
        created_at: '2026-12-28T14:51:00Z',
      },
      {
        id: 'w02',
        name: 'ANPD — Semana 02',
        start_date: '2027-01-05',
        end_date: '2027-01-11',
        status: 'active' as const,
        created_at: '2026-12-28T14:53:00Z',
      },
      {
        id: 'w15',
        name: 'ANPD — Semana 15',
        start_date: '2027-04-06',
        end_date: '2027-04-10',
        status: 'active' as const,
        created_at: '2026-12-28T15:20:00Z',
      },
    ]);

    expect(pickDefaultStudyCycle(sorted, null, '2026-12-28')?.id).toBe('w01');
    expect(pickDefaultStudyCycle(sorted, null, '2027-01-07')?.id).toBe('w02');
    expect(pickDefaultStudyCycle(sorted, 'w15', '2027-01-07')?.id).toBe('w15');
  });
});
