import { describe, expect, it } from 'vitest';
import {
  alternarConcluidoEm,
  contarConcluidos,
  ehErradaOuEmBranco,
  materiasComRespostasSemRegistro,
  migrarRegistrosResumos,
  mostrarGabarito,
  statsQuestoes,
  type ResumosProgresso,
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

describe('resumos — migração de datas das respostas antigas', () => {
  const agora = '2026-12-30T21:00:00.000Z';
  // Bloco 1.1 de Segurança: 8 respostas certas sem registro (lançamento).
  const progresso: ResumosProgresso = {
    respostas: {
      'seguranca/1-1': { 1: 'C', 2: 'E', 3: 'C', 4: 'E', 5: 'C', 6: 'E', 7: 'C', 8: 'E' },
      'seguranca/1-2': { 1: 'B', 2: 'C' },
    },
    concluidos: {},
    registros: { 'seguranca/1-2': { 2: { at: '2026-12-30T15:00:00.000Z', resultado: 'errada' } } },
  };
  const gabaritos = {
    'seguranca/1-1': { 1: 'C', 2: 'E', 3: 'C', 4: 'E', 5: 'C', 6: 'E', 7: 'C', 8: 'E' },
    'seguranca/1-2': { 1: 'C', 2: 'C' },
  };

  it('data as respostas sem registro com o resultado do gabarito, sem redatar as demais', () => {
    expect(materiasComRespostasSemRegistro(progresso)).toEqual(['seguranca']);
    const { progresso: migrado, migradas } = migrarRegistrosResumos(progresso, gabaritos, agora);
    expect(migradas).toBe(9);
    expect(Object.values(migrado.registros['seguranca/1-1'])).toEqual(
      Array.from({ length: 8 }, () => ({ at: agora, resultado: 'certa' })),
    );
    expect(migrado.registros['seguranca/1-2'][1]).toEqual({ at: agora, resultado: 'branco' });
    // Registro já existente não é redatado nem recalculado.
    expect(migrado.registros['seguranca/1-2'][2]).toEqual({
      at: '2026-12-30T15:00:00.000Z',
      resultado: 'errada',
    });
    // Original intacto.
    expect(progresso.registros['seguranca/1-1']).toBeUndefined();
  });

  it('é idempotente: rodar de novo não migra nem conta em dobro', () => {
    const { progresso: migrado } = migrarRegistrosResumos(progresso, gabaritos, agora);
    const segunda = migrarRegistrosResumos(migrado, gabaritos, '2027-01-05T12:00:00.000Z');
    expect(segunda.migradas).toBe(0);
    expect(segunda.progresso).toBe(migrado);
    expect(materiasComRespostasSemRegistro(migrado)).toEqual([]);
  });
});
