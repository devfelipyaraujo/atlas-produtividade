import React, { useState, useRef, useEffect } from 'react';
import {
  Mail,
  ShieldCheck,
  ArrowRight,
  User as UserIcon,
  RefreshCw,
  CheckCircle2,
  Cloud,
  Smartphone,
  Clock,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { toast } from '@/components/ui/Primitives';

type AuthMode = 'login' | 'signup' | 'recovery';
type AuthStep = 'email' | 'otp';

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [step, setStep] = useState<AuthStep>('email');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const cleanEmail = email.trim().toLowerCase();

  async function handleRequestOtp(e?: React.FormEvent) {
    e?.preventDefault();
    setErrorMsg(null);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Informe um endereço de e-mail válido.');
      return;
    }

    if (mode === 'signup' && fullName.trim().length < 2) {
      setErrorMsg('Informe seu nome para criar a conta.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: mode !== 'recovery',
          emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href,
          data: mode === 'signup' ? { full_name: fullName.trim() } : undefined,
        },
      });

      if (error) {
        if (error.message.toLowerCase().includes('signups not allowed')) {
          setErrorMsg('Nenhuma conta encontrada para este e-mail. Use a aba "Criar conta".');
        } else if (error.message.toLowerCase().includes('rate limit')) {
          setErrorMsg('Muitas tentativas seguidas. Aguarde alguns segundos antes de solicitar novo código.');
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      setStep('otp');
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(60);
      toast(
        'Código enviado para seu e-mail',
        'success',
        `Verifique a caixa de entrada de ${cleanEmail}.`,
      );
      setTimeout(() => digitRefs.current[0]?.focus(), 80);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(codeOverride?: string) {
    const token = (codeOverride ?? otpDigits.join('')).trim();
    setErrorMsg(null);

    if (token.length !== 6 || !/^\d{6}$/.test(token)) {
      setErrorMsg('Digite os 6 dígitos numéricos enviados para seu e-mail.');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token,
        type: 'email',
      });

      if (error) {
        setErrorMsg('Código inválido ou expirado. Verifique o e-mail ou solicite um novo código.');
        return;
      }

      if (data.user && mode === 'signup' && fullName.trim()) {
        await supabase.from('profiles').upsert({
          id: data.user.id,
          full_name: fullName.trim(),
          email: cleanEmail,
        });
      }

      toast('Bem-vindo ao ATLAS', 'success', 'Sua conta e seus dados estão sincronizados na nuvem.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleDigitChange(index: number, raw: string) {
    const digitsOnly = raw.replace(/\D/g, '');
    if (digitsOnly.length > 1) {
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < Math.min(6, digitsOnly.length); i += 1) {
        next[i] = digitsOnly[i];
      }
      setOtpDigits(next);
      const focusIdx = Math.min(5, digitsOnly.length);
      digitRefs.current[focusIdx]?.focus();
      if (digitsOnly.length === 6) {
        void handleVerifyOtp(digitsOnly.slice(0, 6));
      }
      return;
    }

    const next = [...otpDigits];
    next[index] = digitsOnly;
    setOtpDigits(next);

    if (digitsOnly && index < 5) {
      digitRefs.current[index + 1]?.focus();
    }
    if (next.every((d) => d.length === 1)) {
      void handleVerifyOtp(next.join(''));
    }
  }

  function handleDigitKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      digitRefs.current[index - 1]?.focus();
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--bg-app)]">
      {/* Painel institucional ATLAS */}
      <div className="hidden lg:flex lg:w-[46%] xl:w-[48%] flex-col justify-between p-10 xl:p-14 border-r border-[var(--border)] bg-[var(--bg-surface)] relative overflow-hidden">
        <div
          className="pointer-events-none absolute -top-28 -left-24 h-80 w-80 rounded-full opacity-20 blur-3xl"
          style={{ background: 'radial-gradient(circle, #38BDF8, transparent 70%)' }}
        />
        <div
          className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full opacity-15 blur-3xl"
          style={{ background: 'radial-gradient(circle, #10B981, transparent 70%)' }}
        />

        <div className="relative z-10 flex items-center gap-3">
          <img
            src={`${import.meta.env.BASE_URL}icons/atlas-icon.svg`}
            alt="ATLAS"
            className="h-11 w-11 rounded-xl shadow-md"
          />
          <div>
            <span className="font-display text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
              ATLAS
            </span>
            <p className="text-xs text-[var(--text-secondary)]">
              Produtividade, Rotina e Controle de Estudos
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h1 className="font-display text-3xl xl:text-4xl font-extrabold leading-tight text-[var(--text-primary)]">
            Sua rotina, seu tempo e seus estudos em uma única fonte de verdade.
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Organize tarefas recorrentes, acompanhe sua linha do tempo no Meu Tempo, execute
            ciclos de estudos com cronômetro persistente e receba revisões semanais baseadas
            exclusivamente em dados reais.
          </p>

          <div className="grid gap-3 pt-2">
            {[
              {
                icon: <Cloud className="h-4 w-4 text-[var(--accent)]" />,
                title: 'Sincronização em nuvem em tempo real',
                desc: 'Acesse pelo computador ou celular com tudo atualizado automaticamente.',
              },
              {
                icon: <Clock className="h-4 w-4 text-[var(--emerald)]" />,
                title: 'Cronômetro persistente + Ciclos de Estudos',
                desc: 'Continue contabilizando mesmo ao recarregar a página ou trocar de aparelho.',
              },
              {
                icon: <Smartphone className="h-4 w-4 text-[var(--violet)]" />,
                title: 'Acesso seguro sem senha por código OTP',
                desc: 'Privacidade garantida com Row Level Security individual para cada conta.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]/70"
              >
                <div className="h-8 w-8 rounded-lg bg-[var(--bg-elevated)] flex items-center justify-center shrink-0">
                  {item.icon}
                </div>
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-xs text-[var(--text-muted)] flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[var(--emerald)]" />
          <span>Autenticação Supabase Auth • Dados isolados por conta (RLS)</span>
        </div>
      </div>

      {/* Área de autenticação */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-8">
        <div className="w-full max-w-md space-y-6">
          <div className="flex lg:hidden items-center gap-3 justify-center mb-2">
            <img
              src={`${import.meta.env.BASE_URL}icons/atlas-icon.svg`}
              alt="ATLAS"
              className="h-10 w-10 rounded-xl"
            />
            <div>
              <span className="font-display text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
                ATLAS
              </span>
              <p className="text-xs text-[var(--text-secondary)]">Produtividade & Estudos</p>
            </div>
          </div>

          <div className="atlas-card p-6 sm:p-7">
            {step === 'email' ? (
              <>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] mb-6">
                  {(
                    [
                      { id: 'login', label: 'Entrar' },
                      { id: 'signup', label: 'Criar conta' },
                      { id: 'recovery', label: 'Recuperar' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setMode(tab.id);
                        setErrorMsg(null);
                      }}
                      className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                        mode === tab.id
                          ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="mb-5">
                  <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                    {mode === 'login'
                      ? 'Acesse sua conta ATLAS'
                      : mode === 'signup'
                        ? 'Crie sua conta na nuvem'
                        : 'Recuperar acesso à conta'}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    {mode === 'login'
                      ? 'Enviaremos um código de 6 dígitos para seu e-mail.'
                      : mode === 'signup'
                        ? 'Cadastre seu nome e e-mail para sincronizar todos os seus dispositivos.'
                        : 'Informe o e-mail da sua conta para receber um novo código de acesso.'}
                  </p>
                </div>

                <form onSubmit={handleRequestOtp} className="space-y-4">
                  {mode === 'signup' && (
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                        Nome completo
                      </label>
                      <div className="relative">
                        <UserIcon className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Seu nome"
                          autoComplete="name"
                          required
                          className="atlas-input w-full pl-10 pr-3.5 py-2.5 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Endereço de e-mail
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="voce@exemplo.com"
                        autoComplete="email"
                        required
                        className="atlas-input w-full pl-10 pr-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-[var(--rose-soft)] border border-[var(--rose)]/30 text-xs text-[var(--rose)]">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="atlas-btn-primary w-full py-2.5 px-4 text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Enviando código...
                      </>
                    ) : (
                      <>
                        Receber código de 6 dígitos
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </form>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setErrorMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-4"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Alterar e-mail
                </button>

                <div className="mb-5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-xs font-semibold mb-3">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    E-mail enviado
                  </div>
                  <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                    Digite o código de verificação
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    Enviamos um código de 6 dígitos para{' '}
                    <strong className="text-[var(--text-primary)]">{cleanEmail}</strong>.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 mb-4">
                  {otpDigits.map((digit, i) => (
                    <input
                      key={i}
                      ref={(el) => {
                        digitRefs.current[i] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={i === 0 ? 'one-time-code' : 'off'}
                      maxLength={6}
                      value={digit}
                      onChange={(e) => handleDigitChange(i, e.target.value)}
                      onKeyDown={(e) => handleDigitKeyDown(i, e)}
                      aria-label={`Dígito ${i + 1}`}
                      className="atlas-input font-mono-num text-center text-xl font-bold h-13 w-full"
                    />
                  ))}
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-xl bg-[var(--rose-soft)] border border-[var(--rose)]/30 text-xs text-[var(--rose)] mb-4">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleVerifyOtp()}
                  disabled={submitting || otpDigits.join('').length !== 6}
                  className="atlas-btn-primary w-full py-2.5 px-4 text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verificando...
                    </>
                  ) : (
                    <>
                      Confirmar e entrar no ATLAS
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>

                <div className="mt-4 pt-4 border-t border-[var(--border)] flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)]">Não recebeu o código?</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || submitting}
                    onClick={() => void handleRequestOtp()}
                    className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)] hover:underline disabled:opacity-50 disabled:no-underline"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : 'Reenviar código'}
                  </button>
                </div>

                <p className="text-[11px] text-[var(--text-muted)] mt-3 leading-relaxed">
                  Dica: verifique também a pasta de spam/promoções. Caso o e-mail contenha um link
                  de confirmação direta, você também pode clicar nele para acessar.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
