import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Trophy,
  XCircle,
} from 'lucide-react';
import { Markdown } from '@/features/anpd/markdown';
import { formatDateBR, getTodayISO } from '@/lib/dates';
import { EmptyState, PageLoader, toast } from '@/components/ui/Primitives';
import {
  aproveitamentoLiquido,
  corrigirSimulado,
  liquidaCebraspe,
  loadSimuladoDados,
  loadSimuladosCatalogo,
  melhorTentativa,
  totalItens,
  useSimuladosState,
  type RespostaSimulado,
  type SimuladoCaderno,
  type SimuladoCadernoDados,
  type SimuladoProva,
  type SimuladoTentativa,
  type SimuladosCatalogo,
} from './simuladosData';

// ============================================================================
// Simulados — provas Cebraspe equivalentes (ANPD TI).
// O catálogo traz identificação completa e links oficiais de prova/gabarito;
// as questões ficam no PDF oficial. Aqui ele cronometra, faz a prova sem
// consultar, corrige pelo gabarito e registra o resultado no padrão Cebraspe
// (líquida = acertos − erros; em branco não pontua nem penaliza).
// ============================================================================

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function pct(v: number | null): string {
  if (v === null) return '—';
  return `${(v * 100).toFixed(1).replace('.', ',')}%`;
}

interface RegistroForm {
  acertos: string;
  erros: string;
  emBranco: string;
  minutos: string;
  assuntosErros: string;
}

const FORM_VAZIO: RegistroForm = {
  acertos: '',
  erros: '',
  emBranco: '',
  minutos: '',
  assuntosErros: '',
};

export function SimuladosPage() {
  const [catalogo, setCatalogo] = useState<SimuladosCatalogo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gabaritoVisivel, setGabaritoVisivel] = useState<Record<string, boolean>>({});
  const [registrandoId, setRegistrandoId] = useState<string | null>(null);
  const [form, setForm] = useState<RegistroForm>(FORM_VAZIO);
  const [agora, setAgora] = useState(() => Date.now());
  const {
    state,
    iniciar,
    cancelarEmAndamento,
    registrar,
    excluirTentativa,
    salvarSessao,
    limparSessao,
  } = useSimuladosState();
  const [aberta, setAberta] = useState<{
    prova: SimuladoProva;
    caderno: SimuladoCaderno;
    dados: SimuladoCadernoDados;
  } | null>(null);
  const [modo, setModo] = useState<'prova' | 'correcao'>('prova');
  const [filtroCorrecao, setFiltroCorrecao] = useState<'todas' | 'erradas'>('todas');
  const [espelhoVisivel, setEspelhoVisivel] = useState(false);
  const [carregandoProva, setCarregandoProva] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    loadSimuladosCatalogo()
      .then((c) => {
        if (vivo) setCatalogo(c);
      })
      .catch((err) => {
        if (vivo) setLoadError(err instanceof Error ? err.message : 'Erro ao carregar');
      });
    return () => {
      vivo = false;
    };
  }, []);

  const sessaoAberta = aberta ? state.sessoes[aberta.caderno.id] : undefined;
  const provaRolando = !!aberta && !!sessaoAberta && !sessaoAberta.finalizadaEm;

  useEffect(() => {
    if (!state.emAndamento && !provaRolando) return;
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [state.emAndamento, provaRolando]);

  const resumo = useMemo(() => {
    const cadernos = catalogo?.provas.flatMap((p) => p.cadernos) ?? [];
    const feitos = cadernos.filter((c) =>
      state.tentativas.some((t) => t.cadernoId === c.id),
    ).length;
    return { totalCadernos: cadernos.length, feitos, tentativas: state.tentativas.length };
  }, [catalogo, state.tentativas]);

  if (loadError) {
    return (
      <EmptyState
        icon={<ClipboardList className="h-6 w-6" />}
        title="Simulados indisponíveis"
        description={`${loadError} Verifique a conexão e recarregue a página — suas sessões e ciclos não são afetados.`}
      />
    );
  }
  if (!catalogo) return <PageLoader label="Carregando simulados..." />;

  const abrirRegistro = (caderno: SimuladoCaderno) => {
    const minutos =
      state.emAndamento?.cadernoId === caderno.id
        ? String(Math.max(1, Math.round((Date.now() - state.emAndamento.inicioEm) / 60000)))
        : '';
    setForm({ ...FORM_VAZIO, minutos });
    setRegistrandoId(caderno.id);
  };

  const salvarRegistro = (caderno: SimuladoCaderno) => {
    const acertos = Number(form.acertos);
    const erros = Number(form.erros);
    const emBranco = form.emBranco === '' ? 0 : Number(form.emBranco);
    const minutos = form.minutos === '' ? undefined : Number(form.minutos);
    if (
      ![acertos, erros, emBranco].every((n) => Number.isInteger(n) && n >= 0) ||
      acertos + erros + emBranco === 0
    ) {
      toast('Confira os números', 'warning', 'Informe acertos, erros e em branco (inteiros ≥ 0).');
      return;
    }
    registrar({
      cadernoId: caderno.id,
      dataISO: getTodayISO(),
      acertos,
      erros,
      emBranco,
      minutos: minutos && minutos > 0 ? minutos : undefined,
      assuntosErros: form.assuntosErros.trim() || undefined,
    });
    setRegistrandoId(null);
    setForm(FORM_VAZIO);
    toast(
      'Simulado registrado',
      'success',
      `Líquida Cebraspe: ${acertos - erros} (${acertos} acertos − ${erros} erros).`,
    );
  };

  const abrirProva = async (prova: SimuladoProva, caderno: SimuladoCaderno) => {
    setCarregandoProva(caderno.id);
    try {
      const dados = await loadSimuladoDados(prova.id);
      const dadosCaderno = dados.cadernos.find((c) => c.id === caderno.id);
      if (!dadosCaderno) throw new Error('Caderno não encontrado nos dados da prova');
      const sessao = state.sessoes[caderno.id];
      if (caderno.tipo !== 'discursiva' && !sessao) {
        salvarSessao({ cadernoId: caderno.id, respostas: {}, inicioEm: Date.now() });
      }
      setModo(sessao?.finalizadaEm ? 'correcao' : 'prova');
      setFiltroCorrecao('todas');
      setEspelhoVisivel(false);
      setAberta({ prova, caderno, dados: dadosCaderno });
      window.scrollTo({ top: 0 });
    } catch (err) {
      toast('Não foi possível abrir a prova', 'warning', err instanceof Error ? err.message : '');
    } finally {
      setCarregandoProva(null);
    }
  };

  const responder = (n: number, resposta: RespostaSimulado) => {
    if (!aberta || !sessaoAberta || sessaoAberta.finalizadaEm) return;
    salvarSessao({
      ...sessaoAberta,
      respostas: { ...sessaoAberta.respostas, [n]: resposta },
    });
  };

  const finalizarProva = () => {
    if (!aberta || !sessaoAberta) return;
    const itens = aberta.dados.itens;
    const semResposta = itens.filter((i) => !sessaoAberta.respostas[i.n]).length;
    const emBranco = itens.filter((i) => sessaoAberta.respostas[i.n] === 'B').length;
    const ok = window.confirm(
      `Finalizar a prova? ${semResposta} item(ns) sem resposta e ${emBranco} em branco contam zero. Depois de finalizar, a correção item a item é liberada.`,
    );
    if (!ok) return;
    const resultado = corrigirSimulado(aberta.caderno, itens, sessaoAberta.respostas);
    const minutos = Math.max(1, Math.round((Date.now() - sessaoAberta.inicioEm) / 60000));
    salvarSessao({ ...sessaoAberta, finalizadaEm: Date.now() });
    registrar({
      cadernoId: aberta.caderno.id,
      dataISO: getTodayISO(),
      acertos: resultado.acertos,
      erros: resultado.erros,
      emBranco: resultado.emBranco,
      minutos,
      nota: resultado.nota,
      notaMaxima: resultado.notaMaxima,
      aprovado: resultado.aprovado,
      anulados: resultado.anulados,
    });
    setModo('correcao');
    window.scrollTo({ top: 0 });
    toast(
      resultado.aprovado ? 'Aprovado no critério do edital' : 'Abaixo do mínimo do edital',
      resultado.aprovado ? 'success' : 'warning',
      `Nota ${resultado.nota} de ${resultado.notaMaxima}.`,
    );
  };

  const refazerErradas = () => {
    if (!aberta || !sessaoAberta) return;
    const respostas: Record<number, RespostaSimulado> = {};
    for (const item of aberta.dados.itens) {
      const r = sessaoAberta.respostas[item.n];
      if (r && r !== 'B' && (item.gabarito === 'X' || r === item.gabarito)) {
        respostas[item.n] = r;
      }
    }
    salvarSessao({ cadernoId: aberta.caderno.id, respostas, inicioEm: Date.now() });
    setModo('prova');
    window.scrollTo({ top: 0 });
  };

  const novaTentativa = () => {
    if (!aberta) return;
    if (!window.confirm('Começar uma nova tentativa do zero? A correção atual sai da tela (o histórico fica).')) return;
    limparSessao(aberta.caderno.id);
    salvarSessao({ cadernoId: aberta.caderno.id, respostas: {}, inicioEm: Date.now() });
    setModo('prova');
    window.scrollTo({ top: 0 });
  };

  const renderTentativa = (t: SimuladoTentativa) => (
    <li
      key={t.id}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs py-1.5 border-t border-[var(--border)] first:border-t-0"
    >
      <span className="font-mono-num text-[var(--text-muted)]">{formatDateBR(t.dataISO)}</span>
      <span className="font-mono-num text-[var(--emerald)]">{t.acertos} acertos</span>
      <span className="font-mono-num text-[var(--rose)]">{t.erros} erros</span>
      <span className="font-mono-num text-[var(--amber)]">{t.emBranco} em branco</span>
      <span className="font-mono-num font-bold text-[var(--text-primary)]">
        {t.nota !== undefined
          ? `Nota: ${t.nota}/${t.notaMaxima ?? totalItens(t)}`
          : `Líquida: ${liquidaCebraspe(t)}/${totalItens(t)} (${pct(aproveitamentoLiquido(t))})`}
      </span>
      {t.aprovado !== undefined ? (
        <span className={`font-bold ${t.aprovado ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'}`}>
          {t.aprovado ? 'Aprovado' : 'Não aprovado'}
        </span>
      ) : null}
      {t.anulados ? (
        <span className="font-mono-num text-[var(--text-muted)]">{t.anulados} anulado(s)</span>
      ) : null}
      {t.minutos ? (
        <span className="font-mono-num text-[var(--text-muted)]">{t.minutos} min</span>
      ) : null}
      <button
        type="button"
        aria-label="Excluir esta tentativa"
        className="ml-auto text-[var(--text-muted)] hover:text-[var(--rose)]"
        onClick={() => {
          if (window.confirm('Excluir esta tentativa registrada?')) excluirTentativa(t.id);
        }}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
      {t.assuntosErros ? (
        <span className="w-full text-[var(--text-secondary)]">
          Assuntos dos erros: {t.assuntosErros}
        </span>
      ) : null}
    </li>
  );

  const renderCaderno = (prova: SimuladoProva, caderno: SimuladoCaderno) => {
    const tentativas = state.tentativas.filter((t) => t.cadernoId === caderno.id);
    const melhor = melhorTentativa(state.tentativas, caderno.id);
    const emAndamento = state.emAndamento?.cadernoId === caderno.id;
    const outroEmAndamento = !!state.emAndamento && !emAndamento;
    const mostrarGabarito = !!gabaritoVisivel[caderno.id];
    const rotuloGabarito = caderno.gabaritoRotulo ?? 'gabarito';

    return (
      <div key={caderno.id} className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-sm text-[var(--text-primary)]">{caderno.nome}</span>
          {melhor ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--emerald)]">
              <Trophy className="h-3.5 w-3.5" /> Melhor líquida: {liquidaCebraspe(melhor)}/
              {totalItens(melhor)} ({pct(aproveitamentoLiquido(melhor))})
            </span>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">Ainda não feito</span>
          )}
          {emAndamento && state.emAndamento ? (
            <span className="font-mono-num text-xs font-bold text-[var(--accent)]">
              {formatElapsed(agora - state.emAndamento.inicioEm)}
            </span>
          ) : null}
        </div>

        <p className="text-[11px] text-[var(--text-muted)] mt-1">
          {caderno.tipo === 'discursiva'
            ? 'Discursiva: comando e padrão de respostas (espelho), fora da nota objetiva.'
            : `${caderno.totalItens ?? 0} itens · gabarito ${caderno.gabaritoTipo ?? ''}${
                caderno.gabaritoTipo === 'preliminar' ? ' (pode mudar após recursos)' : ''
              } · mínimo do edital: ${caderno.notaMinima ?? '—'} ponto(s)`}
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          <button
            type="button"
            disabled={carregandoProva === caderno.id}
            className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            onClick={() => abrirProva(prova, caderno)}
          >
            <Play className="h-3.5 w-3.5" />
            {carregandoProva === caderno.id
              ? 'Carregando...'
              : caderno.tipo === 'discursiva'
                ? 'Ver comando e espelho'
                : state.sessoes[caderno.id]?.finalizadaEm
                  ? 'Ver correção'
                  : state.sessoes[caderno.id]
                    ? 'Continuar prova'
                    : 'Iniciar prova'}
          </button>
          {caderno.provaUrl ? (
          <a
            href={caderno.provaUrl}
            target="_blank"
            rel="noreferrer"
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Abrir prova (PDF oficial)
          </a>
          ) : null}
          {caderno.gabaritoUrl && mostrarGabarito ? (
            <a
              href={caderno.gabaritoUrl}
              target="_blank"
              rel="noreferrer"
              className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Abrir {rotuloGabarito}
            </a>
          ) : caderno.gabaritoUrl ? (
            <button
              type="button"
              className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
              onClick={() =>
                setGabaritoVisivel((prev) => ({ ...prev, [caderno.id]: true }))
              }
            >
              <Eye className="h-3.5 w-3.5" /> Mostrar link do {rotuloGabarito}
            </button>
          ) : null}
          {mostrarGabarito ? (
            <button
              type="button"
              className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
              onClick={() =>
                setGabaritoVisivel((prev) => ({ ...prev, [caderno.id]: false }))
              }
            >
              <EyeOff className="h-3.5 w-3.5" /> Ocultar {rotuloGabarito}
            </button>
          ) : null}
          {emAndamento ? (
            <button
              type="button"
              className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
              onClick={cancelarEmAndamento}
            >
              <Square className="h-3.5 w-3.5" /> Cancelar cronômetro
            </button>
          ) : (
            <button
              type="button"
              disabled={outroEmAndamento}
              title={outroEmAndamento ? 'Já há um simulado em andamento' : undefined}
              className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
              onClick={() => iniciar(caderno.id)}
            >
              <Play className="h-3.5 w-3.5" /> Iniciar cronômetro
            </button>
          )}
          <button
            type="button"
            className="atlas-btn-primary px-3.5 py-2 text-xs"
            onClick={() => abrirRegistro(caderno)}
          >
            Registrar resultado
          </button>
        </div>

        {registrandoId === caderno.id ? (
          <div className="mt-3.5 rounded-xl border border-[var(--border)] px-3.5 py-3">
            <p className="text-xs font-bold text-[var(--text-primary)]">
              Resultado — {prova.orgao} · {caderno.nome} (padrão Cebraspe: erro anula acerto,
              em branco não pontua)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5">
              {(
                [
                  ['acertos', 'Acertos'],
                  ['erros', 'Erros'],
                  ['emBranco', 'Em branco'],
                  ['minutos', 'Tempo (min)'],
                ] as Array<[keyof RegistroForm, string]>
              ).map(([campo, rotulo]) => (
                <label key={campo} className="text-[11px] text-[var(--text-muted)]">
                  {rotulo}
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={form[campo]}
                    onChange={(e) => setForm((prev) => ({ ...prev, [campo]: e.target.value }))}
                    className="mt-1 w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
                  />
                </label>
              ))}
            </div>
            <label className="block text-[11px] text-[var(--text-muted)] mt-2.5">
              Assuntos dos erros (para voltar ao resumo daquele bloco)
              <textarea
                rows={2}
                value={form.assuntosErros}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, assuntosErros: e.target.value }))
                }
                className="mt-1 w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
              />
            </label>
            <div className="flex flex-wrap gap-2 mt-3">
              <button
                type="button"
                className="atlas-btn-primary px-3.5 py-2 text-xs"
                onClick={() => salvarRegistro(caderno)}
              >
                Salvar resultado
              </button>
              <button
                type="button"
                className="atlas-btn-secondary px-3.5 py-2 text-xs"
                onClick={() => setRegistrandoId(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : null}

        {tentativas.length > 0 ? (
          <ul className="mt-3">{tentativas.map(renderTentativa)}</ul>
        ) : null}
      </div>
    );
  };


  if (aberta) {
    const { prova, caderno, dados } = aberta;
    const sessao = sessaoAberta;
    const finalizada = !!sessao?.finalizadaEm;
    const resultado =
      finalizada && sessao ? corrigirSimulado(caderno, dados.itens, sessao.respostas) : null;
    const respondidos = sessao
      ? dados.itens.filter((i) => sessao.respostas[i.n]).length
      : 0;
    let ultimoContexto: string | undefined;
    let ultimaDisciplina: string | undefined;
    const itensVisiveis = dados.itens.filter((item) => {
      if (modo !== 'correcao' || filtroCorrecao === 'todas' || !sessao) return true;
      const r = sessao.respostas[item.n];
      return item.gabarito !== 'X' && (!r || r === 'B' || r !== item.gabarito);
    });

    return (
      <div className="space-y-4">
        <div className="atlas-card p-4 sm:p-5">
          <button
            type="button"
            className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            onClick={() => setAberta(null)}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar aos simulados
          </button>
          <h1 className="text-lg font-bold text-[var(--text-primary)] mt-3">
            {prova.orgao} — {caderno.nome}
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            {prova.cargo} · {prova.dataProva}
          </p>
          {prova.criterioAprovacao ? (
            <p className="text-[12px] text-[var(--text-muted)] leading-relaxed mt-1.5">
              {prova.criterioAprovacao}
            </p>
          ) : null}
          {caderno.gabaritoTipo === 'preliminar' ? (
            <p className="text-[12px] font-bold text-[var(--amber)] mt-1.5">
              Gabarito preliminar — pode mudar após os recursos.
            </p>
          ) : null}
          {caderno.tipo !== 'discursiva' && sessao ? (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs mt-3">
              <span className="font-mono-num text-[var(--text-secondary)]">
                {respondidos}/{dados.itens.length} itens marcados
              </span>
              {!finalizada ? (
                <span className="font-mono-num font-bold text-[var(--accent)]">
                  {formatElapsed(agora - sessao.inicioEm)}
                </span>
              ) : null}
              <span className="text-[var(--text-muted)]">
                {finalizada
                  ? 'Prova finalizada — correção liberada abaixo.'
                  : 'Sem feedback durante a prova, como na prova de verdade. Você pode trocar as marcações até finalizar.'}
              </span>
            </div>
          ) : null}
        </div>

        {resultado ? (
          <div className="atlas-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              {resultado.aprovado ? (
                <CheckCircle2 className="h-8 w-8 text-[var(--emerald)]" />
              ) : (
                <XCircle className="h-8 w-8 text-[var(--rose)]" />
              )}
              <div>
                <p className="text-base font-bold text-[var(--text-primary)]">
                  {resultado.aprovado
                    ? 'Aprovado no critério do edital'
                    : 'Não aprovado — abaixo do mínimo do edital'}
                </p>
                <p className="font-mono-num text-sm text-[var(--text-secondary)]">
                  Nota {resultado.nota} de {resultado.notaMaxima} · mínimo{' '}
                  {caderno.notaMinima ?? '—'} · {resultado.acertos} acertos ·{' '}
                  {resultado.erros} erros · {resultado.emBranco} em branco
                  {resultado.anulados
                    ? ` · ${resultado.anulados} anulado(s) pontuando para todos`
                    : ''}
                </p>
                {resultado.blocos.map((b) => (
                  <p
                    key={b.nome}
                    className={`font-mono-num text-xs mt-0.5 ${
                      b.aprovado ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'
                    }`}
                  >
                    {b.nome}: {b.nota} (mínimo {b.notaMinima})
                  </p>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
              <button
                type="button"
                className={`px-3.5 py-2 text-xs ${filtroCorrecao === 'todas' ? 'atlas-btn-primary' : 'atlas-btn-secondary'}`}
                onClick={() => setFiltroCorrecao('todas')}
              >
                Correção: todos os itens
              </button>
              <button
                type="button"
                className={`px-3.5 py-2 text-xs ${filtroCorrecao === 'erradas' ? 'atlas-btn-primary' : 'atlas-btn-secondary'}`}
                onClick={() => setFiltroCorrecao('erradas')}
              >
                Só erradas/em branco
              </button>
              <button
                type="button"
                className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                onClick={refazerErradas}
              >
                <Eraser className="h-3.5 w-3.5" /> Limpar erradas/em branco e refazer
              </button>
              <button
                type="button"
                className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                onClick={novaTentativa}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Nova tentativa do zero
              </button>
            </div>
          </div>
        ) : null}

        {caderno.tipo === 'discursiva' && dados.discursiva ? (
          <div className="atlas-card p-4 sm:p-5 space-y-4">
            <div className="text-sm leading-relaxed text-[var(--text-primary)]">
              <Markdown source={dados.discursiva.comando} />
            </div>
            {espelhoVisivel ? (
              <div className="rounded-xl border border-[var(--border)] px-4 py-3.5">
                <p className="text-xs font-bold text-[var(--text-primary)] mb-2">
                  Padrão de respostas (espelho)
                </p>
                <div className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  <Markdown source={dados.discursiva.espelho} />
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                onClick={() => setEspelhoVisivel(true)}
              >
                <Eye className="h-3.5 w-3.5" /> Mostrar padrão de respostas
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {itensVisiveis.map((item) => {
              const mostrarContexto = item.contexto && item.contexto !== ultimoContexto;
              if (item.contexto) ultimoContexto = item.contexto;
              const mostrarDisciplina =
                item.disciplina && item.disciplina !== ultimaDisciplina;
              if (item.disciplina) ultimaDisciplina = item.disciplina;
              const resposta = sessao?.respostas[item.n];
              const acertou =
                finalizada &&
                (item.gabarito === 'X' || (!!resposta && resposta === item.gabarito));
              return (
                <React.Fragment key={item.n}>
                  {mostrarDisciplina ? (
                    <h2 className="text-sm font-bold text-[var(--text-primary)] pt-2">
                      {item.disciplina}
                    </h2>
                  ) : null}
                  {mostrarContexto ? (
                    <div className="atlas-card p-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                      <Markdown source={item.contexto ?? ''} />
                    </div>
                  ) : null}
                  <div className="atlas-card p-4">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono-num font-bold text-[var(--accent)]">
                        Item {item.n}
                      </span>
                      {item.figura ? (
                        <span className="text-[var(--amber)]">
                          Item com figura/tabela no PDF oficial — confira no caderno se precisar.
                        </span>
                      ) : null}
                      {finalizada ? (
                        <span
                          className={`font-bold ${
                            item.gabarito === 'X'
                              ? 'text-[var(--amber)]'
                              : acertou
                                ? 'text-[var(--emerald)]'
                                : 'text-[var(--rose)]'
                          }`}
                        >
                          {item.gabarito === 'X'
                            ? 'Anulado (pontua para todos)'
                            : acertou
                              ? 'Você acertou'
                              : resposta === 'B' || !resposta
                                ? 'Em branco'
                                : 'Você errou'}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-sm leading-relaxed text-[var(--text-primary)] mt-2">
                      <Markdown source={item.texto} />
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {(
                        [
                          ['C', 'CERTO'],
                          ['E', 'ERRADO'],
                          ['B', 'Em branco'],
                        ] as Array<[RespostaSimulado, string]>
                      ).map(([valor, rotulo]) => (
                        <button
                          key={valor}
                          type="button"
                          disabled={finalizada}
                          onClick={() => responder(item.n, valor)}
                          className={`px-3.5 py-2 text-xs font-bold rounded-lg border ${
                            resposta === valor
                              ? valor === 'B'
                                ? 'border-[var(--amber)] text-[var(--amber)]'
                                : 'border-[var(--accent)] text-[var(--accent)]'
                              : 'border-[var(--border)] text-[var(--text-secondary)]'
                          } disabled:opacity-70`}
                        >
                          {rotulo}
                        </button>
                      ))}
                    </div>
                    {finalizada ? (
                      <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] px-3.5 py-3 mt-3">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          Gabarito:{' '}
                          <span
                            className={
                              item.gabarito === 'C'
                                ? 'text-[var(--emerald)]'
                                : item.gabarito === 'E'
                                  ? 'text-[var(--rose)]'
                                  : 'text-[var(--amber)]'
                            }
                          >
                            {item.gabarito === 'C'
                              ? 'CERTO'
                              : item.gabarito === 'E'
                                ? 'ERRADO'
                                : 'ANULADO'}
                          </span>
                        </p>
                        {item.comentario ? (
                          <div className="text-[13px] leading-relaxed text-[var(--text-secondary)] mt-1.5">
                            <Markdown source={item.comentario} />
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </React.Fragment>
              );
            })}
            {!finalizada ? (
              <button
                type="button"
                className="atlas-btn-primary w-full py-3.5 text-sm font-bold inline-flex items-center justify-center gap-2"
                onClick={finalizarProva}
              >
                <Flag className="h-4 w-4" /> Finalizar prova e ver a nota
              </button>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="atlas-card p-4 sm:p-5">
        <h1 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-[var(--accent)]" /> Simulados
        </h1>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed mt-1.5">
          {catalogo.descricao}
        </p>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed mt-2">
          <span className="font-bold text-[var(--text-primary)]">Como usar:</span>{' '}
          {catalogo.comoUsar}
        </p>
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs mt-3">
          <span className="font-mono-num text-[var(--text-secondary)]">
            {catalogo.provas.length} provas · {resumo.totalCadernos} cadernos
          </span>
          <span className="font-mono-num text-[var(--emerald)]">
            {resumo.feitos} caderno(s) já feito(s)
          </span>
          <span className="font-mono-num text-[var(--text-secondary)]">
            {resumo.tentativas} tentativa(s) registrada(s)
          </span>
        </div>
        <p className="text-[11px] text-[var(--text-muted)] mt-2">{catalogo.fonte}</p>
      </div>

      {catalogo.provas.map((prova) => (
        <section key={prova.id} className="atlas-card p-4 sm:p-5 space-y-3.5">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {prova.numero}. {prova.orgao} — {prova.cargo} ({prova.dataProva})
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed mt-1">
              <span className="font-bold text-[var(--text-primary)]">Matérias que batem:</span>{' '}
              {prova.materiasQueBatem}
            </p>
            {prova.criterioAprovacao ? (
              <p className="text-[12px] text-[var(--text-muted)] leading-relaxed mt-1">
                {prova.criterioAprovacao}
              </p>
            ) : null}
          </div>
          {prova.cadernos.map((caderno) => renderCaderno(prova, caderno))}
        </section>
      ))}
    </div>
  );
}
