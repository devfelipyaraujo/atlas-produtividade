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
import { APP_VERSION_LABEL, APP_VERSION_TITLE } from '@/lib/appVersion';
import { useAuth } from './AuthContext';
import { toast } from '@/components/ui/Primitives';

function GoogleLogoSvg() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3a7.17 7.17 0 0 1-10.67-3.77H1.4v3.09A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.39 14.33a7.2 7.2 0 0 1 0-4.66V6.58H1.4a12 12 0 0 0 0 10.84l3.99-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.4 6.58l3.99 3.09A7.17 7.17 0 0 1 12 4.75z"
      />
    </svg>
  );
}

type AuthMode = 'login' | 'signup' | 'recovery';
type AuthStep = 'email' | 'otp';

export function AuthPage() {
  const { signInWithGoogle, oauthProcessing } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [step, setStep] = useState<AuthStep>('email');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const otpInputRef = useRef<HTMLInputElement | null>(null);

  async function handleGoogleLogin() {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível entrar com Google.');
    } finally {
      setGoogleLoading(false);
    }
  }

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
      setOtpCode('');
      setResendCooldown(60);
      toast(
        'E-mail de acesso enviado',
        'success',
        `Verifique a caixa de entrada de ${cleanEmail}.`,
      );
      setTimeout(() => otpInputRef.current?.focus(), 80);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(codeOverride?: string) {
    const token = (codeOverride ?? otpCode).replace(/\D/g, '').trim();
    setErrorMsg(null);

    if (token.length < 6 || token.length > 8) {
      setErrorMsg('Digite o código numérico (6 a 8 dígitos) enviado para seu e-mail.');
      return;
    }

    setSubmitting(true);
    try {
      let authData = null;
      let lastError: { message: string } | null = null;

      for (const otpType of ['email', 'signup', 'magiclink'] as const) {
        const res = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token,
          type: otpType,
        });
        if (!res.error) {
          authData = res.data;
          lastError = null;
          break;
        }
        lastError = res.error;
      }

      if (lastError) {
        setErrorMsg('Código inválido ou expirado. Verifique o e-mail ou solicite um novo código.');
        return;
      }

      if (authData?.user && mode === 'signup' && fullName.trim()) {
        await supabase.from('profiles').upsert({
          id: authData.user.id,
          full_name: fullName.trim(),
          email: cleanEmail,
        });
      }

      toast('Bem-vindo ao ATLAS', 'success', 'Sua conta e seus dados estão sincronizados na nuvem.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleOtpInputChange(raw: string) {
    const clean = raw.replace(/\D/g, '').slice(0, 8);
    setOtpCode(clean);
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
            <div className="flex items-center gap-2">
              <span className="font-display text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-none">
                ATLAS
              </span>
              <span
                title={APP_VERSION_TITLE}
                className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] leading-none"
              >
                {APP_VERSION_LABEL}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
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
              <div className="flex items-center gap-2">
                <span className="font-display text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-none">
                  ATLAS
                </span>
                <span
                  title={APP_VERSION_TITLE}
                  className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] leading-none"
                >
                  {APP_VERSION_LABEL}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">Produtividade & Estudos</p>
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
                      ? 'Entre instantaneamente com sua conta Google (Gmail) ou por e-mail.'
                      : mode === 'signup'
                        ? 'Crie sua conta com Google (Gmail) ou e-mail para sincronizar todos os seus dispositivos.'
                        : 'Informe o e-mail da sua conta para receber um novo acesso por e-mail.'}
                  </p>
                </div>

                {mode !== 'recovery' && (
                  <div className="mb-5">
                    <button
                      type="button"
                      disabled={googleLoading || oauthProcessing || submitting}
                      onClick={() => void handleGoogleLogin()}
                      className="w-full py-2.5 px-4 rounded-xl border border-[var(--border-strong)] bg-white text-[#0F172A] hover:bg-slate-50 font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors disabled:opacity-60"
                    >
                      {googleLoading || oauthProcessing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin text-[#4285F4]" />
                          {oauthProcessing ? 'Conectando sua conta Google...' : 'Abrindo conta Google...'}
                        </>
                      ) : (
                        <>
                          <GoogleLogoSvg />
                          Continuar com Google (Gmail)
                        </>
                      )}
                    </button>

                    <div className="relative my-4 flex items-center">
                      <div className="flex-1 border-t border-[var(--border)]" />
                      <span className="px-3 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        ou por e-mail
                      </span>
                      <div className="flex-1 border-t border-[var(--border)]" />
                    </div>
                  </div>
                )}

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
                        Enviar acesso para meu e-mail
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
                    Confirme seu acesso no e-mail
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                    Enviamos um e-mail para{' '}
                    <strong className="text-[var(--text-primary)]">{cleanEmail}</strong>. Clique em{' '}
                    <strong className="text-[var(--text-primary)]">"Sign in" / "Entrar no ATLAS"</strong>{' '}
                    para entrar automaticamente — ou digite o código de 6 dígitos abaixo, caso seu
                    e-mail exiba o código.
                  </p>
                </div>

                <div className="mb-4">
                  <input
                    ref={otpInputRef}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={otpCode}
                    onChange={(e) => handleOtpInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && otpCode.length >= 6) {
                        void handleVerifyOtp();
                      }
                    }}
                    placeholder="000000"
                    aria-label="Código de verificação"
                    className="atlas-input font-mono-num text-center text-2xl tracking-[0.45em] font-bold h-14 w-full px-4"
                  />
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-xl bg-[var(--rose-soft)] border border-[var(--rose)]/30 text-xs text-[var(--rose)] mb-4">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleVerifyOtp()}
                  disabled={submitting || otpCode.length < 6}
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
