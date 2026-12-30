import React from 'react';
import { ListChecks } from 'lucide-react';
import type { ContagemQuestoes, QuestoesPeriodo } from '@/lib/questoesPeriodo';

const AREAS: Array<{ chave: keyof QuestoesPeriodo['porArea']; rotulo: string }> = [
  { chave: 'anpd', rotulo: 'Questões ANPD' },
  { chave: 'banco', rotulo: 'Banco comentado' },
  { chave: 'resumos', rotulo: 'Resumos' },
  { chave: 'simulados', rotulo: 'Simulados finalizados' },
];

function linha(c: ContagemQuestoes): string {
  return `${c.total} questões • ${c.certas} certas • ${c.erradas} erradas • ${c.emBranco} em branco • líquida ${c.liquida}`;
}

/** Bloco de questões do período, reusado no Resumo da Semana e nos Relatórios. */
export function QuestoesPeriodoCard({
  titulo,
  questoes,
}: {
  titulo: string;
  questoes: QuestoesPeriodo;
}) {
  return (
    <section className="atlas-card p-5 space-y-3">
      <div className="flex items-center gap-2">
        <ListChecks className="h-4 w-4 text-[var(--accent)]" />
        <h3 className="font-display text-sm font-bold">{titulo}</h3>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
        {[
          { rotulo: 'Questões', valor: questoes.total, cor: 'var(--text-primary)' },
          { rotulo: 'Certas', valor: questoes.certas, cor: 'var(--emerald)' },
          { rotulo: 'Erradas', valor: questoes.erradas, cor: 'var(--rose)' },
          { rotulo: 'Em branco', valor: questoes.emBranco, cor: 'var(--amber)' },
          { rotulo: 'Líquida', valor: questoes.liquida, cor: 'var(--accent)' },
        ].map((item) => (
          <div
            key={item.rotulo}
            className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)]"
          >
            <p className="font-mono-num text-xl font-bold" style={{ color: item.cor }}>
              {item.valor}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">{item.rotulo}</p>
          </div>
        ))}
      </div>

      <div className="space-y-1.5 text-xs">
        {AREAS.map(({ chave, rotulo }) => (
          <div key={chave} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--text-secondary)]">{rotulo}</span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {linha(questoes.porArea[chave])}
            </span>
          </div>
        ))}
      </div>

      <p className="text-[11px] text-[var(--text-muted)]">
        Conta o estado atual das respostas datadas no período (trocar ou limpar não conta em
        dobro). Questões dos Resumos entram a partir do registro de data ativado em 30/12/2026;
        respostas anteriores a isso não têm data e ficam fora desta contagem.
      </p>
    </section>
  );
}
