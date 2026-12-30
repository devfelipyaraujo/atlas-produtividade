import { describe, it, expect } from 'vitest';
import {
  calculateAutoDistribution,
  calculateSessionNetSeconds,
  pickDefaultStudyCycle,
  planOrphanStudySessionLinks,
  resolveCycleLinkForSession,
  sortStudyCycles,
  type StudyCycleWithSubjects,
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

describe('Vínculo de sessão com ciclo de estudos', () => {
  const lgpd = 'subj-lgpd';
  const semana1 = {
    id: 'ciclo-semana-01',
    name: 'ANPD — Semana 01 (29/12 a 04/01) — Fase 1',
    start_date: '2026-12-29',
    end_date: '2027-01-04',
    status: 'active',
    created_at: '2026-12-28T12:00:00.000Z',
    items: [
      { id: 'item-lgpd-s1', cycle_id: 'ciclo-semana-01', subject_id: lgpd, sort_order: 0 },
      { id: 'item-port-s1', cycle_id: 'ciclo-semana-01', subject_id: 'subj-port', sort_order: 1 },
    ],
  } as unknown as StudyCycleWithSubjects;
  const semana2 = {
    id: 'ciclo-semana-02',
    name: 'ANPD — Semana 02 (05/01 a 11/01) — Fase 1',
    start_date: '2027-01-05',
    end_date: '2027-01-11',
    status: 'active',
    created_at: '2026-12-28T12:01:00.000Z',
    items: [{ id: 'item-lgpd-s2', cycle_id: 'ciclo-semana-02', subject_id: lgpd, sort_order: 0 }],
  } as unknown as StudyCycleWithSubjects;
  const cycles = [semana2, semana1];

  it('casa matéria + data com o ciclo que cobre a data (sessão de 29/12 na Semana 01)', () => {
    expect(resolveCycleLinkForSession(cycles, lgpd, '2026-12-29')).toEqual({
      cycleId: 'ciclo-semana-01',
      cycleSubjectId: 'item-lgpd-s1',
    });
    expect(resolveCycleLinkForSession(cycles, lgpd, '2027-01-06')).toEqual({
      cycleId: 'ciclo-semana-02',
      cycleSubjectId: 'item-lgpd-s2',
    });
    expect(resolveCycleLinkForSession(cycles, lgpd, '2026-12-20')).toBeNull();
    expect(resolveCycleLinkForSession(cycles, 'subj-fora', '2026-12-29')).toBeNull();
  });

  it('planeja reconciliação só da sessão órfã de 2h, sem recreditar a já vinculada', () => {
    const sessions = [
      {
        id: 'sessao-orfao-29-12',
        subject_id: lgpd,
        cycle_id: null,
        cycle_subject_id: null,
        session_date: '2026-12-29',
        net_seconds: 2 * 60 * 60,
        status: 'completed' as const,
        deleted_at: null,
      },
      {
        id: 'sessao-vinculada',
        subject_id: lgpd,
        cycle_id: 'ciclo-semana-01',
        cycle_subject_id: 'item-lgpd-s1',
        session_date: '2026-12-30',
        net_seconds: 60 * 60,
        status: 'completed' as const,
        deleted_at: null,
      },
      {
        id: 'sessao-cancelada',
        subject_id: lgpd,
        cycle_id: null,
        cycle_subject_id: null,
        session_date: '2026-12-29',
        net_seconds: 60 * 60,
        status: 'cancelled' as const,
        deleted_at: null,
      },
    ];
    expect(planOrphanStudySessionLinks(sessions, cycles)).toEqual([
      {
        sessionId: 'sessao-orfao-29-12',
        cycleId: 'ciclo-semana-01',
        cycleSubjectId: 'item-lgpd-s1',
        addedMinutes: 120,
      },
    ]);
  });
});
