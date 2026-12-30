import React from 'react';
import {
  CheckCircle2,
  CircleHelp,
  ClipboardCheck,
  MinusCircle,
  TrendingUp,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { ContagemQuestoes, QuestoesPeriodo } from '@/lib/questoesPeriodo';

const AREAS: Array<{ chave: keyof QuestoesPeriodo['porArea']; rotulo: string }> = [
  { chave: 'anpd', rotulo: 'Questões ANPD' },
  { chave: 'banco', rotulo: 'Banco comentado' },
  { chave: 'resumos', rotulo: 'Resumos' },
  { chave: 'simulados', rotulo: 'Simulados finalizados' },
];

/** Percentual inteiro de `parte` sobre `total` (0 quando não há questões). */
function pct(parte: number, total: number): number {
  return total > 0 ? Math.round((parte / total) * 100) : 0;
}

interface Metrica {
  rotulo: string;
  valor: number;
  icone: LucideIcon;
  /** Classes do número e do ícone. */
  cor: string;
  /** Classes do fundo do ícone. */
  fundoIcone: string;
  hoverBorda: string;
  rodape: React.ReactNode;
  destaque?: boolean;
}

/**
 * Bloco de questões do período, reusado no Resumo da Semana e nos Relatórios.
 * Visual da referência enviada pelo Felipy (30/12/2026): cabeçalho com selo de
 * % de acerto, 5 cards de métricas com barras/percentuais e detalhamento por
 * origem. Cores pelos tokens do Atlas (surface/card/destaque e
 * verde/rose/âmbar/sky nos mesmos papéis da referência), ícones lucide
 * equivalentes aos Material Symbols da referência.
 */
export function QuestoesPeriodoCard({
  titulo,
  questoes,
}: {
  titulo: string;
  questoes: QuestoesPeriodo;
}) {
  const { total, certas, erradas, emBranco, liquida } = questoes;
  const pctCertas = pct(certas, total);
  const pctErradas = pct(erradas, total);
  const pctBranco = pct(emBranco, total);
  const pctLiquida = pct(liquida, total);

  const barra = (percentual: number, corBarra: string, rotulo: string, corTexto: string) => (
    <div className="space-y-1.5">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]/60">
        <div
          className={`h-full rounded-full ${corBarra}`}
          style={{ width: `${Math.min(100, Math.max(0, percentual))}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-xs tabular-nums text-[var(--text-secondary)]">
        <span>{rotulo}</span>
        <span className={`font-medium ${corTexto}`}>{percentual}%</span>
      </div>
    </div>
  );

  const metricas: Metrica[] = [
    {
      rotulo: 'Questões',
      valor: total,
      icone: CircleHelp,
      cor: 'text-[var(--text-primary)]',
      fundoIcone: 'bg-[var(--bg-hover)] text-[var(--text-secondary)]',
      hoverBorda: 'hover:border-[var(--border-strong)]',
      rodape: (
        <div className="flex items-center justify-between border-t border-[var(--border)]/80 pt-2.5 text-xs text-[var(--text-secondary)]">
          <span>Total no período</span>
          <span className="font-medium tabular-nums text-[var(--text-primary)]">
            {total > 0 ? '100%' : '0%'}
          </span>
        </div>
      ),
    },
    {
      rotulo: 'Certas',
      valor: certas,
      icone: CheckCircle2,
      cor: 'text-[var(--emerald)]',
      fundoIcone: 'bg-[var(--emerald-soft)] text-[var(--emerald)]',
      hoverBorda: 'hover:border-[var(--emerald)]/30',
      rodape: barra(pctCertas, 'bg-[var(--emerald)]', 'Aproveitamento', 'text-[var(--emerald)]'),
    },
    {
      rotulo: 'Erradas',
      valor: erradas,
      icone: XCircle,
      cor: 'text-[var(--rose)]',
      fundoIcone: 'bg-[var(--rose-soft)] text-[var(--rose)]',
      hoverBorda: 'hover:border-[var(--rose)]/30',
      rodape: barra(pctErradas, 'bg-[var(--rose)]', 'Taxa de erro', 'text-[var(--rose)]'),
    },
    {
      rotulo: 'Em branco',
      valor: emBranco,
      icone: MinusCircle,
      cor: 'text-[var(--amber)]',
      fundoIcone: 'bg-[var(--amber-soft)] text-[var(--amber)]',
      hoverBorda: 'hover:border-[var(--amber)]/30',
      rodape: barra(pctBranco, 'bg-[var(--amber)]', 'Não respondidas', 'text-[var(--amber)]'),
    },
    {
      rotulo: 'Líquida',
      valor: liquida,
      icone: TrendingUp,
      cor: 'text-[var(--accent)]',
      fundoIcone: 'bg-[var(--accent-soft)] text-[var(--accent)]',
      hoverBorda: 'hover:border-[var(--accent)]/50',
      destaque: true,
      rodape: (
        <div className="flex items-center justify-between border-t border-[var(--accent)]/20 pt-2.5 text-xs tabular-nums text-[var(--text-secondary)]">
          <span>
            {certas} certas − {erradas} erradas
          </span>
          <span className="font-semibold text-[var(--accent)]">{pctLiquida}%</span>
        </div>
      ),
    },
  ];

  return (
    <section
      aria-label={titulo}
      className="flex w-full flex-col gap-5 rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-md)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent)]/20 bg-[var(--accent-soft)] text-[var(--accent)]">
            <ClipboardCheck className="h-[18px] w-[18px]" />
          </span>
          <h3 className="font-display text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
            {titulo}
          </h3>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-hover)] px-3 py-1 text-xs font-medium tabular-nums text-[var(--text-secondary)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--emerald)]" />
          {pctCertas}% de acerto
        </span>
      </header>

      <div className="grid grid-cols-1 items-stretch gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        {metricas.map((m) => (
          <article
            key={m.rotulo}
            className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors ${m.hoverBorda} ${
              m.destaque
                ? 'border-[var(--accent)]/30 bg-[color-mix(in_srgb,var(--accent)_8%,var(--bg-card))]'
                : 'border-[var(--border)] bg-[var(--bg-card)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs uppercase tracking-wider ${
                  m.destaque
                    ? 'font-semibold text-[var(--accent)]'
                    : 'font-medium text-[var(--text-secondary)]'
                }`}
              >
                {m.rotulo}
              </span>
              <span
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${m.fundoIcone}`}
              >
                <m.icone className="h-4 w-4" />
              </span>
            </div>
            <p className={`text-3xl font-bold tabular-nums tracking-tight ${m.cor}`}>{m.valor}</p>
            {m.rodape}
          </article>
        ))}
      </div>

      <div className="divide-y divide-[var(--border)]/80 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]/70">
        {AREAS.map(({ chave, rotulo }) => {
          const c: ContagemQuestoes = questoes.porArea[chave];
          const zerada = c.total === 0;
          const separador = (k: string) => (
            <span
              key={k}
              className={zerada ? 'text-[var(--text-muted)]/60' : 'text-[var(--text-muted)]'}
            >
              •
            </span>
          );
          return (
            <div
              key={chave}
              className={`grid grid-cols-1 gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_460px] sm:items-center ${
                zerada ? 'text-[var(--text-muted)]' : ''
              }`}
            >
              <span
                className={`font-medium ${
                  zerada ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {rotulo}
              </span>
              <div
                className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums ${
                  zerada ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <span className={zerada ? '' : 'font-medium text-[var(--text-primary)]'}>
                  {c.total} questões
                </span>
                {separador('s1')}
                <span className={zerada || c.certas === 0 ? '' : 'text-[var(--emerald)]'}>
                  {c.certas} certas
                </span>
                {separador('s2')}
                <span className={zerada || c.erradas === 0 ? '' : 'text-[var(--rose)]'}>
                  {c.erradas} erradas
                </span>
                {separador('s3')}
                <span className={zerada || c.emBranco === 0 ? '' : 'text-[var(--amber)]'}>
                  {c.emBranco} em branco
                </span>
                {separador('s4')}
                <span
                  className={
                    zerada
                      ? 'font-medium text-[var(--text-muted)]'
                      : 'font-semibold text-[var(--accent)]'
                  }
                >
                  líquida {c.liquida}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
