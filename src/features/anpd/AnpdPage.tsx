import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  GraduationCap,
  ListChecks,
  MinusCircle,
  RotateCcw,
  Target,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { formatDateBR, getTodayISO } from '@/lib/dates';
import { EmptyState, PageLoader, StatCard, toast } from '@/components/ui/Primitives';
import { Markdown } from './markdown';
import { ResumoAudio } from '@/components/ui/ResumoAudio';
import {
  anpdDisplayName,
  answerAnpdQuestion,
  clearAnpdProgress,
  clearAnpdWrongOrBlank,
  diaDoCronograma,
  faixaAposSessao,
  loadAnpdCronograma,
  loadAnpdIndice,
  loadAnpdMateria,
  proximaFaixaDaMateria,
  shouldShowAnswerKey,
  statsForAnswers,
  statsForRange,
  useAnpdProgress,
  type AnpdBloco,
  type AnpdChoice,
  type AnpdCronograma,
  type AnpdDia,
  type AnpdIndiceMateria,
  type AnpdMateria,
  type AnpdProgress,
  type AnpdQuestao,
} from './anpdData';

// ============================================================================
// Questões ANPD — resumos + prática certo/errado direcionada pelo conteúdo
// do dia (cronograma 29/12/2026–10/04/2027, prova 18/04/2027).
// ============================================================================

interface PracticeItem {
  slug: string;
  nomeAtlas: string;
  secao: string;
  questao: AnpdQuestao;
}

interface PracticeSet {
  titulo: string;
  subtitulo: string;
  items: PracticeItem[];
}

function itemsDaFaixa(materia: AnpdMateria, inicio: number, fim: number): PracticeItem[] {
  const items: PracticeItem[] = [];
  for (const secao of materia.secoes) {
    for (const questao of secao.questoes) {
      if (questao.n >= inicio && questao.n <= fim) {
        items.push({
          slug: materia.slug,
          nomeAtlas: anpdDisplayName(materia.slug, materia.nomeAtlas),
          secao: secao.titulo,
          questao,
        });
      }
    }
  }
  return items;
}

function itemsRevisao(materia: AnpdMateria, progress: AnpdProgress): PracticeItem[] {
  const answers = progress[materia.slug] ?? {};
  const todos = itemsDaFaixa(materia, 1, 100);
  const prioritarios = todos.filter((item) => {
    const a = answers[String(item.questao.n)];
    return !a || a.correct !== true; // não respondidas, erradas e em branco primeiro
  });
  return prioritarios.length > 0 ? prioritarios : todos;
}

/** Amostra determinística (mesma data → mesmo simulado). */
function simuladoMisto(materias: AnpdMateria[], seedText: string, quantidade = 40): PracticeItem[] {
  let seed = 0;
  for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pool = materias.flatMap((m) => itemsDaFaixa(m, 1, 100));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, quantidade);
}

// ---------------------------------------------------------------------------
// Cartão de questão (correção imediata + comentário do gabarito)
// ---------------------------------------------------------------------------

function QuestionCard({
  item,
  progress,
  showSubject,
}: {
  item: PracticeItem;
  progress: AnpdProgress;
  showSubject?: boolean;
}) {
  const [espelhoAberto, setEspelhoAberto] = useState(false);
  const answer = progress[item.slug]?.[String(item.questao.n)];
  const answered = Boolean(answer);
  const discursiva = item.questao.tipo === 'discursiva' || item.questao.resposta === null;
  const gabarito = item.questao.resposta === 'C' ? 'CERTO' : 'ERRADO';

  const btnCls = (choice: AnpdChoice) => {
    const base =
      'px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors disabled:opacity-60';
    if (!answered || answer?.choice !== choice) {
      return `${base} atlas-btn-secondary`;
    }
    if (choice === 'B') return `${base} bg-[var(--amber-soft)] border-[var(--amber)] text-[var(--amber)]`;
    return answer.correct
      ? `${base} bg-[var(--emerald-soft)] border-[var(--emerald)] text-[var(--emerald)]`
      : `${base} bg-[var(--rose-soft)] border-[var(--rose)] text-[var(--rose)]`;
  };

  return (
    <article className="atlas-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
          Item {item.questao.n}
        </span>
        <span className="text-[11px] text-[var(--text-muted)]">
          {showSubject ? `${item.nomeAtlas} • ` : ''}
          {item.secao}
        </span>
        {answered &&
          (answer?.correct === true ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--emerald)]">
              <CheckCircle2 className="h-3.5 w-3.5" /> Você acertou
            </span>
          ) : answer?.correct === false ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--rose)]">
              <XCircle className="h-3.5 w-3.5" /> Você errou
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--amber)]">
              <MinusCircle className="h-3.5 w-3.5" /> Em branco
            </span>
          ))}
      </div>

      {item.questao.pre && (
        <p className="text-[13px] italic text-[var(--text-secondary)] leading-relaxed mb-2 border-l-[3px] border-[var(--border-strong)] pl-3">
          {item.questao.pre}
        </p>
      )}
      <p className="text-sm leading-relaxed text-[var(--text-primary)]">{item.questao.texto}</p>

      {discursiva ? (
        <div className="flex flex-wrap gap-2 mt-3.5">
          <button
            type="button"
            className="atlas-btn-secondary px-3.5 py-2 text-xs"
            onClick={() => setEspelhoAberto((v) => !v)}
          >
            {espelhoAberto ? 'Ocultar espelho de correção' : 'Ver espelho de correção'}
          </button>
        </div>
      ) : (
      <div className="flex flex-wrap gap-2 mt-3.5">
        <button
          type="button"
          className={btnCls('C')}
          onClick={() => answerAnpdQuestion(item.slug, item.questao, 'C')}
        >
          CERTO
        </button>
        <button
          type="button"
          className={btnCls('E')}
          onClick={() => answerAnpdQuestion(item.slug, item.questao, 'E')}
        >
          ERRADO
        </button>
        <button
          type="button"
          className={btnCls('B')}
          onClick={() => answerAnpdQuestion(item.slug, item.questao, 'B')}
          title="Na Cebraspe, item em branco não pontua nem penaliza"
        >
          Em branco
        </button>
      </div>
      )}

      {discursiva && espelhoAberto && (
        <div className="mt-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-3.5 py-3">
          <p className="text-xs font-bold text-[var(--text-primary)]">Espelho de correção</p>
          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed mt-1 whitespace-pre-line">
            {item.questao.comentario}
          </p>
        </div>
      )}

      {/* Em branco não revela gabarito nem comentário (ele refaz depois);
          só mostra ao responder Certo/Errado. Vale p/ principais e banco. */}
      {!discursiva && shouldShowAnswerKey(answer) && (
        <div className="mt-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-3.5 py-3">
          <p className="text-xs font-bold text-[var(--text-primary)]">
            Gabarito: <span className={gabarito === 'CERTO' ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'}>{gabarito}</span>
          </p>
          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed mt-1">
            {item.questao.comentario}
          </p>
        </div>
      )}
    </article>
  );
}

function PracticeList({
  set,
  progress,
  showSubject,
}: {
  set: PracticeSet;
  progress: AnpdProgress;
  showSubject?: boolean;
}) {
  const stats = useMemo(() => {
    let acertos = 0;
    let erros = 0;
    let emBranco = 0;
    for (const item of set.items) {
      const a = progress[item.slug]?.[String(item.questao.n)];
      if (!a) continue;
      if (a.correct === true) acertos += 1;
      else if (a.correct === false) erros += 1;
      else emBranco += 1;
    }
    return { acertos, erros, emBranco, respondidas: acertos + erros + emBranco };
  }, [set, progress]);

  if (set.items.length === 0) {
    return (
      <EmptyState
        icon={<ListChecks className="h-6 w-6" />}
        title="Nenhuma questão neste filtro"
        description="Quando você responder questões desta matéria, as erradas aparecem aqui para refazer."
      />
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="atlas-card px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
        <span className="font-bold text-[var(--text-primary)]">{set.titulo}</span>
        <span className="text-[var(--text-muted)]">{set.subtitulo}</span>
        <span className="font-mono-num text-[var(--text-secondary)]">
          {stats.respondidas}/{set.items.length} respondidas
        </span>
        <span className="font-mono-num text-[var(--emerald)]">{stats.acertos} acertos</span>
        <span className="font-mono-num text-[var(--rose)]">{stats.erros} erros</span>
        <span className="font-mono-num text-[var(--amber)]">{stats.emBranco} em branco</span>
        <span className="font-mono-num font-bold text-[var(--text-primary)]">
          Líquida Cebraspe: {stats.acertos - stats.erros}
        </span>
      </div>
      {set.items.map((item) => (
        <QuestionCard
          key={`${item.slug}-${item.questao.n}`}
          item={item}
          progress={progress}
          showSubject={showSubject}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

type MainTab = 'hoje' | 'materias';
type SubjectTab = 'resumo' | 'questoes';
type PracticeMode = 'faixa' | 'todas' | 'erradas' | 'banco' | 'banco-erradas';

export function AnpdPage() {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const progress = useAnpdProgress();
  const hojeISO = getTodayISO(profile?.timezone);

  const [indice, setIndice] = useState<AnpdIndiceMateria[] | null>(null);
  const [cronograma, setCronograma] = useState<AnpdCronograma | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<MainTab>('hoje');
  const [dataSel, setDataSel] = useState(searchParams.get('data') ?? hojeISO);
  const [slugSel, setSlugSel] = useState<string | null>(searchParams.get('materia'));
  const [subjectTab, setSubjectTab] = useState<SubjectTab>(
    searchParams.get('aba') === 'resumo' ? 'resumo' : 'questoes',
  );
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('faixa');
  const [materia, setMateria] = useState<AnpdMateria | null>(null);
  const [materiaLoading, setMateriaLoading] = useState(false);
  const [simulado, setSimulado] = useState<PracticeSet | null>(null);
  const [simuladoLoading, setSimuladoLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([loadAnpdIndice(), loadAnpdCronograma()])
      .then(([idx, cron]) => {
        if (!alive) return;
        setIndice(idx);
        setCronograma(cron);
      })
      .catch((err: unknown) => {
        if (alive) {
          setLoadError(err instanceof Error ? err.message : 'Falha ao carregar o material ANPD.');
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!slugSel) {
      setMateria(null);
      return;
    }
    let alive = true;
    setMateriaLoading(true);
    loadAnpdMateria(slugSel)
      .then((m) => {
        if (alive) setMateria(m);
      })
      .catch((err: unknown) => {
        if (alive) {
          toast('Material não carregou', 'error', err instanceof Error ? err.message : undefined);
          setSlugSel(null);
        }
      })
      .finally(() => {
        if (alive) setMateriaLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slugSel]);

  const diaSel: AnpdDia | null = useMemo(
    () => (cronograma ? diaDoCronograma(cronograma, dataSel) : null),
    [cronograma, dataSel],
  );

  const proximoDia = useMemo(() => {
    if (!cronograma || diaSel) return null;
    return (
      cronograma.dias.find((d) => d.data > dataSel) ??
      cronograma.dias[cronograma.dias.length - 1] ??
      null
    );
  }, [cronograma, diaSel, dataSel]);

  const totais = useMemo(() => {
    let respondidas = 0;
    let acertos = 0;
    let erros = 0;
    for (const [slugKey, answers] of Object.entries(progress)) {
      if (slugKey.endsWith('-banco')) continue;
      const s = statsForAnswers(answers);
      respondidas += s.respondidas;
      acertos += s.acertos;
      erros += s.erros;
    }
    return { respondidas, acertos, erros, liquida: acertos - erros };
  }, [progress]);

  function abrirMateria(slug: string, aba: SubjectTab, mode: PracticeMode = 'faixa') {
    setSimulado(null);
    setSlugSel(slug);
    setSubjectTab(aba);
    setPracticeMode(mode);
    setSearchParams({ materia: slug, aba });
  }

  function voltar() {
    setSlugSel(null);
    setSimulado(null);
    setSearchParams({});
  }

  async function abrirSimuladoMisto(dataISO: string) {
    if (!indice) return;
    setSimuladoLoading(true);
    try {
      const materias = await Promise.all(indice.map((m) => loadAnpdMateria(m.slug)));
      setSlugSel(null);
      setSimulado({
        titulo: `Simulado misto — ${formatDateBR(dataISO)}`,
        subtitulo: '40 itens sorteados das 18 matérias (Passo Estratégico de TI)',
        items: simuladoMisto(materias, dataISO),
      });
      setSearchParams({});
    } catch (err) {
      toast('Simulado não carregou', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSimuladoLoading(false);
    }
  }

  if (loadError) {
    return (
      <EmptyState
        icon={<GraduationCap className="h-6 w-6" />}
        title="Material ANPD indisponível"
        description={`${loadError} Verifique a conexão e recarregue a página — suas sessões e ciclos não são afetados.`}
      />
    );
  }
  if (!indice || !cronograma) return <PageLoader label="Carregando material ANPD..." />;

  // --- Visão de uma matéria -------------------------------------------------
  if (slugSel) {
    if (materiaLoading || !materia) return <PageLoader label="Carregando matéria..." />;
    const stats = statsForAnswers(progress[materia.slug]);
    const nomeMateria = anpdDisplayName(materia.slug, materia.nomeAtlas);
    const faixa = faixaAposSessao(cronograma, materia.slug, progress, dataSel);
    const bancoItems: PracticeItem[] = (materia.banco ?? []).map((questao) => ({
      slug: `${materia.slug}-banco`,
      nomeAtlas: nomeMateria,
      secao: questao.assunto ?? 'Banco comentado',
      questao,
    }));
    const bancoStats = statsForAnswers(progress[`${materia.slug}-banco`]);
    const practiceSet: PracticeSet =
      practiceMode === 'banco-erradas'
        ? {
            titulo: `${nomeMateria} — banco comentado, só as erradas`,
            subtitulo: 'Refaça os itens do banco que você errou ou deixou em branco',
            // Mesma semântica das principais: respondidos com erro ou em
            // branco. Discursivas (sem certo/errado) ficam fora deste filtro.
            items: bancoItems.filter((item) => {
              const a = progress[item.slug]?.[String(item.questao.n)];
              return a && a.correct !== true;
            }),
          }
        : practiceMode === 'banco'
        ? {
            titulo: `${nomeMateria} — banco comentado`,
            subtitulo:
              'Questões extras padrão Cebraspe com explicação da resposta, para fazer após o estudo (fora das faixas do cronograma)',
            items: bancoItems,
          }
        : practiceMode === 'todas'
        ? {
            titulo: `${nomeMateria} — todas as questões`,
            subtitulo: '100 itens certo/errado, na ordem das seções',
            items: itemsDaFaixa(materia, 1, 100),
          }
        : practiceMode === 'erradas'
          ? {
              titulo: `${nomeMateria} — só as erradas`,
              subtitulo: 'Refaça os itens que você errou ou deixou em branco',
              items: itemsDaFaixa(materia, 1, 100).filter((item) => {
                const a = progress[materia.slug]?.[String(item.questao.n)];
                return a && a.correct !== true;
              }),
            }
          : faixa
            ? {
                titulo: faixa.bloco.tipo === 'revisao'
                  ? `${nomeMateria} — revisão (Fase 3)`
                  : `${nomeMateria} — conteúdo do dia`,
                subtitulo: faixa.doDia
                  ? `${formatDateBR(faixa.dia.data)} • ${faixa.bloco.secoes.join(' + ')} • itens ${faixa.bloco.questoes.inicio}–${faixa.bloco.questoes.fim}`
                  : `Próxima faixa do cronograma: ${formatDateBR(faixa.dia.data)} • ${faixa.bloco.secoes.join(' + ')} • itens ${faixa.bloco.questoes.inicio}–${faixa.bloco.questoes.fim}`,
                items:
                  faixa.bloco.tipo === 'revisao'
                    ? itemsRevisao(materia, progress)
                    : itemsDaFaixa(materia, faixa.bloco.questoes.inicio, faixa.bloco.questoes.fim),
              }
            : {
                titulo: `${nomeMateria} — questões`,
                subtitulo: '100 itens certo/errado',
                items: itemsDaFaixa(materia, 1, 100),
              };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={voltar}
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar
          </button>
          <div className="inline-flex p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border)]">
            {(
              [
                { id: 'resumo', label: 'Resumo' },
                { id: 'questoes', label: 'Questões' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubjectTab(t.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  subjectTab === t.id
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <h2 className="font-display text-xl font-extrabold text-[var(--text-primary)]">
            {nomeMateria}
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {materia.nomeMaterial} • {stats.respondidas}/100 respondidas • {stats.acertos} acertos •{' '}
            {stats.erros} erros • líquida {stats.liquida}
            {stats.aproveitamento !== null ? ` • ${stats.aproveitamento}% nos julgados` : ''}
          </p>
        </div>

        {subjectTab === 'resumo' ? (
          <div className="space-y-3">
            <ResumoAudio markdown={materia.resumoMd} />
            <div className="atlas-card p-5 sm:p-7">
              <Markdown source={materia.resumoMd} />
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'faixa', label: faixa?.bloco.tipo === 'revisao' ? 'Revisão do cronograma' : 'Conteúdo do dia' },
                  { id: 'todas', label: 'Todas (100)' },
                  { id: 'erradas', label: 'Só erradas/em branco' },
                  ...((materia.banco?.length ?? 0) > 0
                    ? [
                        { id: 'banco' as const, label: `Banco comentado (${materia.banco?.length})` },
                        { id: 'banco-erradas' as const, label: 'Banco: só erradas/em branco' },
                      ]
                    : []),
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setPracticeMode(f.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    practiceMode === f.id
                      ? 'bg-[var(--accent)] text-[var(--on-accent)] border-transparent'
                      : 'atlas-btn-secondary'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              {practiceMode === 'banco' || practiceMode === 'banco-erradas' ? (
                bancoStats.erros + bancoStats.emBranco > 0 && (
                  <button
                    type="button"
                    className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 text-[var(--rose)]"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Limpar só as erradas e em branco do banco comentado de ${nomeMateria}? Os acertos ficam.`,
                        )
                      ) {
                        clearAnpdWrongOrBlank(`${materia.slug}-banco`);
                        toast('Erradas/em branco do banco limpas', 'info', nomeMateria);
                      }
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Limpar erradas/em branco do banco
                  </button>
                )
              ) : (
                stats.respondidas > 0 && (
                  <button
                    type="button"
                    className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 text-[var(--rose)]"
                    onClick={() => {
                      if (window.confirm(`Limpar suas respostas de ${nomeMateria}?`)) {
                        clearAnpdProgress(materia.slug);
                        toast('Respostas limpas', 'info', nomeMateria);
                      }
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Limpar respostas
                  </button>
                )
              )}
            </div>
            <PracticeList set={practiceSet} progress={progress} />
          </>
        )}
      </div>
    );
  }

  // --- Simulado misto -------------------------------------------------------
  if (simulado) {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={voltar}
          className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar
        </button>
        <PracticeList set={simulado} progress={progress} showSubject />
      </div>
    );
  }

  // --- Visão principal: Hoje / Matérias ------------------------------------
  const renderBloco = (dia: AnpdDia, bloco: AnpdBloco) => {
    const faixaStats =
      bloco.tipo === 'revisao'
        ? statsForAnswers(progress[bloco.slug])
        : statsForRange(progress, bloco.slug, bloco.questoes.inicio, bloco.questoes.fim);
    const totalFaixa = bloco.tipo === 'revisao' ? 100 : bloco.questoes.quantidade;
    const pct = Math.min(100, Math.round((faixaStats.respondidas / totalFaixa) * 100));
    const ehPassoRevisao = bloco.slug === '18-passo-estrategico-ti' && bloco.tipo === 'revisao';
    return (
      <div key={bloco.periodo} className="atlas-card p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            {bloco.periodo}º período • 2h
          </span>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
              bloco.tipo === 'revisao'
                ? 'bg-[var(--violet-soft)] text-[var(--violet)]'
                : 'bg-[var(--accent-soft)] text-[var(--accent)]'
            }`}
          >
            {bloco.tipo === 'revisao' ? 'Revisão' : 'Conteúdo novo'}
          </span>
        </div>
        <h3 className="font-display text-lg font-bold text-[var(--text-primary)] leading-snug">
          {anpdDisplayName(bloco.slug, bloco.nomeAtlas)}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {bloco.secoes.map((secao) => (
            <span
              key={secao}
              className="text-[11px] px-2 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-secondary)]"
            >
              {secao}
            </span>
          ))}
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {bloco.tipo === 'revisao'
            ? 'Revisão do já visto — priorize as erradas e o simulado; sem conteúdo novo.'
            : `Questões do conteúdo de hoje: itens ${bloco.questoes.inicio}–${bloco.questoes.fim} (${bloco.questoes.quantidade} itens certo/errado).`}
          {bloco.observacao ? ` ${bloco.observacao}` : ''}
        </p>
        <div>
          <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
            <span>
              {faixaStats.respondidas}/{totalFaixa} respondidas
            </span>
            <span className="font-mono-num">
              {faixaStats.acertos}✓ • {faixaStats.erros}✗ • líquida {faixaStats.liquida}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="atlas-btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-1.5"
            onClick={() => abrirMateria(bloco.slug, 'questoes', 'faixa')}
          >
            <ListChecks className="h-4 w-4" />
            {bloco.tipo === 'revisao' ? 'Questões de revisão' : 'Questões do conteúdo de hoje'}
          </button>
          <button
            type="button"
            className="atlas-btn-secondary px-4 py-2.5 text-xs inline-flex items-center gap-1.5"
            onClick={() => abrirMateria(bloco.slug, 'resumo')}
          >
            <BookOpen className="h-4 w-4" /> Resumo
          </button>
          {ehPassoRevisao && (
            <button
              type="button"
              disabled={simuladoLoading}
              className="atlas-btn-secondary px-4 py-2.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-60"
              onClick={() => void abrirSimuladoMisto(dia.data)}
            >
              <Target className="h-4 w-4" />
              {simuladoLoading ? 'Montando simulado...' : 'Simulado misto (40 itens)'}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border)]">
          {(
            [
              { id: 'hoje', label: 'Questões de hoje' },
              { id: 'materias', label: `Matérias (${indice.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === t.id
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          Prova em {formatDateBR(cronograma.prova)} • plano até {formatDateBR(cronograma.fim)}
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Questões respondidas"
          value={`${totais.respondidas}/1800`}
          sublabel="18 matérias × 100 itens"
          icon={<ListChecks className="h-5 w-5" />}
        />
        <StatCard
          label="Acertos"
          value={totais.acertos}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accentColor="var(--emerald)"
        />
        <StatCard
          label="Erros"
          value={totais.erros}
          icon={<XCircle className="h-5 w-5" />}
          accentColor="var(--rose)"
        />
        <StatCard
          label="Pontuação líquida"
          value={totais.liquida}
          sublabel="Cebraspe: acertos − erros"
          icon={<Target className="h-5 w-5" />}
          accentColor="var(--violet)"
        />
      </div>

      {tab === 'hoje' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
              <CalendarDays className="h-4 w-4 text-[var(--accent)]" />
              Dia do cronograma
              <input
                type="date"
                value={dataSel}
                min={cronograma.inicio}
                max={cronograma.fim}
                onChange={(e) => setDataSel(e.target.value || hojeISO)}
                className="atlas-input px-3 py-2 text-xs"
              />
            </label>
            {dataSel !== hojeISO && (
              <button
                type="button"
                className="atlas-btn-secondary px-3 py-2 text-xs"
                onClick={() => setDataSel(hojeISO)}
              >
                Voltar para hoje
              </button>
            )}
            {diaSel && (
              <span className="text-xs text-[var(--text-muted)]">
                {diaSel.diaSemana}, {formatDateBR(diaSel.data)} • Semana {diaSel.semana} • Fase{' '}
                {diaSel.fase}
                {diaSel.observacao ? ` • ${diaSel.observacao}` : ''}
              </span>
            )}
          </div>

          {diaSel ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {diaSel.blocos.map((bloco) => renderBloco(diaSel, bloco))}
            </div>
          ) : (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" />}
              title="Sem blocos neste dia"
              description={
                dataSel < cronograma.inicio
                  ? `O plano começa em ${formatDateBR(cronograma.inicio)}.`
                  : dataSel > cronograma.fim
                    ? `O estudo estruturado termina em ${formatDateBR(cronograma.fim)}; na semana final, releia os resumos e faça simulados.`
                    : 'Fim de semana: o cronograma é de segunda a sexta. Descanse ou reponha um bloco atrasado pela aba Matérias.'
              }
              action={
                proximoDia ? (
                  <button
                    type="button"
                    className="atlas-btn-primary px-4 py-2.5 text-xs"
                    onClick={() => setDataSel(proximoDia.data)}
                  >
                    Ir para {proximoDia.diaSemana}, {formatDateBR(proximoDia.data)}
                  </button>
                ) : undefined
              }
            />
          )}

          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            Ao finalizar uma sessão no Cronômetro (ou registrar uma sessão manual em Estudos), o
            Atlas oferece as questões do conteúdo daquele dia na matéria estudada. Se a matéria
            não cair no dia, abre a próxima faixa ainda não feita dela.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {indice.map((m) => {
            const stats = statsForAnswers(progress[m.slug]);
            const pct = Math.round((stats.respondidas / m.totalQuestoes) * 100);
            const proxima = proximaFaixaDaMateria(cronograma, m.slug, progress, hojeISO);
            return (
              <div key={m.slug} className="atlas-card p-5 space-y-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Matéria {String(m.numero).padStart(2, '0')} • {m.secoes.length} seções
                  </p>
                  <h3 className="font-display text-base font-bold text-[var(--text-primary)] leading-snug mt-0.5">
                    {anpdDisplayName(m.slug, m.nomeAtlas)}
                  </h3>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>
                      {stats.respondidas}/{m.totalQuestoes} respondidas
                    </span>
                    <span className="font-mono-num">
                      {stats.acertos}✓ • {stats.erros}✗ • líquida {stats.liquida}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                {proxima && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {proxima.bloco.tipo === 'revisao'
                      ? `Revisão a partir de ${formatDateBR(proxima.dia.data)}`
                      : `Próxima faixa: itens ${proxima.bloco.questoes.inicio}–${proxima.bloco.questoes.fim} (${formatDateBR(proxima.dia.data)})`}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                    onClick={() => abrirMateria(m.slug, 'questoes', 'faixa')}
                  >
                    <ListChecks className="h-3.5 w-3.5" /> Questões do dia
                  </button>
                  <button
                    type="button"
                    className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                    onClick={() => abrirMateria(m.slug, 'resumo')}
                  >
                    <BookOpen className="h-3.5 w-3.5" /> Resumo
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
