import { describe, expect, it } from 'vitest';
import {
  aproveitamentoLiquido,
  liquidaCebraspe,
  melhorTentativa,
  totalItens,
  type SimuladoTentativa,
} from '../simuladosData';

const tentativa = (partial: Partial<SimuladoTentativa>): SimuladoTentativa => ({
  id: 'x',
  cadernoId: 'anatel-2024-basicos',
  dataISO: '2026-12-30',
  acertos: 0,
  erros: 0,
  emBranco: 0,
  ...partial,
});

describe('simulados — padrão Cebraspe', () => {
  it('líquida = acertos − erros; em branco não pontua nem penaliza', () => {
    expect(liquidaCebraspe({ acertos: 80, erros: 15 })).toBe(65);
    expect(totalItens({ acertos: 80, erros: 15, emBranco: 5 })).toBe(100);
    expect(aproveitamentoLiquido({ acertos: 80, erros: 15, emBranco: 5 })).toBeCloseTo(0.65);
  });

  it('aproveitamento é null sem itens e pode ser negativo', () => {
    expect(aproveitamentoLiquido({ acertos: 0, erros: 0, emBranco: 0 })).toBeNull();
    expect(aproveitamentoLiquido({ acertos: 10, erros: 30, emBranco: 60 })).toBeCloseTo(-0.2);
  });

  it('melhor tentativa é por caderno e pela maior líquida', () => {
    const tentativas = [
      tentativa({ id: '1', acertos: 50, erros: 20 }),
      tentativa({ id: '2', acertos: 70, erros: 25 }),
      tentativa({ id: '3', cadernoId: 'outro', acertos: 99, erros: 0 }),
    ];
    expect(melhorTentativa(tentativas, 'anatel-2024-basicos')?.id).toBe('2');
    expect(melhorTentativa(tentativas, 'inexistente')).toBeNull();
  });
});

import { corrigirSimulado, type SimuladoItem } from '../simuladosData';

describe('simulados — correção no critério do edital', () => {
  const itens: SimuladoItem[] = [
    { n: 1, texto: 'a', gabarito: 'C' },
    { n: 2, texto: 'b', gabarito: 'E' },
    { n: 3, texto: 'c', gabarito: 'X' },
    { n: 4, texto: 'd', gabarito: 'C' },
  ];

  it('acerto soma, erro desconta, branco zero, anulado pontua para todos', () => {
    const r = corrigirSimulado(
      { id: 'x', nome: 'X', provaUrl: '', gabaritoUrl: '', notaMinima: 1 },
      itens,
      { 1: 'C', 2: 'C', 4: 'B' },
    );
    expect(r).toMatchObject({ acertos: 1, erros: 1, emBranco: 1, anulados: 1, nota: 1, aprovado: true });
  });

  it('peso 2 e desconto 0,5 conforme o edital do caderno', () => {
    const peso2 = corrigirSimulado(
      { id: 'x', nome: 'X', provaUrl: '', gabaritoUrl: '', pesoItem: 2, descontoErro: 2, notaMinima: 54 },
      itens,
      { 1: 'C', 2: 'C' },
    );
    expect(peso2.nota).toBe(2); // (1 acerto + 1 anulado) × 2 − 1 erro × 2
    expect(peso2.aprovado).toBe(false);
    const meio = corrigirSimulado(
      { id: 'x', nome: 'X', provaUrl: '', gabaritoUrl: '', descontoErro: 0.5, notaMinima: 10 },
      itens,
      { 1: 'C', 2: 'C' },
    );
    expect(meio.nota).toBe(1.5);
  });

  it('blocos com mínimo próprio reprovam mesmo com nota total suficiente', () => {
    const r = corrigirSimulado(
      {
        id: 'x', nome: 'X', provaUrl: '', gabaritoUrl: '', notaMinima: 1,
        blocos: [
          { nome: 'Básicos', inicio: 1, fim: 2, notaMinima: 2 },
          { nome: 'Específicos', inicio: 3, fim: 4, notaMinima: 1 },
        ],
      },
      itens,
      { 1: 'C', 2: 'C', 4: 'C' },
    );
    expect(r.nota).toBe(2);
    expect(r.blocos[0]).toMatchObject({ nota: 0, aprovado: false });
    expect(r.aprovado).toBe(false);
  });
});
