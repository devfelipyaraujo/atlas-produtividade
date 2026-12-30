import { useEffect, useState } from 'react';

// ============================================================================
// Simulados — provas Cebraspe equivalentes (public/simulados/provas.json,
// carregado sob demanda) + tentativas em localStorage versionado.
// O arquivo de origem traz identificação e links oficiais de prova/gabarito,
// sem as questões transcritas: o simulado é feito no PDF oficial e o
// resultado é registrado aqui no padrão Cebraspe (líquida = acertos − erros;
// em branco não pontua nem penaliza).
// ============================================================================

export interface SimuladoBloco {
  nome: string;
  inicio: number;
  fim: number;
  notaMinima: number;
}

export interface SimuladoCaderno {
  id: string;
  nome: string;
  provaUrl: string;
  gabaritoUrl: string;
  gabaritoRotulo?: string;
  tipo?: 'objetiva' | 'discursiva';
  totalItens?: number;
  gabaritoTipo?: 'definitivo' | 'preliminar' | 'autoral';
  /** Pontos por acerto (CGU específicos = 2). */
  pesoItem?: number;
  /** Pontos descontados por erro (Banco Central = 0,5). */
  descontoErro?: number;
  /** Nota mínima do bloco/caderno no edital. */
  notaMinima?: number;
  /** Blocos com mínimo próprio dentro do caderno (simulado autoral). */
  blocos?: SimuladoBloco[];
}

export interface SimuladoItem {
  n: number;
  disciplina?: string;
  contexto?: string;
  texto: string;
  gabarito: 'C' | 'E' | 'X';
  comentario?: string;
  figura?: boolean;
}

export interface SimuladoCadernoDados {
  id: string;
  gabaritoTipo: string;
  itens: SimuladoItem[];
  discursiva?: { comando: string; espelho: string };
}

export interface SimuladoDados {
  provaId: string;
  cadernos: SimuladoCadernoDados[];
}

const dadosCache = new Map<string, Promise<SimuladoDados>>();

export function loadSimuladoDados(provaId: string): Promise<SimuladoDados> {
  let promise = dadosCache.get(provaId);
  if (!promise) {
    promise = fetch(`${import.meta.env.BASE_URL}simulados/${provaId}.json`).then((res) => {
      if (!res.ok) throw new Error(`Falha ao carregar a prova (${res.status})`);
      return res.json() as Promise<SimuladoDados>;
    });
    promise.catch(() => dadosCache.delete(provaId));
    dadosCache.set(provaId, promise);
  }
  return promise;
}

export interface SimuladoProva {
  id: string;
  numero: number;
  orgao: string;
  cargo: string;
  dataProva: string;
  materiasQueBatem: string;
  criterioAprovacao?: string;
  cadernos: SimuladoCaderno[];
}

export interface SimuladosCatalogo {
  titulo: string;
  descricao: string;
  comoUsar: string;
  fonte: string;
  provas: SimuladoProva[];
}

let catalogoPromise: Promise<SimuladosCatalogo> | null = null;

export function loadSimuladosCatalogo(): Promise<SimuladosCatalogo> {
  if (!catalogoPromise) {
    catalogoPromise = fetch(`${import.meta.env.BASE_URL}simulados/provas.json`).then((res) => {
      if (!res.ok) throw new Error(`Falha ao carregar simulados (${res.status})`);
      return res.json() as Promise<SimuladosCatalogo>;
    });
    catalogoPromise.catch(() => {
      catalogoPromise = null;
    });
  }
  return catalogoPromise;
}

// ---------------------------------------------------------------------------
// Tentativas (localStorage versionado; sem novas tabelas no Supabase)
// ---------------------------------------------------------------------------

export interface SimuladoTentativa {
  id: string;
  cadernoId: string;
  /** ISO da data em que o simulado foi feito. */
  dataISO: string;
  acertos: number;
  erros: number;
  emBranco: number;
  /** Tempo gasto em minutos (opcional). */
  minutos?: number;
  /** Assuntos dos erros, para voltar ao resumo daquele bloco. */
  assuntosErros?: string;
  /** Nota final no critério do edital (peso/desconto do caderno). */
  nota?: number;
  notaMaxima?: number;
  aprovado?: boolean;
  anulados?: number;
}

export interface SimuladoEmAndamento {
  cadernoId: string;
  /** Epoch ms do início (cronômetro do simulado). */
  inicioEm: number;
}

export type RespostaSimulado = 'C' | 'E' | 'B';

export interface SimuladoSessao {
  cadernoId: string;
  respostas: Record<number, RespostaSimulado>;
  inicioEm: number;
  finalizadaEm?: number;
}

interface SimuladosState {
  tentativas: SimuladoTentativa[];
  emAndamento: SimuladoEmAndamento | null;
  sessoes: Record<string, SimuladoSessao>;
}

const STATE_KEY = 'atlas-simulados-v1';
const EMPTY_STATE: SimuladosState = { tentativas: [], emAndamento: null, sessoes: {} };

function readState(): SimuladosState {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<SimuladosState>;
    return {
      tentativas: Array.isArray(parsed.tentativas) ? parsed.tentativas : [],
      emAndamento: parsed.emAndamento ?? null,
      sessoes: parsed.sessoes && typeof parsed.sessoes === 'object' ? parsed.sessoes : {},
    };
  } catch {
    return EMPTY_STATE;
  }
}

function writeState(next: SimuladosState): SimuladosState {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(next));
  } catch {
    // Sem persistência (modo privado etc.): mantém só em memória.
  }
  return next;
}

/** Líquida Cebraspe: cada erro anula um acerto; em branco não pontua. */
export function liquidaCebraspe(t: Pick<SimuladoTentativa, 'acertos' | 'erros'>): number {
  return t.acertos - t.erros;
}

export function totalItens(t: Pick<SimuladoTentativa, 'acertos' | 'erros' | 'emBranco'>): number {
  return t.acertos + t.erros + t.emBranco;
}

/** Aproveitamento líquido sobre o total de itens (0–1, pode ser negativo). */
export function aproveitamentoLiquido(
  t: Pick<SimuladoTentativa, 'acertos' | 'erros' | 'emBranco'>,
): number | null {
  const total = totalItens(t);
  if (total === 0) return null;
  return liquidaCebraspe(t) / total;
}

export function melhorTentativa(
  tentativas: SimuladoTentativa[],
  cadernoId: string,
): SimuladoTentativa | null {
  let melhor: SimuladoTentativa | null = null;
  for (const t of tentativas) {
    if (t.cadernoId !== cadernoId) continue;
    const pontos = (x: SimuladoTentativa) =>
      (x.nota ?? liquidaCebraspe(x)) / Math.max(1, x.notaMaxima ?? totalItens(x));
    if (!melhor || pontos(t) > pontos(melhor)) melhor = t;
  }
  return melhor;
}

export interface ResultadoSimulado {
  acertos: number;
  erros: number;
  emBranco: number;
  anulados: number;
  nota: number;
  notaMaxima: number;
  aprovado: boolean;
  blocos: Array<{ nome: string; nota: number; notaMinima: number; aprovado: boolean }>;
}

/**
 * Corrige a prova no critério do edital do caderno: acerto soma pesoItem,
 * erro desconta descontoErro, em branco vale zero e item anulado pontua
 * para todos (como nos editais Cebraspe). Aprovado = nota do caderno e de
 * cada bloco (quando houver) iguais ou acima dos mínimos.
 */
export function corrigirSimulado(
  caderno: SimuladoCaderno,
  itens: SimuladoItem[],
  respostas: Record<number, RespostaSimulado>,
): ResultadoSimulado {
  const peso = caderno.pesoItem ?? 1;
  const desconto = caderno.descontoErro ?? 1;
  let acertos = 0;
  let erros = 0;
  let emBranco = 0;
  let anulados = 0;
  const notaBloco = new Map<string, number>();
  for (const item of itens) {
    const r = respostas[item.n];
    let pontos = 0;
    if (item.gabarito === 'X') {
      anulados += 1;
      pontos = peso;
    } else if (!r || r === 'B') {
      emBranco += 1;
    } else if (r === item.gabarito) {
      acertos += 1;
      pontos = peso;
    } else {
      erros += 1;
      pontos = -desconto;
    }
    const bloco = caderno.blocos?.find((b) => item.n >= b.inicio && item.n <= b.fim);
    if (bloco) notaBloco.set(bloco.nome, (notaBloco.get(bloco.nome) ?? 0) + pontos);
  }
  const nota = (acertos + anulados) * peso - erros * desconto;
  const blocos = (caderno.blocos ?? []).map((b) => {
    const notaDoBloco = notaBloco.get(b.nome) ?? 0;
    return {
      nome: b.nome,
      nota: notaDoBloco,
      notaMinima: b.notaMinima,
      aprovado: notaDoBloco >= b.notaMinima,
    };
  });
  const aprovado =
    nota >= (caderno.notaMinima ?? 0) && blocos.every((b) => b.aprovado);
  return {
    acertos,
    erros,
    emBranco,
    anulados,
    nota,
    notaMaxima: itens.length * peso,
    aprovado,
    blocos,
  };
}

/** Tentativas finalizadas (leitura avulsa, p/ agregação por período). */
export function readSimuladoTentativas(): SimuladoTentativa[] {
  return readState().tentativas;
}

export function useSimuladosState() {
  const [state, setState] = useState<SimuladosState>(() => readState());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STATE_KEY) setState(readState());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const iniciar = (cadernoId: string) =>
    setState((prev) =>
      writeState({ ...prev, emAndamento: { cadernoId, inicioEm: Date.now() } }),
    );

  const cancelarEmAndamento = () =>
    setState((prev) => writeState({ ...prev, emAndamento: null }));

  const registrar = (tentativa: Omit<SimuladoTentativa, 'id'>) =>
    setState((prev) =>
      writeState({
        ...prev,
        tentativas: [
          { ...tentativa, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
          ...prev.tentativas,
        ],
        emAndamento:
          prev.emAndamento?.cadernoId === tentativa.cadernoId ? null : prev.emAndamento,
      }),
    );

  const excluirTentativa = (id: string) =>
    setState((prev) =>
      writeState({ ...prev, tentativas: prev.tentativas.filter((t) => t.id !== id) }),
    );

  const salvarSessao = (sessao: SimuladoSessao) =>
    setState((prev) =>
      writeState({ ...prev, sessoes: { ...prev.sessoes, [sessao.cadernoId]: sessao } }),
    );

  const limparSessao = (cadernoId: string) =>
    setState((prev) => {
      const sessoes = { ...prev.sessoes };
      delete sessoes[cadernoId];
      return writeState({ ...prev, sessoes });
    });

  return {
    state,
    iniciar,
    cancelarEmAndamento,
    registrar,
    excluirTentativa,
    salvarSessao,
    limparSessao,
  };
}
