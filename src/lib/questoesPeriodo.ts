// Contagem de questões respondidas num período (Resumo da Semana e Relatórios).
//
// Fontes (todas em localStorage versionado, sem novas tabelas):
// - Questões ANPD (principais + banco comentado): cada resposta guarda `at`
//   (ISO) e `correct`, então o recorte por período é exato desde o início.
// - Resumos: respostas passaram a guardar data/resultado em `registros`
//   (30/12/2026); respostas anteriores não têm data e ficam fora da contagem
//   por período — sem retroativo inventado.
// - Simulados: tentativas finalizadas guardam `dataISO` e acertos/erros/
//   em branco; entram somadas e também identificadas à parte.
//
// A contagem reflete o estado atual das respostas datadas no período:
// trocar a resposta atualiza data/resultado (não conta em dobro) e limpar
// erradas/em branco remove o registro junto.

import { readAnpdProgress, type AnpdProgress } from '@/features/anpd/anpdData';
import {
  readResumosProgresso,
  type RegistroRespostaResumo,
} from '@/features/resumos/resumosData';
import {
  readSimuladoTentativas,
  type SimuladoTentativa,
} from '@/features/simulados/simuladosData';

export interface ContagemQuestoes {
  total: number;
  certas: number;
  erradas: number;
  emBranco: number;
  /** Líquida Cebraspe: certas − erradas. */
  liquida: number;
}

export interface QuestoesPeriodo extends ContagemQuestoes {
  porArea: {
    /** Questões ANPD principais. */
    anpd: ContagemQuestoes;
    /** Banco comentado importado. */
    banco: ContagemQuestoes;
    /** Questões dos cadernos do menu Resumos (só com registro datado). */
    resumos: ContagemQuestoes;
    /** Itens de simulados finalizados no período. */
    simulados: ContagemQuestoes;
  };
}

const vazia = (): ContagemQuestoes => ({
  total: 0,
  certas: 0,
  erradas: 0,
  emBranco: 0,
  liquida: 0,
});

function somar(c: ContagemQuestoes, resultado: 'certa' | 'errada' | 'branco', qtd = 1) {
  c.total += qtd;
  if (resultado === 'certa') c.certas += qtd;
  else if (resultado === 'errada') c.erradas += qtd;
  else c.emBranco += qtd;
  c.liquida = c.certas - c.erradas;
}

/** Data local (YYYY-MM-DD) de um instante ISO no fuso informado. */
export function dataLocalISO(atISO: string, timeZone: string): string | null {
  const d = new Date(atISO);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const dia = parts.find((p) => p.type === 'day')?.value;
  return y && m && dia ? `${y}-${m}-${dia}` : null;
}

const noPeriodo = (dataISO: string | null, inicio: string, fim: string) =>
  dataISO !== null && dataISO >= inicio && dataISO <= fim;

export interface FontesQuestoes {
  anpd: AnpdProgress;
  resumosRegistros: Record<string, Record<number, RegistroRespostaResumo>>;
  tentativas: SimuladoTentativa[];
}

/** Agregação pura (testável) das questões respondidas entre inicio e fim. */
export function agregarQuestoesPeriodo(
  inicio: string,
  fim: string,
  timeZone: string,
  fontes: FontesQuestoes,
): QuestoesPeriodo {
  const porArea = { anpd: vazia(), banco: vazia(), resumos: vazia(), simulados: vazia() };

  for (const [slug, respostas] of Object.entries(fontes.anpd ?? {})) {
    const destino = slug.endsWith('-banco') ? porArea.banco : porArea.anpd;
    for (const a of Object.values(respostas ?? {})) {
      if (!a?.at || !noPeriodo(dataLocalISO(a.at, timeZone), inicio, fim)) continue;
      if (a.choice === 'B') somar(destino, 'branco');
      else if (a.correct === true) somar(destino, 'certa');
      else if (a.correct === false) somar(destino, 'errada');
      // correct null sem ser em branco (ex.: discursiva): não é item julgável.
    }
  }

  for (const registros of Object.values(fontes.resumosRegistros ?? {})) {
    for (const reg of Object.values(registros ?? {})) {
      if (!reg?.at || !noPeriodo(dataLocalISO(reg.at, timeZone), inicio, fim)) continue;
      somar(porArea.resumos, reg.resultado);
    }
  }

  for (const t of fontes.tentativas ?? []) {
    const data = t.dataISO?.slice(0, 10) ?? null;
    if (!noPeriodo(data, inicio, fim)) continue;
    somar(porArea.simulados, 'certa', t.acertos ?? 0);
    somar(porArea.simulados, 'errada', t.erros ?? 0);
    somar(porArea.simulados, 'branco', t.emBranco ?? 0);
  }

  const total = vazia();
  for (const area of Object.values(porArea)) {
    total.total += area.total;
    total.certas += area.certas;
    total.erradas += area.erradas;
    total.emBranco += area.emBranco;
  }
  total.liquida = total.certas - total.erradas;
  return { ...total, porArea };
}

/** Lê o progresso local e agrega as questões do período. */
export function lerQuestoesPeriodo(
  inicio: string,
  fim: string,
  timeZone = 'America/Sao_Paulo',
): QuestoesPeriodo {
  return agregarQuestoesPeriodo(inicio, fim, timeZone, {
    anpd: readAnpdProgress(),
    resumosRegistros: readResumosProgresso().registros,
    tentativas: readSimuladoTentativas(),
  });
}
