// Contagem de questões respondidas num período (Resumo da Semana e Relatórios).
//
// Fontes (todas em localStorage versionado, sem novas tabelas):
// - Questões ANPD (principais + banco comentado): cada resposta guarda `at`
//   (ISO) e `correct`, então o recorte por período é exato desde o início.
// - Resumos: respostas guardam data/resultado em `registros`. As feitas
//   antes desse registro existir (lançamento da área em 30/12/2026) são
//   datadas na migração de primeira leitura com a data atual, entrando na
//   semana/período corrente — sem isso, respostas do próprio dia do
//   lançamento apareciam como zero no Resumo da Semana.
// - Simulados: tentativas finalizadas guardam `dataISO` e acertos/erros/
//   em branco; entram somadas e também identificadas à parte.
//
// A contagem reflete o estado atual das respostas datadas no período:
// trocar a resposta atualiza data/resultado (não conta em dobro) e limpar
// erradas/em branco remove o registro junto.

import { useEffect, useState } from 'react';
import { readAnpdProgress, type AnpdProgress } from '@/features/anpd/anpdData';
import {
  loadResumosMateria,
  materiasComRespostasSemRegistro,
  migrarRegistrosResumos,
  readResumosProgresso,
  saveResumosProgresso,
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

let migracaoResumos: Promise<boolean> | null = null;

/**
 * Data (uma única vez) as respostas de Resumos feitas antes do registro de
 * data existir, usando os gabaritos dos cadernos para o resultado. Retorna
 * true se algo foi migrado. Falha de rede ao carregar um caderno não quebra
 * a tela: a migração tenta de novo na próxima leitura.
 */
export function garantirRegistrosResumosDatados(): Promise<boolean> {
  migracaoResumos ??= (async () => {
    const progresso = readResumosProgresso();
    const slugs = materiasComRespostasSemRegistro(progresso);
    if (slugs.length === 0) return false;
    const gabaritos: Record<string, Record<number, string>> = {};
    for (const slug of slugs) {
      const dados = await loadResumosMateria(slug);
      for (const resumo of dados.resumos) {
        gabaritos[`${slug}/${resumo.id}`] = Object.fromEntries(
          resumo.questoes.map((q) => [q.n, q.gabarito]),
        );
      }
    }
    // Relê o progresso: respostas novas durante o carregamento não se perdem.
    const { progresso: migrado, migradas } = migrarRegistrosResumos(
      readResumosProgresso(),
      gabaritos,
      new Date().toISOString(),
    );
    if (migradas === 0) return false;
    saveResumosProgresso(migrado);
    return true;
  })().catch(() => {
    migracaoResumos = null;
    return false;
  });
  return migracaoResumos;
}

/** Questões do período, já com a migração de datas dos Resumos aplicada. */
export function useQuestoesPeriodo(
  inicio: string,
  fim: string,
  timeZone = 'America/Sao_Paulo',
): QuestoesPeriodo {
  const [questoes, setQuestoes] = useState(() => lerQuestoesPeriodo(inicio, fim, timeZone));

  useEffect(() => {
    let ativo = true;
    setQuestoes(lerQuestoesPeriodo(inicio, fim, timeZone));
    void garantirRegistrosResumosDatados().then((migrou) => {
      if (ativo && migrou) setQuestoes(lerQuestoesPeriodo(inicio, fim, timeZone));
    });
    return () => {
      ativo = false;
    };
  }, [inicio, fim, timeZone]);

  return questoes;
}
