import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  User,
  Palette,
  Clock,
  Smartphone,
  Monitor,
  Tablet,
  LogOut,
  ShieldAlert,
  Download,
  Camera,
  Check,
  Loader2,
  Trash2,
  Tags,
  Plus,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { detectDeviceInfo } from '@/lib/device';
import { formatDateTimeBR } from '@/lib/dates';
import { toast, Modal } from '@/components/ui/Primitives';
import type {
  CategoryGroupType,
  TaskCategory,
  ThemeMode,
  TimeFormat,
  UserDevice,
} from '@/types/database';

const GROUP_LABELS: Record<CategoryGroupType, string> = {
  work: 'Trabalho',
  study: 'Estudos',
  health: 'Saúde / Academia',
  personal: 'Pessoal',
  appointment: 'Compromissos',
  project: 'Projetos',
  free_time: 'Tempo Livre Planejado',
  other: 'Outros',
};

const COLOR_SWATCHES = [
  '#38BDF8',
  '#10B981',
  '#F59E0B',
  '#F43F5E',
  '#A78BFA',
  '#06B6D4',
  '#818CF8',
  '#34D399',
  '#FB923C',
  '#EC4899',
];

export function SettingsPage() {
  const {
    user,
    profile,
    settings,
    themeMode,
    setThemeMode,
    refreshProfile,
    signOutLocal,
    signOutOthers,
    signOutGlobal,
  } = useAuth();
  const queryClient = useQueryClient();
  const currentFp = detectDeviceInfo().fingerprint;

  // Formulário de perfil
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [timezone, setTimezone] = useState(profile?.timezone ?? 'America/Sao_Paulo');
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(profile?.time_format ?? '24h');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Formulário de Pomodoro e Jornada
  const [pomodoroFocus, setPomodoroFocus] = useState(settings?.pomodoro_focus_minutes ?? 25);
  const [pomodoroShort, setPomodoroShort] = useState(settings?.pomodoro_short_break_minutes ?? 5);
  const [pomodoroLong, setPomodoroLong] = useState(settings?.pomodoro_long_break_minutes ?? 15);
  const [pomodoroCycles, setPomodoroCycles] = useState(settings?.pomodoro_cycles_before_long ?? 4);
  const [dayStartHour, setDayStartHour] = useState(settings?.day_start_hour ?? 6);
  const [dayEndHour, setDayEndHour] = useState(settings?.day_end_hour ?? 23);
  const [dailyStudyGoal, setDailyStudyGoal] = useState(settings?.default_daily_study_minutes ?? 120);
  const [weeklyStudyGoal, setWeeklyStudyGoal] = useState(settings?.default_weekly_study_minutes ?? 840);
  const [dailyTasksGoal, setDailyTasksGoal] = useState(settings?.default_daily_tasks_goal ?? 5);
  const [savingSettings, setSavingSettings] = useState(false);

  // Nova categoria
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#38BDF8');
  const [newCatGroup, setNewCatGroup] = useState<CategoryGroupType>('personal');

  // Modal de exclusão de conta
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [exportingData, setExportingData] = useState(false);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name);
      setTimezone(profile.timezone);
      setTimeFormat(profile.time_format);
    }
  }, [profile]);

  useEffect(() => {
    if (settings) {
      setPomodoroFocus(settings.pomodoro_focus_minutes);
      setPomodoroShort(settings.pomodoro_short_break_minutes);
      setPomodoroLong(settings.pomodoro_long_break_minutes);
      setPomodoroCycles(settings.pomodoro_cycles_before_long);
      setDayStartHour(settings.day_start_hour);
      setDayEndHour(settings.day_end_hour);
      setDailyStudyGoal(settings.default_daily_study_minutes);
      setWeeklyStudyGoal(settings.default_weekly_study_minutes);
      setDailyTasksGoal(settings.default_daily_tasks_goal);
    }
  }, [settings]);

  const { data: devices = [] } = useQuery({
    queryKey: ['user_devices', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_devices')
        .select('*')
        .order('last_seen_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as UserDevice[];
    },
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['task_categories', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_categories')
        .select('*')
        .is('archived_at', null)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as TaskCategory[];
    },
  });

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: fullName.trim(),
          timezone,
          time_format: timeFormat,
        })
        .eq('id', user.id);
      if (error) throw error;
      await refreshProfile();
      toast('Perfil atualizado na nuvem', 'success');
    } catch (err) {
      toast('Erro ao salvar perfil', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (file.size > 2 * 1024 * 1024) {
      toast('Imagem muito grande', 'warning', 'O limite máximo é de 2 MB.');
      return;
    }

    setUploadingAvatar(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const path = `${user.id}/avatar.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw uploadError;

      const {
        data: { publicUrl },
      } = supabase.storage.from('avatars').getPublicUrl(path);
      const urlWithCacheBust = `${publicUrl}?v=${Date.now()}`;

      const { error: updateErr } = await supabase
        .from('profiles')
        .update({ avatar_url: urlWithCacheBust })
        .eq('id', user.id);
      if (updateErr) throw updateErr;

      await refreshProfile();
      toast('Foto de perfil atualizada', 'success');
    } catch (err) {
      toast('Falha ao enviar imagem', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (dayEndHour <= dayStartHour) {
      toast('Horário inválido', 'warning', 'O fim do dia deve ser maior que o início do dia.');
      return;
    }

    setSavingSettings(true);
    try {
      const { error } = await supabase
        .from('productivity_settings')
        .update({
          pomodoro_focus_minutes: pomodoroFocus,
          pomodoro_short_break_minutes: pomodoroShort,
          pomodoro_long_break_minutes: pomodoroLong,
          pomodoro_cycles_before_long: pomodoroCycles,
          day_start_hour: dayStartHour,
          day_end_hour: dayEndHour,
          default_daily_study_minutes: dailyStudyGoal,
          default_weekly_study_minutes: weeklyStudyGoal,
          default_daily_tasks_goal: dailyTasksGoal,
        })
        .eq('user_id', user.id);
      if (error) throw error;
      await refreshProfile();
      await queryClient.invalidateQueries({ queryKey: ['productivity_settings'] });
      toast('Preferências de rotina e Pomodoro salvas', 'success');
    } catch (err) {
      toast('Erro ao salvar preferências', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingSettings(false);
    }
  }

  const createCategoryMutation = useMutation({
    mutationFn: async () => {
      if (!user || !newCatName.trim()) return;
      const { error } = await supabase.from('task_categories').insert({
        user_id: user.id,
        name: newCatName.trim(),
        color: newCatColor,
        group_type: newCatGroup,
        sort_order: categories.length + 1,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setNewCatName('');
      void queryClient.invalidateQueries({ queryKey: ['task_categories'] });
      toast('Categoria criada', 'success');
    },
    onError: (err) => {
      toast('Erro ao criar categoria', 'error', err instanceof Error ? err.message : undefined);
    },
  });

  const archiveCategoryMutation = useMutation({
    mutationFn: async (catId: string) => {
      const { error } = await supabase
        .from('task_categories')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', catId);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['task_categories'] });
      toast('Categoria arquivada', 'info', 'Registros antigos permanecem preservados no histórico.');
    },
  });

  async function handleRevokeDevice(device: UserDevice) {
    const { error } = await supabase
      .from('user_devices')
      .update({ is_revoked: true, revoked_at: new Date().toISOString() })
      .eq('id', device.id);
    if (error) {
      toast('Erro ao revogar dispositivo', 'error', error.message);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['user_devices'] });
    toast('Dispositivo desconectado', 'success', `${device.device_name} terá sua sessão encerrada.`);
  }

  async function handleExportFullBackup() {
    if (!user) return;
    setExportingData(true);
    try {
      const tables = [
        'profiles',
        'productivity_settings',
        'task_categories',
        'tasks',
        'task_occurrences',
        'task_history',
        'calendar_events',
        'subjects',
        'study_topics',
        'study_cycles',
        'study_cycle_subjects',
        'study_sessions',
        'study_goals',
        'productivity_goals',
        'time_entries',
        'weekly_reports',
        'notification_preferences',
      ];
      const results = await Promise.all(
        tables.map(async (t) => {
          const { data } = await supabase.from(t).select('*');
          return [t, data ?? []] as const;
        }),
      );
      const bundle = {
        exported_at: new Date().toISOString(),
        app: 'ATLAS',
        account_email: user.email,
        data: Object.fromEntries(results),
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `atlas-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Backup completo exportado', 'success');
    } catch (err) {
      toast('Erro ao exportar dados', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setExportingData(false);
    }
  }

  async function handleDeleteAccount() {
    if (deleteConfirmText.trim().toUpperCase() !== 'EXCLUIR') return;
    setDeletingAccount(true);
    try {
      const { error } = await supabase.functions.invoke('delete-account');
      if (error) {
        toast(
          'Exclusão via servidor indisponível',
          'warning',
          'Os dados do seu perfil serão removidos após ativação da Edge Function delete-account.',
        );
        return;
      }
      await signOutGlobal();
      toast('Conta excluída permanentemente', 'info');
    } finally {
      setDeletingAccount(false);
      setDeleteModalOpen(false);
    }
  }

  const activeDevices = devices.filter((d) => !d.is_revoked);

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Perfil e Avatar */}
      <section className="atlas-card p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-5">
          <User className="h-5 w-5 text-[var(--accent)]" />
          <div>
            <h2 className="font-display text-base font-bold">Perfil da Conta</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Suas preferências ficam salvas na nuvem e sincronizadas em todos os aparelhos.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-6 pb-5 border-b border-[var(--border)]">
          <div className="relative h-16 w-16 shrink-0">
            {profile?.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={profile.full_name}
                className="h-16 w-16 rounded-2xl object-cover border border-[var(--border)]"
              />
            ) : (
              <div className="h-16 w-16 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] font-display font-extrabold text-xl flex items-center justify-center">
                {(profile?.full_name || user?.email || 'A').slice(0, 2).toUpperCase()}
              </div>
            )}
            <label
              className="absolute -bottom-1.5 -right-1.5 h-7 w-7 rounded-full bg-[var(--accent)] text-[var(--on-accent)] flex items-center justify-center cursor-pointer shadow-md hover:opacity-90"
              title="Alterar foto"
            >
              {uploadingAvatar ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleAvatarUpload}
                disabled={uploadingAvatar}
              />
            </label>
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {profile?.full_name || 'Usuário ATLAS'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">{user?.email}</p>
            <p className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5">
              ID da conta: {user?.id}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Nome completo
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              className="atlas-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Fuso horário
            </label>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="atlas-input w-full px-3.5 py-2.5 text-sm"
            >
              <option value="America/Sao_Paulo">Brasília / São Paulo (UTC-3)</option>
              <option value="America/Manaus">Manaus (UTC-4)</option>
              <option value="America/Fortaleza">Fortaleza / Nordeste (UTC-3)</option>
              <option value="America/Rio_Branco">Rio Branco (UTC-5)</option>
              <option value="Europe/Lisbon">Lisboa (UTC+0/+1)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Formato de horário
            </label>
            <select
              value={timeFormat}
              onChange={(e) => setTimeFormat(e.target.value as TimeFormat)}
              className="atlas-input w-full px-3.5 py-2.5 text-sm"
            >
              <option value="24h">24 horas (ex.: 18:30)</option>
              <option value="12h">12 horas (ex.: 6:30 PM)</option>
            </select>
          </div>

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="atlas-btn-primary px-4 py-2 text-sm inline-flex items-center gap-2"
            >
              {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Salvar perfil
            </button>
          </div>
        </form>
      </section>

      {/* Aparência / Tema */}
      <section className="atlas-card p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Palette className="h-5 w-5 text-[var(--violet)]" />
          <div>
            <h2 className="font-display text-base font-bold">Aparência e Tema Visual</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              O tema escolhido é sincronizado automaticamente com todos os seus dispositivos.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              { id: 'dark', label: 'Modo Escuro', desc: 'Alto contraste e foco noturno' },
              { id: 'light', label: 'Modo Claro', desc: 'Limpo e arejado para luz do dia' },
              { id: 'system', label: 'Automático (Sistema)', desc: 'Segue o tema do aparelho' },
            ] as Array<{ id: ThemeMode; label: string; desc: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => void setThemeMode(opt.id)}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                themeMode === opt.id
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)]/60 hover:border-[var(--border-strong)]'
              }`}
            >
              <p className="text-sm font-semibold text-[var(--text-primary)]">{opt.label}</p>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{opt.desc}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Pomodoro, Jornada e Metas Padrão */}
      <section className="atlas-card p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-5">
          <Clock className="h-5 w-5 text-[var(--emerald)]" />
          <div>
            <h2 className="font-display text-base font-bold">Pomodoro, Jornada e Metas Padrão</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Define os intervalos do Pomodoro e a janela de horas analisada no módulo Meu Tempo.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Foco Pomodoro (min)
            </label>
            <input
              type="number"
              min={5}
              max={180}
              value={pomodoroFocus}
              onChange={(e) => setPomodoroFocus(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Pausa curta (min)
            </label>
            <input
              type="number"
              min={1}
              max={60}
              value={pomodoroShort}
              onChange={(e) => setPomodoroShort(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Pausa longa (min)
            </label>
            <input
              type="number"
              min={5}
              max={90}
              value={pomodoroLong}
              onChange={(e) => setPomodoroLong(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Ciclos até pausa longa
            </label>
            <input
              type="number"
              min={2}
              max={10}
              value={pomodoroCycles}
              onChange={(e) => setPomodoroCycles(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Início do dia (hora)
            </label>
            <input
              type="number"
              min={0}
              max={23}
              value={dayStartHour}
              onChange={(e) => setDayStartHour(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Fim do dia (hora)
            </label>
            <input
              type="number"
              min={1}
              max={24}
              value={dayEndHour}
              onChange={(e) => setDayEndHour(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Meta diária de estudo (min)
            </label>
            <input
              type="number"
              min={0}
              max={960}
              value={dailyStudyGoal}
              onChange={(e) => setDailyStudyGoal(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Meta semanal de estudo (min)
            </label>
            <input
              type="number"
              min={0}
              max={6720}
              value={weeklyStudyGoal}
              onChange={(e) => setWeeklyStudyGoal(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Meta padrão de tarefas concluídas por dia
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={dailyTasksGoal}
              onChange={(e) => setDailyTasksGoal(Number(e.target.value))}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2 flex items-end justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="atlas-btn-primary px-4 py-2 text-sm inline-flex items-center gap-2"
            >
              {savingSettings ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              Salvar configurações
            </button>
          </div>
        </form>
      </section>

      {/* Categorias Personalizadas */}
      <section className="atlas-card p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Tags className="h-5 w-5 text-[var(--amber)]" />
          <div>
            <h2 className="font-display text-base font-bold">Categorias e Agrupamentos</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Usadas em Tarefas, Agenda e agrupamentos automáticos do Meu Tempo.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-5">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] text-xs"
            >
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: cat.color }}
              />
              <span className="font-medium text-[var(--text-primary)]">{cat.name}</span>
              <span className="text-[10px] text-[var(--text-muted)]">
                ({GROUP_LABELS[cat.group_type]})
              </span>
              {!cat.is_system && (
                <button
                  type="button"
                  onClick={() => archiveCategoryMutation.mutate(cat.id)}
                  className="text-[var(--text-muted)] hover:text-[var(--rose)] ml-1"
                  title="Arquivar categoria"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-3 border-t border-[var(--border)]">
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Nova categoria
            </label>
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Ex.: Finanças, Idiomas..."
              className="atlas-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Agrupamento no Meu Tempo
            </label>
            <select
              value={newCatGroup}
              onChange={(e) => setNewCatGroup(e.target.value as CategoryGroupType)}
              className="atlas-input w-full px-3 py-2 text-sm"
            >
              {Object.entries(GROUP_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Cor
            </label>
            <div className="flex flex-wrap gap-1.5">
              {COLOR_SWATCHES.slice(0, 5).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewCatColor(c)}
                  className={`h-6 w-6 rounded-full border-2 ${
                    newCatColor === c ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Cor ${c}`}
                />
              ))}
            </div>
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={!newCatName.trim() || createCategoryMutation.isPending}
              onClick={() => createCategoryMutation.mutate()}
              className="atlas-btn-primary w-full py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar
            </button>
          </div>
        </div>
      </section>

      {/* Dispositivos Conectados e Sessões */}
      <section className="atlas-card p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h2 className="font-display text-base font-bold">Dispositivos Conectados</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Gerencie aparelhos ativos com acesso à sua conta e encerre sessões remotas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOutOthers()}
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 text-[var(--amber)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Encerrar outros dispositivos
          </button>
        </div>

        <div className="space-y-2.5">
          {activeDevices.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-3">
              Nenhum dispositivo registrado ainda.
            </p>
          ) : (
            activeDevices.map((dev) => {
              const isCurrent = dev.device_fingerprint === currentFp;
              const DevIcon =
                dev.device_type === 'mobile'
                  ? Smartphone
                  : dev.device_type === 'tablet'
                    ? Tablet
                    : Monitor;
              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                      <DevIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {dev.device_name}
                        </p>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[10px] font-bold shrink-0">
                            Este aparelho
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        Última atividade: {formatDateTimeBR(dev.last_seen_at, profile?.timezone)}
                      </p>
                    </div>
                  </div>
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeDevice(dev)}
                      className="text-xs font-semibold text-[var(--rose)] hover:underline shrink-0"
                    >
                      Desconectar
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Exportação e Zona de Segurança */}
      <section className="atlas-card p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <ShieldAlert className="h-5 w-5 text-[var(--rose)]" />
          <div>
            <h2 className="font-display text-base font-bold">Portabilidade e Segurança da Conta</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Exporte todos os seus dados em JSON ou encerre sua conta com segurança.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void handleExportFullBackup()}
            disabled={exportingData}
            className="atlas-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-2"
          >
            {exportingData ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Exportar backup completo (JSON)
          </button>

          <button
            type="button"
            onClick={() => void signOutLocal()}
            className="atlas-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-2"
          >
            <LogOut className="h-4 w-4" />
            Sair deste dispositivo
          </button>

          <button
            type="button"
            onClick={() => void signOutGlobal()}
            className="atlas-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-2 text-[var(--amber)]"
          >
            <LogOut className="h-4 w-4" />
            Sair de todos os dispositivos
          </button>

          <button
            type="button"
            onClick={() => setDeleteModalOpen(true)}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 inline-flex items-center gap-2"
          >
            <Trash2 className="h-4 w-4" />
            Excluir conta
          </button>
        </div>
      </section>

      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Excluir conta permanentemente"
        subtitle="Esta ação é irreversível e apagará todas as tarefas, estudos, metas e histórico."
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Recomendamos exportar o backup JSON antes de prosseguir. Para confirmar a exclusão
            definitiva da conta <strong className="text-[var(--text-primary)]">{user?.email}</strong>,
            digite <strong className="text-[var(--rose)]">EXCLUIR</strong> abaixo:
          </p>
          <input
            type="text"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="Digite EXCLUIR"
            className="atlas-input w-full px-3.5 py-2.5 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteModalOpen(false)}
              className="atlas-btn-secondary px-4 py-2 text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={deleteConfirmText.trim().toUpperCase() !== 'EXCLUIR' || deletingAccount}
              onClick={() => void handleDeleteAccount()}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--rose)] text-white disabled:opacity-40"
            >
              {deletingAccount ? 'Excluindo...' : 'Confirmar exclusão'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
