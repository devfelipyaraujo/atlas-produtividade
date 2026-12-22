import { describe, it, expect } from 'vitest';
import {
  calculateAutoDistribution,
  calculateSessionNetSeconds,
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
});
