import { describe, it, expect } from 'vitest';
import {
  analyzeTimeDistribution,
  calculateProductivityScore,
  computeWeeklyReviewData,
} from '../productivity';
import type { UnifiedTimelineEntry } from '@/types/database';

describe('Motor de Produtividade e Meu Tempo ATLAS', () => {
  it('não inventa pontuação quando não há registros reais', () => {
    const res = calculateProductivityScore({
      tasks: [],
      sessions: [],
      studyGoals: [],
      productivityGoals: [],
      rangeStart: '2026-12-21',
      rangeEnd: '2026-12-27',
      dailyStudyTargetMinutes: 120,
    });
    expect(res.hasData).toBe(false);
    expect(res.totalScore).toBe(0);
  });

  it('diferencia horários livres planejados de tempo não registrado e detecta conflitos', () => {
    const entries: UnifiedTimelineEntry[] = [
      {
        source_id: '1',
        source_type: 'task',
        user_id: 'u1',
        title: 'Trabalho Manhã',
        category_name: 'Trabalho',
        category_group: 'work',
        color: '#38BDF8',
        entry_date: '2026-12-21',
        start_time: '09:00',
        end_time: '11:00',
        planned_minutes: 120,
        actual_minutes: 150, // consumiu mais tempo
        status: 'completed',
        is_planned_free: false,
      },
      {
        source_id: '2',
        source_type: 'calendar_event',
        user_id: 'u1',
        title: 'Reunião sobreposta',
        category_name: 'Compromissos',
        category_group: 'appointment',
        color: '#06B6D4',
        entry_date: '2026-12-21',
        start_time: '10:30',
        end_time: '11:30',
        planned_minutes: 60,
        actual_minutes: 0, // não realizada
        status: 'pending',
        is_planned_free: false,
      },
      {
        source_id: '3',
        source_type: 'time_entry',
        user_id: 'u1',
        title: 'Descanso Planejado',
        category_name: 'Tempo Livre',
        category_group: 'free_time',
        color: '#34D399',
        entry_date: '2026-12-21',
        start_time: '12:00',
        end_time: '13:00',
        planned_minutes: 60,
        actual_minutes: 60,
        status: 'completed',
        is_planned_free: true,
      },
    ];

    // Janela 06:00-23:00 = 17h = 1020 min
    const res = analyzeTimeDistribution({
      entries,
      daysCount: 1,
      dayStartHour: 6,
      dayEndHour: 23,
    });

    expect(res.plannedFreeMinutes).toBe(60);
    // 1020 - (150 + 60 + 60) = 750 min não registrados
    expect(res.unregisteredMinutes).toBe(750);
    expect(res.overPlannedEntries.map((e) => e.source_id)).toEqual(['1']);
    expect(res.notDoneEntries.map((e) => e.source_id)).toEqual(['2']);
    expect(res.conflictIds.has('1')).toBe(true);
    expect(res.conflictIds.has('2')).toBe(true);
    expect(res.conflictIds.has('3')).toBe(false);
  });

  it('gera insights semanais apenas com dados reais sem fabricar números', () => {
    const res = computeWeeklyReviewData({
      weekStart: '2026-12-21',
      weekEnd: '2026-12-27',
      currentTasks: [],
      previousTasks: [],
      currentSessions: [
        {
          id: 's1',
          user_id: 'u1',
          subject_id: 'sub1',
          topic_id: null,
          cycle_id: null,
          cycle_subject_id: null,
          session_date: '2026-12-21',
          started_at: '2026-12-21T10:00:00Z',
          ended_at: '2026-12-21T12:00:00Z',
          planned_minutes: 120,
          net_seconds: 7200,
          paused_seconds: 0,
          activity_type: 'theory',
          mode: 'stopwatch',
          pomodoro_cycles_completed: 0,
          status: 'completed',
          notes: null,
          deleted_at: null,
          created_at: '2026-12-21T10:00:00Z',
          updated_at: '2026-12-21T12:00:00Z',
        },
      ],
      previousSessions: [],
      currentTimeline: [],
      previousTimeline: [],
      subjects: [
        {
          id: 'sub1',
          user_id: 'u1',
          name: 'Direito Constitucional',
          description: null,
          color: '#10B981',
          weekly_goal_minutes: 240,
          monthly_goal_minutes: 960,
          status: 'active',
          archived_at: null,
          created_at: '2026-12-21T00:00:00Z',
          updated_at: '2026-12-21T00:00:00Z',
        },
      ],
      studyGoals: [],
      productivityGoals: [],
      weeklyStudyTargetMinutes: 120,
    });

    expect(res.metrics.studyMinutes).toBe(120);
    expect(res.insights.some((i) => i.includes('Direito Constitucional'))).toBe(true);
    expect(res.insights.some((i) => i.includes('alcançada'))).toBe(true);
  });
});
