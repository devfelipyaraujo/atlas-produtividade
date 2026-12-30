import { useEffect, useState } from 'react';

// ============================================================================
// Material ANPD — dados estáticos (public/anpd/*.json, carregados sob demanda)
// + progresso de questões em localStorage versionado.
// O vínculo matéria do Atlas ↔ material é por mapa explícito de nomes,
// sem depender dos IDs internos das matérias cadastradas pelo usuário.
// ============================================================================

export interface AnpdQuestao {
  n: number;
  texto: string;
  pre?: string;
  /** null nos itens discursivos do banco comentado (espelho de correção). */
  resposta: 'C' | 'E' | null;
  comentario: string;
  /** Banco comentado importado: assunto, tipo e fonte do item. */
  assunto?: string;
  tipo?: 'certo_errado' | 'discursiva';
  fonte?: string;
}

export interface AnpdSecao {
  titulo: string;
  questoes: AnpdQuestao[];
}

export interface AnpdMateria {
  slug: string;
  numero: number;
  nomeMaterial: string;
  nomeAtlas: string;
  resumoMd: string;
  secoes: AnpdSecao[];
  /** Questões extras do banco comentado (fora das faixas do cronograma). */
  banco?: AnpdQuestao[];
}

export interface AnpdIndiceMateria {
  slug: string;
  numero: number;
  nomeMaterial: string;
  nomeAtlas: string;
  totalQuestoes: number;
  totalBanco?: number;
  secoes: Array<{ titulo: string; inicio: number; fim: number; quantidade: number }>;
}

export interface AnpdFaixa {
  inicio: number;
  fim: number;
  quantidade: number;
  revisao?: boolean;
}

export interface AnpdBloco {
  periodo: 1 | 2;
  slug: string;
  nomeAtlas: string;
  tipo: 'conteudo' | 'revisao';
  secoes: string[];
  questoes: AnpdFaixa;
  observacao?: string;
}

export interface AnpdDia {
  data: string; // YYYY-MM-DD
  diaSemana: string;
  semana: number;
  fase: 1 | 2 | 3;
  blocos: AnpdBloco[];
  observacao?: string;
}

export interface AnpdCronograma {
  prova: string;
  inicio: string;
  fim: string;
  dias: AnpdDia[];
}

/**
 * Nome da matéria no Atlas → slug do material ANPD.
 * Aceita tanto o nome curto cadastrado originalmente quanto o nome real
 * da disciplina no Estratégia Concursos (renomeação pedida em 28/12/2026),
 * para o vínculo não quebrar antes/depois da renomeação na interface.
 */
export const ATLAS_NAME_TO_ANPD_SLUG: Record<string, string> = {
  'Proteção de Dados / LGPD': '12-protecao-de-dados-lgpd',
  'Proteção de Dados Pessoais e Obrigações das Plataformas Digitais':
    '12-protecao-de-dados-lgpd',
  'Segurança da Informação': '15-seguranca-da-informacao',
  'Língua Portuguesa': '01-lingua-portuguesa',
  'Banco de Dados': '04-banco-de-dados',
  'Redes de Computadores': '13-redes-de-computadores',
  'Desenvolvimento de Software': '06-desenvolvimento-de-software',
  'Arquitetura e Sistemas Operacionais': '03-arquitetura-sistemas-operacionais',
  'Inteligência Artificial': '09-inteligencia-artificial',
  'Governança de TI': '16-governanca-de-ti',
  'Governança de TI e Legislação Aplicada': '16-governanca-de-ti',
  'Direito Administrativo': '02-direito-administrativo',
  'Noções de Direito Administrativo': '02-direito-administrativo',
  'Marco Civil + Incidentes': '10-marco-civil-incidentes',
  'Marco Civil da Internet + Regulamento de Comunicação de Incidente de Segurança':
    '10-marco-civil-incidentes',
  'Regulação e Agências Reguladoras': '14-regulacao-agencias',
  Discursiva: '17-discursiva',
  'Passo Estratégico de TI': '18-passo-estrategico-ti',
  'Computação Forense': '05-computacao-forense',
  'Engenharia de Software (APIs REST)': '07-engenharia-de-software-apis-rest',
  'Engenharia de Software': '07-engenharia-de-software-apis-rest',
  'Ética Pública': '08-etica-publica',
  'Ética Pública e Responsabilidade Profissional': '08-etica-publica',
  'Crianças e Adolescentes no Digital': '11-criancas-adolescentes-digital',
  'Proteção de Crianças e Adolescentes no Ambiente Digital':
    '11-criancas-adolescentes-digital',
};

/** Nome real da disciplina (Estratégia) por slug, para exibição. */
export const ANPD_SLUG_TO_REAL_NAME: Record<string, string> = {
  '12-protecao-de-dados-lgpd':
    'Proteção de Dados Pessoais e Obrigações das Plataformas Digitais',
  '16-governanca-de-ti': 'Governança de TI e Legislação Aplicada',
  '02-direito-administrativo': 'Noções de Direito Administrativo',
  '10-marco-civil-incidentes':
    'Marco Civil da Internet + Regulamento de Comunicação de Incidente de Segurança',
  '07-engenharia-de-software-apis-rest': 'Engenharia de Software',
  '08-etica-publica': 'Ética Pública e Responsabilidade Profissional',
  '11-criancas-adolescentes-digital':
    'Proteção de Crianças e Adolescentes no Ambiente Digital',
};

/** Nome a exibir da matéria: o real, quando difere do nome curto dos dados. */
export function anpdDisplayName(slug: string, nomeAtlas: string): string {
  return ANPD_SLUG_TO_REAL_NAME[slug] ?? nomeAtlas;
}

export function anpdSlugForAtlasName(name: string | null | undefined): string | null {
  if (!name) return null;
  return ATLAS_NAME_TO_ANPD_SLUG[name.trim()] ?? null;
}

// ---------------------------------------------------------------------------
// Carregamento sob demanda (cache em memória por sessão)
// ---------------------------------------------------------------------------

const cache = new Map<string, Promise<unknown>>();

function fetchAnpdJson<T>(file: string): Promise<T> {
  const existing = cache.get(file);
  if (existing) return existing as Promise<T>;
  const promise = fetch(`${import.meta.env.BASE_URL}anpd/${file}`).then((res) => {
    if (!res.ok) throw new Error(`Material ANPD não carregou (${file}: HTTP ${res.status})`);
    return res.json() as Promise<T>;
  });
  // Não mantém promessa rejeitada em cache: permite tentar de novo.
  promise.catch(() => cache.delete(file));
  cache.set(file, promise);
  return promise;
}

export function loadAnpdIndice(): Promise<AnpdIndiceMateria[]> {
  return fetchAnpdJson<AnpdIndiceMateria[]>('indice.json');
}

export function loadAnpdCronograma(): Promise<AnpdCronograma> {
  return fetchAnpdJson<AnpdCronograma>('cronograma.json');
}

export function loadAnpdMateria(slug: string): Promise<AnpdMateria> {
  return fetchAnpdJson<AnpdMateria>(`${slug}.json`);
}

// ---------------------------------------------------------------------------
// Progresso (localStorage versionado; sem novas tabelas no Supabase)
// ---------------------------------------------------------------------------

export type AnpdChoice = 'C' | 'E' | 'B'; // Certo / Errado / Em branco

export interface AnpdAnswer {
  choice: AnpdChoice;
  /** true/false para C/E; null para em branco. */
  correct: boolean | null;
  at: string; // ISO
}

export type AnpdProgress = Record<string, Record<string, AnpdAnswer>>; // slug → n → resposta

/**
 * Gabarito/comentário só aparecem após responder Certo/Errado.
 * "Em branco" não revela a resposta — o item fica p/ refazer depois.
 */
export function shouldShowAnswerKey(answer: AnpdAnswer | undefined): boolean {
  return Boolean(answer) && answer?.choice !== 'B';
}

const PROGRESS_KEY = 'atlas-anpd-progress-v1';
const listeners = new Set<() => void>();

export function readAnpdProgress(): AnpdProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as AnpdProgress;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function answerAnpdQuestion(
  slug: string,
  questao: AnpdQuestao,
  choice: AnpdChoice,
): AnpdProgress {
  const progress = readAnpdProgress();
  const bySlug = { ...(progress[slug] ?? {}) };
  bySlug[String(questao.n)] = {
    choice,
    correct: choice === 'B' || questao.resposta === null ? null : choice === questao.resposta,
    at: new Date().toISOString(),
  };
  const next = { ...progress, [slug]: bySlug };
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  } catch {
    // Armazenamento cheio/indisponível: a prática continua, só não persiste.
  }
  listeners.forEach((fn) => fn());
  return next;
}

export function clearAnpdProgress(slug?: string): AnpdProgress {
  const progress = readAnpdProgress();
  const next = slug ? { ...progress, [slug]: {} } : {};
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  } catch {
    /* idem */
  }
  listeners.forEach((fn) => fn());
  return next;
}

/**
 * Mantém só os acertos: remove respostas erradas e em branco (choice 'B'),
 * para refazer apenas essas. Itens não respondidos não têm registro e os
 * discursivos do banco (sem certo/errado) nunca entram aqui.
 */
export function keepOnlyCorrectAnswers(
  answers: Record<string, AnpdAnswer> | undefined,
): Record<string, AnpdAnswer> {
  const kept: Record<string, AnpdAnswer> = {};
  for (const [n, a] of Object.entries(answers ?? {})) {
    if (a.correct === true) kept[n] = a;
  }
  return kept;
}

/** Limpa seletiva de um slug (ex.: `<slug>-banco`): só erradas/em branco. */
export function clearAnpdWrongOrBlank(slug: string): AnpdProgress {
  const progress = readAnpdProgress();
  const next = { ...progress, [slug]: keepOnlyCorrectAnswers(progress[slug]) };
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  } catch {
    /* idem */
  }
  listeners.forEach((fn) => fn());
  return next;
}

/** Hook reativo ao progresso (atualiza ao responder em qualquer tela). */
export function useAnpdProgress(): AnpdProgress {
  const [progress, setProgress] = useState<AnpdProgress>(() => readAnpdProgress());
  useEffect(() => {
    const update = () => setProgress(readAnpdProgress());
    listeners.add(update);
    window.addEventListener('storage', update);
    return () => {
      listeners.delete(update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return progress;
}

export interface AnpdStats {
  respondidas: number;
  acertos: number;
  erros: number;
  emBranco: number;
  /** Pontuação líquida Cebraspe: acertos − erros. */
  liquida: number;
  /** % de acertos sobre itens julgados (C/E), null se nenhum. */
  aproveitamento: number | null;
}

export function statsForAnswers(answers: Record<string, AnpdAnswer> | undefined): AnpdStats {
  let acertos = 0;
  let erros = 0;
  let emBranco = 0;
  for (const a of Object.values(answers ?? {})) {
    if (a.correct === true) acertos += 1;
    else if (a.correct === false) erros += 1;
    else emBranco += 1;
  }
  const julgadas = acertos + erros;
  return {
    respondidas: julgadas + emBranco,
    acertos,
    erros,
    emBranco,
    liquida: acertos - erros,
    aproveitamento: julgadas > 0 ? Math.round((acertos / julgadas) * 100) : null,
  };
}

export function statsForRange(
  progress: AnpdProgress,
  slug: string,
  inicio: number,
  fim: number,
): AnpdStats {
  const answers = progress[slug] ?? {};
  const subset: Record<string, AnpdAnswer> = {};
  for (let n = inicio; n <= fim; n += 1) {
    const a = answers[String(n)];
    if (a) subset[String(n)] = a;
  }
  return statsForAnswers(subset);
}

// ---------------------------------------------------------------------------
// Direcionamento pelo conteúdo do dia
// ---------------------------------------------------------------------------

export function diaDoCronograma(
  cronograma: AnpdCronograma,
  dataISO: string,
): AnpdDia | null {
  return cronograma.dias.find((d) => d.data === dataISO) ?? null;
}

/** Bloco da matéria numa data específica (null se a matéria não cai nesse dia). */
export function blocoDaMateriaNoDia(
  cronograma: AnpdCronograma,
  dataISO: string,
  slug: string,
): { dia: AnpdDia; bloco: AnpdBloco } | null {
  const dia = diaDoCronograma(cronograma, dataISO);
  const bloco = dia?.blocos.find((b) => b.slug === slug);
  return dia && bloco ? { dia, bloco } : null;
}

/**
 * Próxima faixa ainda não feita da matéria: primeiro bloco de conteúdo
 * (Fases 1–2) com questões sem resposta; se o conteúdo novo acabou,
 * o próximo bloco de revisão (Fase 3) a partir da data de referência.
 */
export function proximaFaixaDaMateria(
  cronograma: AnpdCronograma,
  slug: string,
  progress: AnpdProgress,
  dataReferenciaISO: string,
): { dia: AnpdDia; bloco: AnpdBloco } | null {
  const answers = progress[slug] ?? {};
  for (const dia of cronograma.dias) {
    const bloco = dia.blocos.find((b) => b.slug === slug && b.tipo === 'conteudo');
    if (!bloco) continue;
    let pendente = false;
    for (let n = bloco.questoes.inicio; n <= bloco.questoes.fim; n += 1) {
      if (!answers[String(n)]) {
        pendente = true;
        break;
      }
    }
    if (pendente) return { dia, bloco };
  }
  // Conteúdo novo esgotado: revisão mais próxima (da data em diante, senão a última).
  const revisoes = cronograma.dias
    .map((dia) => ({ dia, bloco: dia.blocos.find((b) => b.slug === slug && b.tipo === 'revisao') }))
    .filter((x): x is { dia: AnpdDia; bloco: AnpdBloco } => Boolean(x.bloco));
  return (
    revisoes.find((x) => x.dia.data >= dataReferenciaISO) ??
    revisoes[revisoes.length - 1] ??
    null
  );
}

/**
 * Faixa a oferecer ao finalizar uma sessão da matéria: a do dia, se a
 * matéria cai hoje; senão a próxima faixa ainda não feita.
 */
export function faixaAposSessao(
  cronograma: AnpdCronograma,
  slug: string,
  progress: AnpdProgress,
  hojeISO: string,
): { dia: AnpdDia; bloco: AnpdBloco; doDia: boolean } | null {
  const doDia = blocoDaMateriaNoDia(cronograma, hojeISO, slug);
  if (doDia) return { ...doDia, doDia: true };
  const proxima = proximaFaixaDaMateria(cronograma, slug, progress, hojeISO);
  return proxima ? { ...proxima, doDia: false } : null;
}
