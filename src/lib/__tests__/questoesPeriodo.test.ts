import { describe, expect, it } from 'vitest';
import { agregarQuestoesPeriodo, dataLocalISO } from '@/lib/questoesPeriodo';

const TZ = 'America/Sao_Paulo';
// Semana seg 29/12/2026 a dom 04/01/2027
const INICIO = '2026-12-29';
const FIM = '2027-01-04';

describe('agregarQuestoesPeriodo', () => {
  it('soma ANPD, banco, resumos e simulados com certas/erradas/em branco e líquida', () => {
    const r = agregarQuestoesPeriodo(INICIO, FIM, TZ, {
      anpd: {
        '15-seguranca': {
          '1': { choice: 'C', correct: true, at: '2026-12-30T13:00:00.000Z' },
          '2': { choice: 'E', correct: false, at: '2026-12-30T13:01:00.000Z' },
          '3': { choice: 'B', correct: null, at: '2026-12-30T13:02:00.000Z' },
          // fora do período
          '4': { choice: 'C', correct: true, at: '2026-12-20T13:00:00.000Z' },
        },
        '15-seguranca-banco': {
          '8': { choice: 'B', correct: null, at: '2026-12-30T14:00:00.000Z' },
          '9': { choice: 'C', correct: true, at: '2027-01-04T23:00:00.000Z' },
        },
      },
      resumosRegistros: {
        'seguranca/1-1': {
          1: { at: '2026-12-30T20:00:00.000Z', resultado: 'certa' },
          2: { at: '2026-12-30T20:01:00.000Z', resultado: 'errada' },
        },
      },
      tentativas: [
        {
          id: 't1',
          cadernoId: 'autoral',
          dataISO: '2027-01-02',
          acertos: 40,
          erros: 10,
          emBranco: 5,
        },
        {
          id: 't2',
          cadernoId: 'autoral',
          dataISO: '2026-12-01',
          acertos: 99,
          erros: 0,
          emBranco: 0,
        },
      ],
    });

    expect(r.porArea.anpd).toEqual({ total: 3, certas: 1, erradas: 1, emBranco: 1, liquida: 0 });
    expect(r.porArea.banco).toEqual({ total: 2, certas: 1, erradas: 0, emBranco: 1, liquida: 1 });
    expect(r.porArea.resumos).toEqual({
      total: 2,
      certas: 1,
      erradas: 1,
      emBranco: 0,
      liquida: 0,
    });
    expect(r.porArea.simulados).toEqual({
      total: 55,
      certas: 40,
      erradas: 10,
      emBranco: 5,
      liquida: 30,
    });
    expect(r.total).toBe(62);
    expect(r.certas).toBe(43);
    expect(r.erradas).toBe(12);
    expect(r.emBranco).toBe(7);
    expect(r.liquida).toBe(31);
  });

  it('respeita o fuso na virada do dia e ignora discursiva sem gabarito', () => {
    // 2026-12-29T02:30Z = 28/12 23:30 em São Paulo (fora da semana)
    expect(dataLocalISO('2026-12-29T02:30:00.000Z', TZ)).toBe('2026-12-28');
    const r = agregarQuestoesPeriodo(INICIO, FIM, TZ, {
      anpd: {
        '12-lgpd-banco': {
          '1': { choice: 'C', correct: null, at: '2026-12-30T13:00:00.000Z' },
          '2': { choice: 'C', correct: true, at: '2026-12-29T02:30:00.000Z' },
        },
      },
      resumosRegistros: {},
      tentativas: [],
    });
    expect(r.total).toBe(0);
  });

  it('8 respostas certas de Resumos datadas na migração entram na semana', () => {
    const registros = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [
        i + 1,
        { at: '2026-12-30T21:00:00.000Z', resultado: 'certa' as const },
      ]),
    );
    const r = agregarQuestoesPeriodo(INICIO, FIM, TZ, {
      anpd: {},
      resumosRegistros: { 'seguranca/1-1': registros },
      tentativas: [],
    });
    expect(r.porArea.resumos).toEqual({
      total: 8,
      certas: 8,
      erradas: 0,
      emBranco: 0,
      liquida: 8,
    });
    expect(r.total).toBe(8);
  });

  it('período vazio retorna zeros', () => {
    const r = agregarQuestoesPeriodo(INICIO, FIM, TZ, {
      anpd: {},
      resumosRegistros: {},
      tentativas: [],
    });
    expect(r).toMatchObject({ total: 0, certas: 0, erradas: 0, emBranco: 0, liquida: 0 });
  });
});
