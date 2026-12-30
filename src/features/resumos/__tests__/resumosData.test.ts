import { describe, expect, it } from 'vitest';
import {
  alternarConcluidoEm,
  contarConcluidos,
  ehErradaOuEmBranco,
  mostrarGabarito,
  statsQuestoes,
  type ResumoQuestao,
} from '../resumosData';

const questoes: ResumoQuestao[] = [
  { n: 1, tipo: 'CE', texto: 'a', alternativas: [], gabarito: 'C', comentario: '' },
  { n: 2, tipo: 'CE', texto: 'b', alternativas: [], gabarito: 'E', comentario: '' },
  { n: 3, tipo: 'CE', texto: 'c', alternativas: [], gabarito: 'C', comentario: '' },
  { n: 4, tipo: 'ME', texto: 'd', alternativas: ['x', 'y'], gabarito: 'B', comentario: '' },
];

describe('resumos — questões do bloco', () => {
  it('líquida = acertos − erros; em branco não pontua', () => {
    const s = statsQuestoes(questoes, { 1: 'C', 2: 'C', 3: 'B' });
    expect(s).toEqual({ respondidas: 3, acertos: 1, erros: 1, emBranco: 1, liquida: 0 });
  });

  it('em branco e não respondido não revelam gabarito', () => {
    expect(mostrarGabarito('B')).toBe(false);
    expect(mostrarGabarito(undefined)).toBe(false);
    expect(mostrarGabarito('C')).toBe(true);
    expect(mostrarGabarito('E')).toBe(true);
  });

  it('filtro só erradas/em branco ignora acertos e não respondidas', () => {
    expect(ehErradaOuEmBranco(questoes[0], 'C')).toBe(false);
    expect(ehErradaOuEmBranco(questoes[0], 'E')).toBe(true);
    expect(ehErradaOuEmBranco(questoes[0], 'B')).toBe(true);
    expect(ehErradaOuEmBranco(questoes[0], undefined)).toBe(false);
  });
});

describe('resumos — bloco concluído', () => {
  it('marca, desmarca removendo a chave e não muta o original', () => {
    const vazio: Record<string, boolean> = {};
    const marcado = alternarConcluidoEm(vazio, 'seguranca/1-1');
    expect(marcado).toEqual({ 'seguranca/1-1': true });
    expect(vazio).toEqual({});
    expect(alternarConcluidoEm(marcado, 'seguranca/1-1')).toEqual({});
  });

  it('conta concluídos só da matéria pedida', () => {
    const concluidos = { 'seguranca/1-1': true, 'seguranca/1-2': true, 'redes/1-1': true };
    expect(contarConcluidos(concluidos, 'seguranca', ['1-1', '1-2', '1-3'])).toBe(2);
    expect(contarConcluidos(concluidos, 'redes', ['1-1', '1-2'])).toBe(1);
    expect(contarConcluidos({}, 'seguranca', ['1-1'])).toBe(0);
  });
});
