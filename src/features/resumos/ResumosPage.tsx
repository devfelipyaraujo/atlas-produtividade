import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Eraser,
  Eye,
  EyeOff,
  NotebookText,
  Search,
  XCircle,
} from 'lucide-react';
import { Markdown } from '@/features/anpd/markdown';
import { ResumoAudio } from '@/components/ui/ResumoAudio';
import { EmptyState, PageLoader, toast } from '@/components/ui/Primitives';
import {
  contarConcluidos,
  ehErradaOuEmBranco,
  EM_BRANCO,
  loadResumosIndice,
  loadResumosMateria,
  mostrarGabarito,
  statsQuestoes,
  useResumosProgresso,
  type RespostaResumo,
  type Resumo,
  type ResumosIndice,
  type ResumosMateria,
} from './resumosData';

// ============================================================================
// Resumos — cadernos de estudo por matéria, transcritos da pasta RESUMOS.
// Cada resumo: texto completo, questões Certo/Errado do bloco (gabarito
// comentado só após responder; "Em branco" não revela) e revisão ativa.
// ============================================================================

type Aba = 'texto' | 'questoes' | 'revisao';

const norm = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function ResumosPage() {
  const [indice, setIndice] = useState<ResumosIndice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [materia, setMateria] = useState<ResumosMateria | null>(null);
  const [resumos, setResumos] = useState<Resumo[] | null>(null);
  const [carregandoMateria, setCarregandoMateria] = useState(false);
  const [aberto, setAberto] = useState<Resumo | null>(null);
  const [aba, setAba] = useState<Aba>('texto');
  const [soErradas, setSoErradas] = useState(false);
  const [revisaoVisivel, setRevisaoVisivel] = useState<Record<number, boolean>>({});
  const { progresso, responder, limparErradasEmBranco, alternarConcluido } =
    useResumosProgresso();

  useEffect(() => {
    let vivo = true;
    loadResumosIndice()
      .then((d) => vivo && setIndice(d))
      .catch((err) => vivo && setLoadError(err instanceof Error ? err.message : 'Erro'));
    return () => {
      vivo = false;
    };
  }, []);

  const abrirMateria = async (m: ResumosMateria) => {
    setCarregandoMateria(true);
    try {
      const dados = await loadResumosMateria(m.slug);
      setMateria(m);
      setResumos(dados.resumos);
      setAberto(null);
      setBusca('');
      window.scrollTo({ top: 0 });
    } catch (err) {
      toast('Não foi possível abrir a matéria', 'warning', err instanceof Error ? err.message : '');
    } finally {
      setCarregandoMateria(false);
    }
  };

  const abrirResumo = (r: Resumo) => {
    setAberto(r);
    setAba('texto');
    setSoErradas(false);
    setRevisaoVisivel({});
    window.scrollTo({ top: 0 });
  };

  const chave = materia && aberto ? `${materia.slug}/${aberto.id}` : '';
  const respostasAberto = chave ? progresso.respostas[chave] : undefined;

  const materiasFiltradas = useMemo(() => {
    if (!indice) return [];
    const q = norm(busca.trim());
    if (!q) return indice.materias;
    return indice.materias.filter(
      (m) =>
        norm(m.nome).includes(q) ||
        m.resumos.some((r) => norm(r.titulo).includes(q)),
    );
  }, [indice, busca]);

  const resumosFiltrados = useMemo(() => {
    if (!resumos) return [];
    const q = norm(busca.trim());
    if (!q) return resumos;
    return resumos.filter((r) => norm(r.titulo).includes(q));
  }, [resumos, busca]);

  if (loadError) {
    return (
      <EmptyState
        icon={<NotebookText className="h-6 w-6" />}
        title="Resumos indisponíveis"
        description={`${loadError} Verifique a conexão e recarregue a página.`}
      />
    );
  }
  if (!indice) return <PageLoader label="Carregando resumos..." />;

  const cabecalho = (
    <div className="mb-5">
      <h1 className="text-2xl font-extrabold text-[var(--text-primary)] flex items-center gap-2">
        <NotebookText className="h-6 w-6 text-[var(--accent)]" /> Resumos
      </h1>
      <p className="text-sm text-[var(--text-muted)] mt-1">
        {indice.totalResumos} cadernos de estudo em {indice.materias.length} matérias ·{' '}
        {indice.totalQuestoes} questões comentadas (Certo/Errado e múltipla escolha) · {indice.totalRevisao}{' '}
        perguntas de revisão ativa.
      </p>
    </div>
  );

  const campoBusca = (placeholder: string) => (
    <label className="flex items-center gap-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-3.5 py-2.5 mb-4">
      <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
      <input
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder={placeholder}
        className="bg-transparent outline-none text-sm w-full text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
      />
    </label>
  );

  const checkboxConcluido = (chaveResumo: string, titulo: string) => (
    <input
      type="checkbox"
      checked={Boolean(progresso.concluidos[chaveResumo])}
      onChange={() => alternarConcluido(chaveResumo)}
      onClick={(e) => e.stopPropagation()}
      aria-label={`Marcar "${titulo}" como concluído`}
      title="Marcar como concluído"
      className="h-5 w-5 shrink-0 cursor-pointer accent-emerald-500"
    />
  );

  // -------------------------------------------------------------------------
  // Resumo aberto
  // -------------------------------------------------------------------------
  if (materia && aberto) {
    const stats = statsQuestoes(aberto.questoes, respostasAberto);
    const questoesVisiveis = soErradas
      ? aberto.questoes.filter((q) => ehErradaOuEmBranco(q, respostasAberto?.[q.n]))
      : aberto.questoes;
    const temErradaOuBranco = aberto.questoes.some((q) =>
      ehErradaOuEmBranco(q, respostasAberto?.[q.n]),
    );

    const botaoResposta = (n: number, valor: RespostaResumo, rotulo: string, gabarito?: string) => {
      const ativa = respostasAberto?.[n] === valor;
      return (
        <button
          key={valor}
          type="button"
          onClick={() => responder(chave, n, valor, gabarito)}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
            ativa
              ? valor === 'B' || valor === EM_BRANCO
                ? 'bg-amber-500/15 border-amber-500/60 text-amber-400'
                : 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
              : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
          }`}
        >
          {rotulo}
        </button>
      );
    };

    return (
      <div className="max-w-4xl mx-auto px-4 py-6">
        <button
          type="button"
          className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 mb-4"
          onClick={() => setAberto(null)}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {materia.nome}
        </button>
        <h1 className="text-xl font-extrabold text-[var(--text-primary)]">{aberto.titulo}</h1>
        <p className="text-xs text-[var(--text-muted)] mt-1">{materia.nomePasta}</p>
        <label className="flex items-center gap-2 mt-3 text-sm font-bold text-[var(--text-secondary)] cursor-pointer w-fit">
          {checkboxConcluido(chave, aberto.titulo)}
          {progresso.concluidos[chave] ? (
            <span className="text-[var(--emerald)]">Concluído</span>
          ) : (
            'Marcar como concluído'
          )}
        </label>

        <div className="flex flex-wrap gap-2 mt-4 mb-5">
          {(
            [
              ['texto', 'Texto do resumo'],
              ['questoes', `Questões (${aberto.questoes.length})`],
              ['revisao', `Revisão ativa (${aberto.revisao.length})`],
            ] as [Aba, string][]
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              onClick={() => setAba(valor)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold border ${
                aba === valor
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                  : 'border-[var(--border)] text-[var(--text-secondary)]'
              }`}
            >
              {rotulo}
            </button>
          ))}
        </div>

        {aba === 'texto' ? (
          <div className="space-y-3">
            <ResumoAudio markdown={aberto.md} />
            <article className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-5 py-4">
              <Markdown source={aberto.md} />
            </article>
          </div>
        ) : null}

        {aba === 'questoes' ? (
          <div>
            {aberto.questoes.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                Este resumo não traz simulado de questões; use a revisão ativa.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3 mb-4 text-xs">
                  <span className="font-mono-num text-[var(--emerald)]">{stats.acertos} acertos</span>
                  <span className="font-mono-num text-[var(--rose)]">{stats.erros} erros</span>
                  <span className="font-mono-num text-amber-400">{stats.emBranco} em branco</span>
                  <span className="font-mono-num font-bold text-[var(--text-primary)]">
                    Líquida: {stats.liquida}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {stats.respondidas}/{aberto.questoes.length} respondidas
                  </span>
                  <button
                    type="button"
                    onClick={() => setSoErradas((v) => !v)}
                    className={`px-3 py-1.5 rounded-lg font-bold border ${
                      soErradas
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                        : 'border-[var(--border)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Só erradas/em branco
                  </button>
                  {temErradaOuBranco ? (
                    <button
                      type="button"
                      className="atlas-btn-secondary px-3 py-1.5 inline-flex items-center gap-1.5"
                      onClick={() => {
                        if (window.confirm('Limpar só as respostas erradas e em branco deste resumo, mantendo os acertos?')) {
                          limparErradasEmBranco(chave, aberto.questoes);
                        }
                      }}
                    >
                      <Eraser className="h-3.5 w-3.5" /> Limpar erradas/em branco
                    </button>
                  ) : null}
                </div>
                <div className="space-y-3">
                  {questoesVisiveis.map((q) => {
                    const r = respostasAberto?.[q.n];
                    const revelar = mostrarGabarito(r);
                    const acertou = revelar && r === q.gabarito;
                    return (
                      <div
                        key={q.n}
                        className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-4 py-3.5"
                      >
                        <div className="flex items-center gap-2 text-[11px] mb-1.5">
                          <span className="font-mono-num font-bold text-[var(--accent)]">
                            Item {q.n}
                          </span>
                          {r === 'B' || r === EM_BRANCO ? (
                            <span className="font-bold text-amber-400">Em branco</span>
                          ) : revelar ? (
                            acertou ? (
                              <span className="inline-flex items-center gap-1 font-bold text-[var(--emerald)]">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Acertou
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-bold text-[var(--rose)]">
                                <XCircle className="h-3.5 w-3.5" /> Errou
                              </span>
                            )
                          ) : null}
                        </div>
                        <p className="text-sm text-[var(--text-primary)] leading-relaxed">{q.texto}</p>
                        {q.tipo === 'ME' ? (
                          <div className="mt-3 space-y-2">
                            {q.alternativas.map((alt, idx) => {
                              const letra = 'ABCDE'[idx];
                              const ativa = r === letra;
                              return (
                                <button
                                  key={letra}
                                  type="button"
                                  onClick={() => responder(chave, q.n, letra, q.gabarito)}
                                  className={`w-full text-left px-3.5 py-2 rounded-lg text-sm border transition-colors ${
                                    ativa
                                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--text-primary)]'
                                      : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                                  }`}
                                >
                                  <span className="font-bold mr-2">{letra})</span>
                                  {alt}
                                </button>
                              );
                            })}
                            <div className="flex">{botaoResposta(q.n, EM_BRANCO, 'Em branco')}</div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2 mt-3">
                            {botaoResposta(q.n, 'C', 'CERTO', q.gabarito)}
                            {botaoResposta(q.n, 'E', 'ERRADO', q.gabarito)}
                            {botaoResposta(q.n, 'B', 'Em branco')}
                          </div>
                        )}
                        {revelar ? (
                          <div className="mt-3 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-sm">
                            <span className="font-bold text-[var(--text-primary)]">Gabarito: </span>
                            <span
                              className="font-bold text-[var(--emerald)]"
                            >
                              {q.tipo === 'ME'
                                ? `Letra ${q.gabarito}`
                                : q.gabarito === 'C'
                                  ? 'CERTO'
                                  : 'ERRADO'}
                            </span>
                            {q.comentario ? (
                              <p className="text-[var(--text-secondary)] mt-1 leading-relaxed">
                                {q.comentario}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {questoesVisiveis.length === 0 ? (
                    <p className="text-sm text-[var(--text-muted)]">
                      Nenhuma errada ou em branco por aqui.
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </div>
        ) : null}

        {aba === 'revisao' ? (
          <div className="space-y-3">
            {aberto.revisao.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                Este resumo não traz revisão ativa.
              </p>
            ) : (
              aberto.revisao.map((item) => (
                <div
                  key={item.n}
                  className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-4 py-3.5"
                >
                  <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                    <span className="font-mono-num font-bold text-[var(--accent)]">{item.n}. </span>
                    {item.texto}
                  </p>
                  {item.resposta ? (
                    revisaoVisivel[item.n] ? (
                      <>
                        <p className="text-sm text-[var(--text-secondary)] mt-2 leading-relaxed">
                          {item.resposta}
                        </p>
                        <button
                          type="button"
                          className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 mt-2"
                          onClick={() =>
                            setRevisaoVisivel((prev) => ({ ...prev, [item.n]: false }))
                          }
                        >
                          <EyeOff className="h-3.5 w-3.5" /> Ocultar resposta
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 mt-2"
                        onClick={() =>
                          setRevisaoVisivel((prev) => ({ ...prev, [item.n]: true }))
                        }
                      >
                        <Eye className="h-3.5 w-3.5" /> Ver resposta
                      </button>
                    )
                  ) : null}
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Matéria aberta: lista de resumos
  // -------------------------------------------------------------------------
  if (materia && resumos) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-6">
        <button
          type="button"
          className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 mb-4"
          onClick={() => {
            setMateria(null);
            setResumos(null);
            setBusca('');
          }}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Todas as matérias
        </button>
        <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">{materia.nome}</h1>
        <p className="text-xs text-[var(--text-muted)] mt-1 mb-4">
          {materia.nomePasta} · {materia.totalResumos} resumos · {materia.totalQuestoes}{' '}
          questões · {materia.totalRevisao} de revisão ativa ·{' '}
          <span className="font-bold text-[var(--emerald)]">
            {contarConcluidos(
              progresso.concluidos,
              materia.slug,
              resumos.map((r) => r.id),
            )}{' '}
            de {materia.totalResumos} concluídos
          </span>
        </p>
        {campoBusca('Buscar resumo nesta matéria...')}
        <div className="space-y-2">
          {resumosFiltrados.map((r) => {
            const chaveResumo = `${materia.slug}/${r.id}`;
            const concluido = Boolean(progresso.concluidos[chaveResumo]);
            const stats = statsQuestoes(r.questoes, progresso.respostas[chaveResumo]);
            return (
              <div
                key={r.id}
                className={`flex items-start gap-3 rounded-xl bg-[var(--bg-elevated)] border px-4 py-3 transition-colors ${
                  concluido
                    ? 'border-emerald-500/50'
                    : 'border-[var(--border)] hover:border-[var(--accent)]'
                }`}
              >
                <span className="pt-0.5">{checkboxConcluido(chaveResumo, r.titulo)}</span>
                <button
                  type="button"
                  onClick={() => abrirResumo(r)}
                  className="flex-1 min-w-0 text-left"
                >
                  <span
                    className={`font-bold text-sm flex items-center gap-2 ${
                      concluido
                        ? 'text-[var(--text-muted)] line-through decoration-emerald-500/60'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    <BookOpen
                      className={`h-4 w-4 shrink-0 ${
                        concluido ? 'text-[var(--emerald)]' : 'text-[var(--accent)]'
                      }`}
                    />{' '}
                    {r.titulo}
                    {concluido ? (
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--emerald)] no-underline">
                        Concluído
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-[11px] text-[var(--text-muted)] mt-1">
                    {r.questoes.length} questões · {r.revisao.length} revisão ativa
                    {stats.respondidas > 0
                      ? ` · ${stats.respondidas}/${r.questoes.length} respondidas, líquida ${stats.liquida}`
                      : ''}
                  </span>
                </button>
              </div>
            );
          })}
          {resumosFiltrados.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Nenhum resumo com esse termo.</p>
          ) : null}
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Lista de matérias
  // -------------------------------------------------------------------------
  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      {cabecalho}
      {campoBusca('Buscar matéria ou resumo...')}
      <div className="grid gap-3 sm:grid-cols-2">
        {materiasFiltradas.map((m) => (
          <button
            key={m.slug}
            type="button"
            disabled={carregandoMateria}
            onClick={() => abrirMateria(m)}
            className="text-left rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-4 py-3.5 hover:border-[var(--accent)] transition-colors disabled:opacity-50"
          >
            <span className="font-bold text-sm text-[var(--text-primary)]">{m.nome}</span>
            <span className="block text-[11px] text-[var(--text-muted)] mt-1">
              {m.totalResumos} resumos · {m.totalQuestoes} questões · {m.totalRevisao} revisão
              ativa ·{' '}
              <span className="font-bold text-[var(--emerald)]">
                {contarConcluidos(
                  progresso.concluidos,
                  m.slug,
                  m.resumos.map((r) => r.id),
                )}
                /{m.totalResumos} concluídos
              </span>
            </span>
          </button>
        ))}
      </div>
      {materiasFiltradas.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">Nenhuma matéria com esse termo.</p>
      ) : null}
    </div>
  );
}
