import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Square, Volume2 } from 'lucide-react';
import { markdownParaLeitura } from '@/lib/tts';

// ============================================================================
// Leitura em áudio do resumo (Web Speech API do navegador, sem backend).
// Voz em português (pt-BR) quando o aparelho oferece; lê só o texto do
// resumo, em trechos curtos encadeados, e para ao sair da tela ou trocar
// de resumo. Questões/gabaritos nunca entram na leitura.
// ============================================================================

type Estado = 'parado' | 'lendo' | 'pausado';

const VELOCIDADES = [0.75, 1, 1.25, 1.5, 2] as const;

function vozPortugues(): SpeechSynthesisVoice | null {
  const vozes = window.speechSynthesis.getVoices();
  return (
    vozes.find((v) => v.lang.toLowerCase() === 'pt-br') ??
    vozes.find((v) => v.lang.toLowerCase().startsWith('pt')) ??
    null
  );
}

export function ResumoAudio({ markdown }: { markdown: string }) {
  const suportado =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const trechos = useMemo(
    () => (suportado ? markdownParaLeitura(markdown) : []),
    [markdown, suportado],
  );
  const [estado, setEstado] = useState<Estado>('parado');
  const [trechoAtual, setTrechoAtual] = useState(0);
  const [velocidade, setVelocidade] = useState<number>(1);
  const indiceRef = useRef(0);
  const velocidadeRef = useRef(velocidade);
  velocidadeRef.current = velocidade;
  // Geração da leitura: invalida callbacks de leituras já paradas/trocadas.
  const geracaoRef = useRef(0);

  const parar = () => {
    geracaoRef.current += 1;
    if (suportado) window.speechSynthesis.cancel();
    indiceRef.current = 0;
    setTrechoAtual(0);
    setEstado('parado');
  };

  // Parar ao sair da tela ou trocar de resumo.
  useEffect(() => {
    return () => {
      geracaoRef.current += 1;
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [markdown]);

  // Alguns navegadores carregam as vozes de forma assíncrona.
  useEffect(() => {
    if (!suportado) return;
    window.speechSynthesis.getVoices();
    const aoCarregar = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', aoCarregar);
    return () =>
      window.speechSynthesis.removeEventListener?.('voiceschanged', aoCarregar);
  }, [suportado]);

  const falarTrecho = (indice: number, geracao: number) => {
    if (geracao !== geracaoRef.current) return;
    if (indice >= trechos.length) {
      indiceRef.current = 0;
      setTrechoAtual(0);
      setEstado('parado');
      return;
    }
    indiceRef.current = indice;
    setTrechoAtual(indice);
    const fala = new SpeechSynthesisUtterance(trechos[indice]);
    fala.lang = 'pt-BR';
    fala.rate = velocidadeRef.current;
    const voz = vozPortugues();
    if (voz) fala.voice = voz;
    fala.onend = () => falarTrecho(indice + 1, geracao);
    fala.onerror = (evento) => {
      // 'interrupted'/'canceled' vêm do parar/trocar: não avançar.
      if (evento.error === 'interrupted' || evento.error === 'canceled') return;
      falarTrecho(indice + 1, geracao);
    };
    window.speechSynthesis.speak(fala);
  };

  const reproduzir = () => {
    if (!suportado || trechos.length === 0) return;
    if (estado === 'pausado') {
      window.speechSynthesis.resume();
      setEstado('lendo');
      return;
    }
    window.speechSynthesis.cancel();
    geracaoRef.current += 1;
    setEstado('lendo');
    falarTrecho(0, geracaoRef.current);
  };

  const pausar = () => {
    window.speechSynthesis.pause();
    setEstado('pausado');
  };

  const trocarVelocidade = (nova: number) => {
    setVelocidade(nova);
    velocidadeRef.current = nova;
    if (estado === 'lendo' || estado === 'pausado') {
      // Reinicia o trecho atual já na nova velocidade.
      window.speechSynthesis.cancel();
      geracaoRef.current += 1;
      setEstado('lendo');
      falarTrecho(indiceRef.current, geracaoRef.current);
    }
  };

  if (!suportado) {
    return (
      <p className="text-xs text-[var(--text-muted)]">
        Leitura em áudio não é suportada neste navegador.
      </p>
    );
  }
  if (trechos.length === 0) return null;

  const botao =
    'px-3.5 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
        <Volume2 className="h-4 w-4" /> Ouvir resumo
      </span>
      {estado === 'lendo' ? (
        <button
          type="button"
          onClick={pausar}
          className={`${botao} bg-[var(--accent)] text-[var(--on-accent)] border-transparent`}
        >
          <Pause className="h-3.5 w-3.5" /> Pausar
        </button>
      ) : (
        <button
          type="button"
          onClick={reproduzir}
          className={`${botao} bg-[var(--accent)] text-[var(--on-accent)] border-transparent`}
        >
          <Play className="h-3.5 w-3.5" />{' '}
          {estado === 'pausado' ? 'Retomar' : 'Reproduzir'}
        </button>
      )}
      {estado !== 'parado' && (
        <button type="button" onClick={parar} className={`${botao} atlas-btn-secondary`}>
          <Square className="h-3.5 w-3.5" /> Parar
        </button>
      )}
      <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
        Velocidade
        <select
          value={velocidade}
          onChange={(e) => trocarVelocidade(Number(e.target.value))}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
          aria-label="Velocidade da leitura"
        >
          {VELOCIDADES.map((v) => (
            <option key={v} value={v}>
              {String(v).replace('.', ',')}x
            </option>
          ))}
        </select>
      </label>
      {estado !== 'parado' && (
        <span className="text-xs text-[var(--text-muted)]">
          {estado === 'pausado' ? 'Pausado · ' : ''}trecho {trechoAtual + 1} de{' '}
          {trechos.length}
        </span>
      )}
    </div>
  );
}
