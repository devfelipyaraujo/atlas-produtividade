import { useEffect, useState } from 'react';

// ============================================================================
// Resumos — cadernos de estudo por matéria (public/resumos/indice.json +
// public/resumos/<materia>.json, carregados sob demanda), transcritos da
// pasta RESUMOS do Felipy. Cada resumo traz o texto, as questões Certo/Errado
// do simulado do bloco (com gabarito comentado) e a revisão ativa.
// Progresso em localStorage versionado; sem novas tabelas no Supabase.
// Regra da casa: "Em branco" NÃO revela gabarito nem comentário.
// ============================================================================

export interface ResumoQuestao {
  n: number;
  tipo: 'CE' | 'ME';
  texto: string;
  alternativas: string[];
  /** 'C'/'E' no Certo/Errado; letra da alternativa na múltipla escolha. */
  gabarito: string;
  comentario: string;
}

export interface ResumoRevisao {
  n: number;
  texto: string;
  resposta: string;
}

export interface Resumo {
  id: string;
  titulo: string;
  arquivo: string;
  md: string;
  questoes: ResumoQuestao[];
  revisao: ResumoRevisao[];
}

export interface ResumoIndiceItem {
  id: string;
  titulo: string;
  questoes: number;
  revisao: number;
}

export interface ResumosMateria {
  slug: string;
  nome: string;
  nomePasta: string;
  totalResumos: number;
  totalQuestoes: number;
  totalRevisao: number;
  resumos: ResumoIndiceItem[];
}

export interface ResumosIndice {
  materias: ResumosMateria[];
  totalResumos: number;
  totalQuestoes: number;
  totalRevisao: number;
}

export interface ResumosMateriaDados {
  slug: string;
  resumos: Resumo[];
}

const cache = new Map<string, Promise<unknown>>();

function loadJson<T>(path: string): Promise<T> {
  let promise = cache.get(path) as Promise<T> | undefined;
  if (!promise) {
    promise = fetch(`${import.meta.env.BASE_URL}resumos/${path}`).then((res) => {
      if (!res.ok) throw new Error(`Falha ao carregar resumos (${res.status})`);
      return res.json() as Promise<T>;
    });
    promise.catch(() => cache.delete(path));
    cache.set(path, promise);
  }
  return promise;
}

export const loadResumosIndice = () => loadJson<ResumosIndice>('indice.json');
export const loadResumosMateria = (slug: string) =>
  loadJson<ResumosMateriaDados>(`${slug}.json`);

// ---------------------------------------------------------------------------
// Progresso: respostas por resumo (chave "<materiaSlug>/<resumoId>")
// ---------------------------------------------------------------------------

/** 'C'/'E' (Certo/Errado), letra A–E (múltipla escolha) ou 'B' = em branco no CE; na ME, em branco é '—'. */
export type RespostaResumo = string;

export type ResultadoRespostaResumo = 'certa' | 'errada' | 'branco';

/** Registro datado de uma resposta, p/ contagem por período (semana/relatórios). */
export interface RegistroRespostaResumo {
  /** ISO do momento da resposta. */
  at: string;
  resultado: ResultadoRespostaResumo;
}

export interface ResumosProgresso {
  respostas: Record<string, Record<number, RespostaResumo>>;
  /** Blocos marcados como concluídos, chave "<materiaSlug>/<resumoId>". */
  concluidos: Record<string, boolean>;
  /**
   * Data/resultado de cada resposta, chave "<materiaSlug>/<resumoId>".
   * Respostas feitas antes deste registro existir são datadas na migração
   * (primeira leitura) com a data atual — a área Resumos foi lançada em
   * 30/12/2026, então as respostas existentes são desse lançamento e
   * entram na semana/período corrente.
   */
  registros: Record<string, Record<number, RegistroRespostaResumo>>;
}

const PROGRESS_KEY = 'atlas-resumos-progress-v1';

function loadProgresso(): ResumosProgresso {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ResumosProgresso>;
      if (parsed && typeof parsed.respostas === 'object') {
        // Progresso salvo antes do checkbox não tem `concluidos`: assume vazio.
        return {
          respostas: parsed.respostas ?? {},
          concluidos:
            parsed.concluidos && typeof parsed.concluidos === 'object'
              ? parsed.concluidos
              : {},
          registros:
            parsed.registros && typeof parsed.registros === 'object' ? parsed.registros : {},
        };
      }
    }
  } catch {
    // progresso corrompido: recomeça vazio
  }
  return { respostas: {}, concluidos: {}, registros: {} };
}

export function resultadoDaResposta(
  resposta: RespostaResumo,
  gabarito: string | undefined,
): ResultadoRespostaResumo {
  if (resposta === 'B' || resposta === EM_BRANCO) return 'branco';
  return gabarito !== undefined && resposta === gabarito ? 'certa' : 'errada';
}

/** Leitura avulsa do progresso (p/ agregação por período fora da tela). */
export function readResumosProgresso(): ResumosProgresso {
  return loadProgresso();
}

/** Gravação avulsa do progresso (p/ migração fora da tela de Resumos). */
export function saveResumosProgresso(progresso: ResumosProgresso): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progresso));
  } catch {
    // sem espaço: mantém só em memória
  }
}

/** Matérias com respostas ainda sem registro datado (precisam de migração). */
export function materiasComRespostasSemRegistro(progresso: ResumosProgresso): string[] {
  const slugs = new Set<string>();
  for (const [chave, respostas] of Object.entries(progresso.respostas)) {
    const registros = progresso.registros[chave] ?? {};
    if (Object.keys(respostas).some((n) => !registros[Number(n)])) {
      slugs.add(chave.split('/')[0]);
    }
  }
  return [...slugs];
}

/**
 * Migração idempotente: data as respostas sem registro com `agoraISO` e o
 * resultado calculado pelo gabarito já salvo. Respostas já registradas não
 * são redatadas; sem gabarito conhecido (questão removida), só em branco é
 * migrado. Não muta o progresso original.
 */
export function migrarRegistrosResumos(
  progresso: ResumosProgresso,
  gabaritos: Record<string, Record<number, string>>,
  agoraISO: string,
): { progresso: ResumosProgresso; migradas: number } {
  let migradas = 0;
  const registros: ResumosProgresso['registros'] = { ...progresso.registros };
  for (const [chave, respostas] of Object.entries(progresso.respostas)) {
    const atuais = registros[chave] ?? {};
    let proximos: Record<number, RegistroRespostaResumo> | null = null;
    for (const [nTexto, resposta] of Object.entries(respostas)) {
      const n = Number(nTexto);
      if (atuais[n]) continue;
      const gabarito = gabaritos[chave]?.[n];
      if (gabarito === undefined && resposta !== 'B' && resposta !== EM_BRANCO) continue;
      proximos ??= { ...atuais };
      proximos[n] = { at: agoraISO, resultado: resultadoDaResposta(resposta, gabarito) };
      migradas += 1;
    }
    if (proximos) registros[chave] = proximos;
  }
  if (migradas === 0) return { progresso, migradas };
  return { progresso: { ...progresso, registros }, migradas };
}

export function useResumosProgresso() {
  const [progresso, setProgresso] = useState<ResumosProgresso>(loadProgresso);

  useEffect(() => {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(progresso));
    } catch {
      // sem espaço: mantém só em memória
    }
  }, [progresso]);

  const responder = (chave: string, n: number, resposta: RespostaResumo, gabarito?: string) =>
    setProgresso((prev) => ({
      ...prev,
      respostas: {
        ...prev.respostas,
        [chave]: { ...prev.respostas[chave], [n]: resposta },
      },
      registros: {
        ...prev.registros,
        [chave]: {
          ...prev.registros[chave],
          [n]: { at: new Date().toISOString(), resultado: resultadoDaResposta(resposta, gabarito) },
        },
      },
    }));

  /** Marca/desmarca o bloco (resumo) como concluído. */
  const alternarConcluido = (chave: string) =>
    setProgresso((prev) => ({
      ...prev,
      concluidos: alternarConcluidoEm(prev.concluidos, chave),
    }));

  /** Limpa só erradas/em branco do resumo, preservando os acertos. */
  const limparErradasEmBranco = (chave: string, questoes: ResumoQuestao[]) =>
    setProgresso((prev) => {
      const atual = prev.respostas[chave] ?? {};
      const gabarito = new Map(questoes.map((q) => [q.n, q.gabarito]));
      const mantidas: Record<number, RespostaResumo> = {};
      for (const [n, r] of Object.entries(atual)) {
        if (r !== 'B' && r !== '—' && gabarito.get(Number(n)) === r) mantidas[Number(n)] = r;
      }
      const registrosMantidos: Record<number, RegistroRespostaResumo> = {};
      for (const n of Object.keys(mantidas)) {
        const reg = prev.registros[chave]?.[Number(n)];
        if (reg) registrosMantidos[Number(n)] = reg;
      }
      return {
        ...prev,
        respostas: { ...prev.respostas, [chave]: mantidas },
        registros: { ...prev.registros, [chave]: registrosMantidos },
      };
    });

  return { progresso, responder, limparErradasEmBranco, alternarConcluido };
}

// ---------------------------------------------------------------------------
// Lógica pura (testável)
// ---------------------------------------------------------------------------

export interface ResumoStats {
  respondidas: number;
  acertos: number;
  erros: number;
  emBranco: number;
  liquida: number;
}

export function statsQuestoes(
  questoes: ResumoQuestao[],
  respostas: Record<number, RespostaResumo> | undefined,
): ResumoStats {
  let acertos = 0;
  let erros = 0;
  let emBranco = 0;
  for (const q of questoes) {
    const r = respostas?.[q.n];
    if (r === 'B' || r === '—') emBranco += 1;
    else if (r === q.gabarito) acertos += 1;
    else if (r) erros += 1;
  }
  return {
    respondidas: acertos + erros + emBranco,
    acertos,
    erros,
    emBranco,
    liquida: acertos - erros,
  };
}

/** Gabarito/comentário só aparecem após responder Certo ou Errado. */
export const EM_BRANCO = '—';

export function mostrarGabarito(resposta: RespostaResumo | undefined): boolean {
  return resposta !== undefined && resposta !== 'B' && resposta !== EM_BRANCO;
}

export function ehErradaOuEmBranco(
  questao: ResumoQuestao,
  resposta: RespostaResumo | undefined,
): boolean {
  return resposta === 'B' || resposta === '—' || (resposta !== undefined && resposta !== questao.gabarito);
}

/** Alterna o concluído de um bloco; desmarcar remove a chave. */
export function alternarConcluidoEm(
  concluidos: Record<string, boolean>,
  chave: string,
): Record<string, boolean> {
  const proximos = { ...concluidos };
  if (proximos[chave]) delete proximos[chave];
  else proximos[chave] = true;
  return proximos;
}

/** Quantos blocos da matéria estão marcados como concluídos. */
export function contarConcluidos(
  concluidos: Record<string, boolean>,
  materiaSlug: string,
  resumoIds: string[],
): number {
  return resumoIds.filter((id) => concluidos[`${materiaSlug}/${id}`]).length;
}
