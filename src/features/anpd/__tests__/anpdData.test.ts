import { describe, it, expect } from 'vitest';
import {
  anpdSlugForAtlasName,
  blocoDaMateriaNoDia,
  faixaAposSessao,
  keepOnlyCorrectAnswers,
  proximaFaixaDaMateria,
  shouldShowAnswerKey,
  statsForAnswers,
  type AnpdCronograma,
  type AnpdProgress,
} from '../anpdData';

const cronograma: AnpdCronograma = {
  prova: '2027-04-18',
  inicio: '2026-12-28',
  fim: '2027-04-09',
  dias: [
    {
      data: '2026-12-28',
      diaSemana: 'Segunda',
      semana: 1,
      fase: 1,
      blocos: [
        {
          periodo: 1,
          slug: '12-protecao-de-dados-lgpd',
          nomeAtlas: 'Proteção de Dados / LGPD',
          tipo: 'conteudo',
          secoes: ['Fundamentos'],
          questoes: { inicio: 1, fim: 6, quantidade: 6 },
        },
        {
          periodo: 2,
          slug: '01-lingua-portuguesa',
          nomeAtlas: 'Língua Portuguesa',
          tipo: 'conteudo',
          secoes: ['Interpretação'],
          questoes: { inicio: 1, fim: 10, quantidade: 10 },
        },
      ],
    },
    {
      data: '2027-01-06',
      diaSemana: 'Quarta',
      semana: 2,
      fase: 1,
      blocos: [
        {
          periodo: 1,
          slug: '12-protecao-de-dados-lgpd',
          nomeAtlas: 'Proteção de Dados / LGPD',
          tipo: 'conteudo',
          secoes: ['Bases legais'],
          questoes: { inicio: 7, fim: 12, quantidade: 6 },
        },
        {
          periodo: 2,
          slug: '16-governanca-de-ti',
          nomeAtlas: 'Governança de TI',
          tipo: 'conteudo',
          secoes: ['COBIT'],
          questoes: { inicio: 1, fim: 13, quantidade: 13 },
        },
      ],
    },
    {
      data: '2027-03-22',
      diaSemana: 'Segunda',
      semana: 13,
      fase: 3,
      blocos: [
        {
          periodo: 1,
          slug: '12-protecao-de-dados-lgpd',
          nomeAtlas: 'Proteção de Dados / LGPD',
          tipo: 'revisao',
          secoes: ['Fundamentos', 'Bases legais'],
          questoes: { inicio: 1, fim: 100, quantidade: 100, revisao: true },
        },
        {
          periodo: 2,
          slug: '01-lingua-portuguesa',
          nomeAtlas: 'Língua Portuguesa',
          tipo: 'revisao',
          secoes: ['Interpretação'],
          questoes: { inicio: 1, fim: 100, quantidade: 100, revisao: true },
        },
      ],
    },
  ],
};

const LGPD = '12-protecao-de-dados-lgpd';

describe('Material ANPD — direcionamento por conteúdo do dia', () => {
  it('vincula matéria do Atlas ao material por nome exato', () => {
    expect(anpdSlugForAtlasName('Proteção de Dados / LGPD')).toBe(LGPD);
    expect(anpdSlugForAtlasName('Matéria qualquer')).toBeNull();
    expect(anpdSlugForAtlasName(null)).toBeNull();
  });

  it('aceita também o nome real da disciplina no Estratégia', () => {
    expect(
      anpdSlugForAtlasName(
        'Proteção de Dados Pessoais e Obrigações das Plataformas Digitais',
      ),
    ).toBe(LGPD);
    expect(anpdSlugForAtlasName('Noções de Direito Administrativo')).toBe(
      '02-direito-administrativo',
    );
    expect(anpdSlugForAtlasName('Engenharia de Software')).toBe(
      '07-engenharia-de-software-apis-rest',
    );
    expect(
      anpdSlugForAtlasName('Ética Pública e Responsabilidade Profissional'),
    ).toBe('08-etica-publica');
    expect(
      anpdSlugForAtlasName(
        'Marco Civil da Internet + Regulamento de Comunicação de Incidente de Segurança',
      ),
    ).toBe('10-marco-civil-incidentes');
    expect(
      anpdSlugForAtlasName(
        'Proteção de Crianças e Adolescentes no Ambiente Digital',
      ),
    ).toBe('11-criancas-adolescentes-digital');
    expect(anpdSlugForAtlasName('Governança de TI e Legislação Aplicada')).toBe(
      '16-governanca-de-ti',
    );
  });

  it('encontra o bloco da matéria no dia do cronograma', () => {
    const found = blocoDaMateriaNoDia(cronograma, '2026-12-28', LGPD);
    expect(found?.bloco.questoes).toEqual({ inicio: 1, fim: 6, quantidade: 6 });
    expect(blocoDaMateriaNoDia(cronograma, '2026-12-29', LGPD)).toBeNull();
  });

  it('após a sessão, oferece a faixa do dia quando a matéria cai hoje', () => {
    const faixa = faixaAposSessao(cronograma, LGPD, {}, '2026-12-28');
    expect(faixa?.doDia).toBe(true);
    expect(faixa?.bloco.questoes.inicio).toBe(1);
  });

  it('fora do dia, oferece a próxima faixa ainda não feita', () => {
    const progress: AnpdProgress = {
      [LGPD]: Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((n) => [
          String(n),
          { choice: 'C' as const, correct: true, at: '2026-12-28T12:00:00Z' },
        ]),
      ),
    };
    const faixa = faixaAposSessao(cronograma, LGPD, progress, '2026-12-30');
    expect(faixa?.doDia).toBe(false);
    expect(faixa?.dia.data).toBe('2027-01-06');
    expect(faixa?.bloco.questoes).toEqual({ inicio: 7, fim: 12, quantidade: 6 });
  });

  it('com o conteúdo novo esgotado, cai para a revisão da Fase 3', () => {
    const answers: AnpdProgress[string] = {};
    for (let n = 1; n <= 12; n += 1) {
      answers[String(n)] = { choice: 'E', correct: false, at: '2027-01-06T12:00:00Z' };
    }
    const faixa = proximaFaixaDaMateria(cronograma, LGPD, { [LGPD]: answers }, '2027-02-01');
    expect(faixa?.bloco.tipo).toBe('revisao');
    expect(faixa?.dia.data).toBe('2027-03-22');
  });

  it('calcula a pontuação líquida Cebraspe (acertos − erros, branco neutro)', () => {
    const stats = statsForAnswers({
      '1': { choice: 'C', correct: true, at: '' },
      '2': { choice: 'E', correct: true, at: '' },
      '3': { choice: 'C', correct: false, at: '' },
      '4': { choice: 'B', correct: null, at: '' },
    });
    expect(stats).toMatchObject({ respondidas: 4, acertos: 2, erros: 1, emBranco: 1, liquida: 1 });
  });

  it('limpa seletiva mantém só acertos (erradas e em branco saem p/ refazer)', () => {
    const kept = keepOnlyCorrectAnswers({
      '1': { choice: 'C', correct: true, at: '' },
      '2': { choice: 'C', correct: false, at: '' },
      '3': { choice: 'B', correct: null, at: '' },
      '4': { choice: 'E', correct: true, at: '' },
    });
    expect(Object.keys(kept).sort()).toEqual(['1', '4']);
    expect(keepOnlyCorrectAnswers(undefined)).toEqual({});
  });

  it('em branco não revela gabarito/comentário; Certo/Errado revelam', () => {
    expect(shouldShowAnswerKey(undefined)).toBe(false);
    expect(shouldShowAnswerKey({ choice: 'B', correct: null, at: '' })).toBe(false);
    expect(shouldShowAnswerKey({ choice: 'C', correct: true, at: '' })).toBe(true);
    expect(shouldShowAnswerKey({ choice: 'E', correct: false, at: '' })).toBe(true);
  });
});
