-- ============================================================================
-- ATLAS — Migração Inicial Completa (Schema, Índices, Triggers, RLS, Realtime)
-- PostgreSQL 17 / Supabase
-- ============================================================================

-- 1. Função UUIDv7 (RFC 9562 — ordenada temporalmente, sem fragmentação de índice)
create or replace function public.uuid_generate_v7()
returns uuid
language plpgsql
volatile
set search_path = pg_catalog
as $$
declare
  unix_ts_ms bytea;
  uuid_bytes bytea;
begin
  unix_ts_ms := substring(int8send(floor(extract(epoch from clock_timestamp()) * 1000)::bigint) from 3);
  uuid_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  uuid_bytes := overlay(uuid_bytes placing unix_ts_ms from 1 for 6);
  uuid_bytes := set_byte(uuid_bytes, 6, (get_byte(uuid_bytes, 6) & 15) | 112);
  uuid_bytes := set_byte(uuid_bytes, 8, (get_byte(uuid_bytes, 8) & 63) | 128);
  return encode(uuid_bytes, 'hex')::uuid;
end;
$$;

-- 2. Trigger genérico para updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================
-- 3. TABELAS DE CONTA, PERFIL, DISPOSITIVOS E CONFIGURAÇÕES
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null,
  avatar_url text,
  timezone text not null default 'America/Sao_Paulo',
  time_format text not null default '24h' check (time_format in ('24h', '12h')),
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_devices (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_fingerprint text not null,
  device_name text not null,
  browser text,
  os text,
  device_type text not null default 'desktop' check (device_type in ('desktop', 'mobile', 'tablet')),
  last_seen_at timestamptz not null default now(),
  is_revoked boolean not null default false,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, device_fingerprint)
);

create table if not exists public.productivity_settings (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  pomodoro_focus_minutes integer not null default 25 check (pomodoro_focus_minutes between 5 and 180),
  pomodoro_short_break_minutes integer not null default 5 check (pomodoro_short_break_minutes between 1 and 60),
  pomodoro_long_break_minutes integer not null default 15 check (pomodoro_long_break_minutes between 5 and 90),
  pomodoro_cycles_before_long integer not null default 4 check (pomodoro_cycles_before_long between 2 and 10),
  day_start_hour smallint not null default 6 check (day_start_hour between 0 and 23),
  day_end_hour smallint not null default 23 check (day_end_hour between 1 and 24),
  default_daily_study_minutes integer not null default 120 check (default_daily_study_minutes >= 0),
  default_weekly_study_minutes integer not null default 840 check (default_weekly_study_minutes >= 0),
  default_daily_tasks_goal integer not null default 5 check (default_daily_tasks_goal >= 0),
  week_starts_on smallint not null default 1 check (week_starts_on between 0 and 6),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 4. TABELAS DE ORGANIZAÇÃO (CATEGORIAS, TAREFAS, OCORRÊNCIAS, AGENDA)
-- ============================================================================

create table if not exists public.task_categories (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#38BDF8',
  icon text not null default 'tag',
  group_type text not null default 'other'
    check (group_type in ('work', 'study', 'health', 'personal', 'appointment', 'project', 'free_time', 'other')),
  is_system boolean not null default false,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid references public.task_categories(id) on delete set null,
  title text not null,
  description text,
  notes text,
  scheduled_date date,
  start_time time,
  end_time time,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  actual_minutes integer check (actual_minutes is null or actual_minutes >= 0),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'postponed', 'cancelled')),
  completed_at timestamptz,
  postpone_reason text,
  is_recurring boolean not null default false,
  recurrence_rule jsonb,
  recurrence_start_date date,
  recurrence_end_date date,
  reminder_minutes_before integer check (reminder_minutes_before is null or reminder_minutes_before >= 0),
  version integer not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.task_occurrences (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  occurrence_date date not null,
  start_time time,
  end_time time,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  actual_minutes integer check (actual_minutes is null or actual_minutes >= 0),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'postponed', 'cancelled')),
  is_exception boolean not null default false,
  postpone_reason text,
  notes text,
  completed_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, occurrence_date)
);

create table if not exists public.task_reminders (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  occurrence_id uuid references public.task_occurrences(id) on delete cascade,
  remind_at timestamptz not null,
  minutes_before integer not null default 15 check (minutes_before >= 0),
  channels text[] not null default array['in_app', 'browser'],
  sent_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.task_history (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  occurrence_id uuid references public.task_occurrences(id) on delete set null,
  task_title text not null,
  action text not null check (action in ('created', 'updated', 'completed', 'postponed', 'rescheduled', 'cancelled', 'deleted', 'restored')),
  previous_status text,
  new_status text,
  reason text,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.calendar_events (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid references public.task_categories(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  title text not null,
  description text,
  event_type text not null default 'appointment' check (event_type in ('appointment', 'planned_free', 'reminder')),
  event_date date not null,
  start_time time not null,
  end_time time not null,
  planned_minutes integer not null default 60 check (planned_minutes >= 0),
  actual_minutes integer check (actual_minutes is null or actual_minutes >= 0),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'postponed', 'cancelled')),
  color text not null default '#38BDF8',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 5. TABELAS DE ESTUDOS, CRONÔMETRO E CICLOS DE ESTUDOS
-- ============================================================================

create table if not exists public.subjects (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  color text not null default '#10B981',
  weekly_goal_minutes integer not null default 240 check (weekly_goal_minutes >= 0),
  monthly_goal_minutes integer not null default 960 check (monthly_goal_minutes >= 0),
  status text not null default 'active' check (status in ('active', 'paused', 'archived')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_topics (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  name text not null,
  description text,
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'completed', 'review')),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_cycles (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  start_date date not null,
  end_date date,
  weekly_goal_minutes integer not null default 1200 check (weekly_goal_minutes >= 0),
  monthly_goal_minutes integer not null default 4800 check (monthly_goal_minutes >= 0),
  status text not null default 'active' check (status in ('active', 'paused', 'completed', 'archived')),
  current_position integer not null default 0 check (current_position >= 0),
  cycle_round integer not null default 1 check (cycle_round >= 1),
  rebalance_history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_cycle_subjects (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cycle_id uuid not null references public.study_cycles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  sort_order integer not null default 0,
  priority smallint not null default 3 check (priority between 1 and 5),
  target_minutes integer not null default 120 check (target_minutes >= 0),
  completed_minutes integer not null default 0 check (completed_minutes >= 0),
  carried_over_minutes integer not null default 0,
  last_studied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, subject_id)
);

create table if not exists public.study_sessions (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  topic_id uuid references public.study_topics(id) on delete set null,
  cycle_id uuid references public.study_cycles(id) on delete set null,
  cycle_subject_id uuid references public.study_cycle_subjects(id) on delete set null,
  session_date date not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  planned_minutes integer check (planned_minutes is null or planned_minutes >= 0),
  net_seconds integer not null default 0 check (net_seconds >= 0),
  paused_seconds integer not null default 0 check (paused_seconds >= 0),
  activity_type text not null default 'theory'
    check (activity_type in ('theory', 'reading', 'exercises', 'review', 'mock_exam', 'video', 'other')),
  mode text not null default 'stopwatch' check (mode in ('stopwatch', 'pomodoro', 'manual')),
  pomodoro_cycles_completed integer not null default 0 check (pomodoro_cycles_completed >= 0),
  status text not null default 'running' check (status in ('running', 'paused', 'completed', 'cancelled')),
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_session_pauses (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.study_sessions(id) on delete cascade,
  paused_at timestamptz not null default now(),
  resumed_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 6. TABELAS DE METAS, TEMPO, NOTIFICAÇÕES E RELATÓRIOS SEMANAIS
-- ============================================================================

create table if not exists public.study_goals (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  title text not null,
  goal_type text not null
    check (goal_type in ('daily_hours', 'weekly_hours', 'monthly_hours', 'subject_hours', 'study_days', 'streak_days')),
  target_value numeric(10, 2) not null check (target_value > 0),
  period_start date not null,
  period_end date,
  status text not null default 'active' check (status in ('active', 'achieved', 'missed', 'superseded')),
  achieved_at timestamptz,
  previous_goal_id uuid references public.study_goals(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.productivity_goals (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid references public.task_categories(id) on delete set null,
  title text not null,
  goal_type text not null check (goal_type in ('daily_tasks', 'weekly_tasks', 'monthly_tasks', 'completion_rate')),
  target_value numeric(10, 2) not null check (target_value > 0),
  period_start date not null,
  period_end date,
  status text not null default 'active' check (status in ('active', 'achieved', 'missed', 'superseded')),
  achieved_at timestamptz,
  previous_goal_id uuid references public.productivity_goals(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.time_entries (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid references public.task_categories(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  title text not null,
  entry_date date not null,
  start_time time not null,
  end_time time not null,
  planned_minutes integer not null default 0 check (planned_minutes >= 0),
  actual_minutes integer not null default 0 check (actual_minutes >= 0),
  entry_type text not null default 'activity' check (entry_type in ('activity', 'planned_free')),
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null
    check (type in ('task_upcoming', 'task_overdue', 'task_pending', 'study_goal_warning', 'goal_achieved', 'weekly_report', 'system')),
  title text not null,
  body text not null,
  entity_type text,
  entity_id uuid,
  dedupe_key text,
  read_at timestamptz,
  scheduled_for timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

create table if not exists public.notification_preferences (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  in_app_enabled boolean not null default true,
  browser_enabled boolean not null default false,
  email_enabled boolean not null default false,
  push_enabled boolean not null default false,
  daily_summary_email boolean not null default false,
  weekly_summary_email boolean not null default false,
  daily_summary_time time not null default '08:00',
  weekly_summary_day smallint not null default 0 check (weekly_summary_day between 0 and 6),
  default_reminder_minutes integer not null default 15 check (default_reminder_minutes between 0 and 1440),
  active_weekdays smallint[] not null default array[0, 1, 2, 3, 4, 5, 6],
  alert_task_overdue boolean not null default true,
  alert_task_pending boolean not null default true,
  alert_study_goal boolean not null default true,
  alert_goal_achieved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.user_devices(id) on delete set null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.weekly_reports (
  id uuid primary key default public.uuid_generate_v7(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start_date date not null,
  week_end_date date not null,
  metrics jsonb not null default '{}'::jsonb,
  comparison jsonb not null default '{}'::jsonb,
  insights jsonb not null default '[]'::jsonb,
  next_week_plan jsonb not null default '{}'::jsonb,
  email_sent_at timestamptz,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start_date)
);

-- ============================================================================
-- 7. ÍNDICES DE PERFORMANCE, CHAVES ESTRANGEIRAS E RESTRIÇÕES PARCIAIS
-- ============================================================================

-- Regra de negócio crítica: impedir duas sessões ativas simultâneas por usuário
create unique index if not exists study_sessions_one_active_per_user_idx
  on public.study_sessions (user_id)
  where status in ('running', 'paused') and deleted_at is null;

-- Índices em user_id e FKs
create index if not exists user_devices_user_id_idx on public.user_devices (user_id);
create index if not exists task_categories_user_id_idx on public.task_categories (user_id);

create index if not exists tasks_user_date_idx on public.tasks (user_id, scheduled_date) where deleted_at is null;
create index if not exists tasks_user_status_idx on public.tasks (user_id, status) where deleted_at is null;
create index if not exists tasks_category_id_idx on public.tasks (category_id);

create index if not exists task_occurrences_user_date_idx on public.task_occurrences (user_id, occurrence_date) where deleted_at is null;
create index if not exists task_occurrences_task_id_idx on public.task_occurrences (task_id);

create index if not exists task_reminders_user_remind_idx on public.task_reminders (user_id, remind_at) where dismissed_at is null;
create index if not exists task_reminders_task_id_idx on public.task_reminders (task_id);
create index if not exists task_reminders_occurrence_id_idx on public.task_reminders (occurrence_id);

create index if not exists task_history_user_created_idx on public.task_history (user_id, created_at desc);
create index if not exists task_history_task_id_idx on public.task_history (task_id);
create index if not exists task_history_occurrence_id_idx on public.task_history (occurrence_id);

create index if not exists calendar_events_user_date_idx on public.calendar_events (user_id, event_date) where deleted_at is null;
create index if not exists calendar_events_category_id_idx on public.calendar_events (category_id);
create index if not exists calendar_events_task_id_idx on public.calendar_events (task_id);

create index if not exists subjects_user_id_idx on public.subjects (user_id);
create index if not exists study_topics_user_subject_idx on public.study_topics (user_id, subject_id);
create index if not exists study_topics_subject_id_idx on public.study_topics (subject_id);

create index if not exists study_cycles_user_status_idx on public.study_cycles (user_id, status);
create index if not exists study_cycle_subjects_user_cycle_idx on public.study_cycle_subjects (user_id, cycle_id);
create index if not exists study_cycle_subjects_subject_id_idx on public.study_cycle_subjects (subject_id);

create index if not exists study_sessions_user_date_idx on public.study_sessions (user_id, session_date desc) where deleted_at is null;
create index if not exists study_sessions_subject_id_idx on public.study_sessions (subject_id);
create index if not exists study_sessions_topic_id_idx on public.study_sessions (topic_id);
create index if not exists study_sessions_cycle_id_idx on public.study_sessions (cycle_id);
create index if not exists study_sessions_cycle_subject_id_idx on public.study_sessions (cycle_subject_id);

create index if not exists study_session_pauses_user_id_idx on public.study_session_pauses (user_id);
create index if not exists study_session_pauses_session_id_idx on public.study_session_pauses (session_id);

create index if not exists study_goals_user_status_idx on public.study_goals (user_id, status);
create index if not exists study_goals_subject_id_idx on public.study_goals (subject_id);
create index if not exists study_goals_previous_goal_id_idx on public.study_goals (previous_goal_id);

create index if not exists productivity_goals_user_status_idx on public.productivity_goals (user_id, status);
create index if not exists productivity_goals_category_id_idx on public.productivity_goals (category_id);
create index if not exists productivity_goals_previous_goal_id_idx on public.productivity_goals (previous_goal_id);

create index if not exists time_entries_user_date_idx on public.time_entries (user_id, entry_date) where deleted_at is null;
create index if not exists time_entries_category_id_idx on public.time_entries (category_id);
create index if not exists time_entries_task_id_idx on public.time_entries (task_id);

create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications (user_id) where read_at is null;

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);
create index if not exists push_subscriptions_device_id_idx on public.push_subscriptions (device_id);

create index if not exists weekly_reports_user_week_idx on public.weekly_reports (user_id, week_start_date desc);

-- ============================================================================
-- 8. TRIGGERS DE updated_at
-- ============================================================================

do $$
declare
  tbl text;
  tables text[] := array[
    'profiles',
    'user_devices',
    'productivity_settings',
    'task_categories',
    'tasks',
    'task_occurrences',
    'task_reminders',
    'calendar_events',
    'subjects',
    'study_topics',
    'study_cycles',
    'study_cycle_subjects',
    'study_sessions',
    'study_goals',
    'productivity_goals',
    'time_entries',
    'notification_preferences',
    'push_subscriptions',
    'weekly_reports'
  ];
begin
  foreach tbl in array tables loop
    execute format('drop trigger if exists set_updated_at_%I on public.%I', tbl, tbl);
    execute format(
      'create trigger set_updated_at_%I before update on public.%I for each row execute function public.set_updated_at()',
      tbl,
      tbl
    );
  end loop;
end $$;

-- ============================================================================
-- 9. TRIGGER DE INICIALIZAÇÃO AUTOMÁTICA DE NOVO USUÁRIO (SCHEMA PRIVADO)
-- ============================================================================

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'usuario@atlas.app'), '@', 1)
  );

  insert into public.profiles (id, full_name, email)
  values (new.id, v_name, coalesce(new.email, ''))
  on conflict (id) do update
    set email = excluded.email,
        full_name = case
          when public.profiles.full_name = '' then excluded.full_name
          else public.profiles.full_name
        end;

  insert into public.productivity_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  if not exists (select 1 from public.task_categories where user_id = new.id) then
    insert into public.task_categories (user_id, name, color, icon, group_type, is_system, sort_order)
    values
      (new.id, 'Trabalho',      '#38BDF8', 'briefcase',     'work',        true, 1),
      (new.id, 'Estudos',       '#10B981', 'book-open',     'study',       true, 2),
      (new.id, 'Saúde',         '#F43F5E', 'heart-pulse',   'health',      true, 3),
      (new.id, 'Academia',      '#F59E0B', 'dumbbell',      'health',      true, 4),
      (new.id, 'Pessoal',       '#A78BFA', 'user',          'personal',    true, 5),
      (new.id, 'Compromissos',  '#06B6D4', 'calendar',      'appointment', true, 6),
      (new.id, 'Projetos',      '#818CF8', 'folder-kanban', 'project',     true, 7),
      (new.id, 'Tempo Livre',   '#34D399', 'coffee',        'free_time',   true, 8),
      (new.id, 'Outros',        '#94A3B8', 'tag',           'other',       true, 9);
  end if;

  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Função SECURITY INVOKER para garantir bootstrap de contas pré-existentes no 1º login
create or replace function public.ensure_user_bootstrap(p_full_name text default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := coalesce(auth.jwt() ->> 'email', '');
  v_name text;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado';
  end if;

  v_name := coalesce(
    nullif(trim(p_full_name), ''),
    split_part(coalesce(nullif(v_email, ''), 'usuario@atlas.app'), '@', 1)
  );

  insert into public.profiles (id, full_name, email)
  values (v_uid, v_name, v_email)
  on conflict (id) do update
    set email = case when excluded.email <> '' then excluded.email else public.profiles.email end,
        full_name = case
          when public.profiles.full_name = '' and excluded.full_name <> '' then excluded.full_name
          else public.profiles.full_name
        end;

  insert into public.productivity_settings (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;

  insert into public.notification_preferences (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;

  if not exists (select 1 from public.task_categories where user_id = v_uid) then
    insert into public.task_categories (user_id, name, color, icon, group_type, is_system, sort_order)
    values
      (v_uid, 'Trabalho',      '#38BDF8', 'briefcase',     'work',        true, 1),
      (v_uid, 'Estudos',       '#10B981', 'book-open',     'study',       true, 2),
      (v_uid, 'Saúde',         '#F43F5E', 'heart-pulse',   'health',      true, 3),
      (v_uid, 'Academia',      '#F59E0B', 'dumbbell',      'health',      true, 4),
      (v_uid, 'Pessoal',       '#A78BFA', 'user',          'personal',    true, 5),
      (v_uid, 'Compromissos',  '#06B6D4', 'calendar',      'appointment', true, 6),
      (v_uid, 'Projetos',      '#818CF8', 'folder-kanban', 'project',     true, 7),
      (v_uid, 'Tempo Livre',   '#34D399', 'coffee',        'free_time',   true, 8),
      (v_uid, 'Outros',        '#94A3B8', 'tag',           'other',       true, 9);
  end if;
end;
$$;

revoke execute on function public.ensure_user_bootstrap(text) from public, anon;
grant execute on function public.ensure_user_bootstrap(text) to authenticated;

-- ============================================================================
-- 10. VIEW UNIFICADA DA LINHA DO TEMPO (MEU TEMPO / AGENDA) COM SECURITY INVOKER
-- ============================================================================

create or replace view public.v_unified_timeline
with (security_invoker = true)
as
-- Tarefas não recorrentes com data agendada
select
  t.id as source_id,
  'task'::text as source_type,
  t.user_id,
  t.title,
  coalesce(tc.name, 'Outros') as category_name,
  coalesce(tc.group_type, 'other') as category_group,
  coalesce(tc.color, '#94A3B8') as color,
  t.scheduled_date as entry_date,
  t.start_time,
  t.end_time,
  coalesce(
    t.estimated_minutes,
    case
      when t.start_time is not null and t.end_time is not null and t.end_time > t.start_time
      then greatest(0, floor(extract(epoch from (t.end_time - t.start_time)) / 60)::integer)
      else 0
    end
  ) as planned_minutes,
  coalesce(
    t.actual_minutes,
    case when t.status = 'completed' then coalesce(t.estimated_minutes, 0) else 0 end
  ) as actual_minutes,
  t.status,
  (coalesce(tc.group_type, 'other') = 'free_time') as is_planned_free
from public.tasks t
left join public.task_categories tc on tc.id = t.category_id
where t.deleted_at is null
  and t.is_recurring = false
  and t.scheduled_date is not null

union all

-- Ocorrências de tarefas recorrentes
select
  o.id as source_id,
  'task_occurrence'::text as source_type,
  o.user_id,
  t.title,
  coalesce(tc.name, 'Outros') as category_name,
  coalesce(tc.group_type, 'other') as category_group,
  coalesce(tc.color, '#94A3B8') as color,
  o.occurrence_date as entry_date,
  coalesce(o.start_time, t.start_time) as start_time,
  coalesce(o.end_time, t.end_time) as end_time,
  coalesce(o.estimated_minutes, t.estimated_minutes, 0) as planned_minutes,
  coalesce(
    o.actual_minutes,
    case when o.status = 'completed' then coalesce(o.estimated_minutes, t.estimated_minutes, 0) else 0 end
  ) as actual_minutes,
  o.status,
  (coalesce(tc.group_type, 'other') = 'free_time') as is_planned_free
from public.task_occurrences o
join public.tasks t on t.id = o.task_id
left join public.task_categories tc on tc.id = t.category_id
where o.deleted_at is null
  and t.deleted_at is null

union all

-- Compromissos e blocos livres planejados na agenda
select
  ce.id as source_id,
  'calendar_event'::text as source_type,
  ce.user_id,
  ce.title,
  coalesce(tc.name, case when ce.event_type = 'planned_free' then 'Tempo Livre' else 'Compromissos' end) as category_name,
  coalesce(tc.group_type, case when ce.event_type = 'planned_free' then 'free_time' else 'appointment' end) as category_group,
  coalesce(ce.color, tc.color, '#06B6D4') as color,
  ce.event_date as entry_date,
  ce.start_time,
  ce.end_time,
  ce.planned_minutes,
  coalesce(ce.actual_minutes, case when ce.status = 'completed' then ce.planned_minutes else 0 end) as actual_minutes,
  ce.status,
  (ce.event_type = 'planned_free' or coalesce(tc.group_type, '') = 'free_time') as is_planned_free
from public.calendar_events ce
left join public.task_categories tc on tc.id = ce.category_id
where ce.deleted_at is null

union all

-- Sessões de estudo (cronômetro, Pomodoro e manuais)
select
  ss.id as source_id,
  'study_session'::text as source_type,
  ss.user_id,
  s.name || coalesce(' — ' || st.name, '') as title,
  'Estudos'::text as category_name,
  'study'::text as category_group,
  s.color,
  ss.session_date as entry_date,
  (ss.started_at at time zone 'America/Sao_Paulo')::time as start_time,
  case
    when ss.ended_at is not null then (ss.ended_at at time zone 'America/Sao_Paulo')::time
    else ((ss.started_at + make_interval(secs => greatest(ss.net_seconds, 60))) at time zone 'America/Sao_Paulo')::time
  end as end_time,
  coalesce(ss.planned_minutes, ceil(ss.net_seconds / 60.0)::integer) as planned_minutes,
  round(ss.net_seconds / 60.0)::integer as actual_minutes,
  case
    when ss.status in ('running', 'paused') then 'in_progress'
    else ss.status
  end as status,
  false as is_planned_free
from public.study_sessions ss
join public.subjects s on s.id = ss.subject_id
left join public.study_topics st on st.id = ss.topic_id
where ss.deleted_at is null
  and ss.status <> 'cancelled'

union all

-- Entradas diretas de tempo (incluindo blocos de tempo livre planejado)
select
  te.id as source_id,
  'time_entry'::text as source_type,
  te.user_id,
  te.title,
  coalesce(tc.name, case when te.entry_type = 'planned_free' then 'Tempo Livre' else 'Outros' end) as category_name,
  coalesce(tc.group_type, case when te.entry_type = 'planned_free' then 'free_time' else 'other' end) as category_group,
  coalesce(tc.color, '#34D399') as color,
  te.entry_date,
  te.start_time,
  te.end_time,
  te.planned_minutes,
  te.actual_minutes,
  'completed'::text as status,
  (te.entry_type = 'planned_free') as is_planned_free
from public.time_entries te
left join public.task_categories tc on tc.id = te.category_id
where te.deleted_at is null;

-- ============================================================================
-- 11. ROW LEVEL SECURITY (RLS) ESTRITA EM 100% DAS TABELAS PRIVADAS
-- ============================================================================

-- Profiles (chave é id = auth.uid())
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated
  using ((select auth.uid()) = id);

-- Demais 21 tabelas privadas (todas com user_id = auth.uid())
do $$
declare
  tbl text;
  user_tables text[] := array[
    'user_devices',
    'productivity_settings',
    'task_categories',
    'tasks',
    'task_occurrences',
    'task_reminders',
    'task_history',
    'calendar_events',
    'subjects',
    'study_topics',
    'study_cycles',
    'study_cycle_subjects',
    'study_sessions',
    'study_session_pauses',
    'study_goals',
    'productivity_goals',
    'time_entries',
    'notifications',
    'notification_preferences',
    'push_subscriptions',
    'weekly_reports'
  ];
begin
  foreach tbl in array user_tables loop
    execute format('alter table public.%I enable row level security', tbl);

    execute format('drop policy if exists %I on public.%I', tbl || '_select_own', tbl);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      tbl || '_select_own',
      tbl
    );

    execute format('drop policy if exists %I on public.%I', tbl || '_insert_own', tbl);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      tbl || '_insert_own',
      tbl
    );

    execute format('drop policy if exists %I on public.%I', tbl || '_update_own', tbl);
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      tbl || '_update_own',
      tbl
    );

    execute format('drop policy if exists %I on public.%I', tbl || '_delete_own', tbl);
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      tbl || '_delete_own',
      tbl
    );
  end loop;
end $$;

-- Garantir permissões explícitas na Data API para role authenticated (nunca anon em dados privados)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.v_unified_timeline to authenticated;
revoke all on all tables in schema public from anon;
revoke all on public.v_unified_timeline from anon;

-- ============================================================================
-- 12. STORAGE BUCKET PARA AVATARES DE PERFIL
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists "avatars_select_public" on storage.objects;
create policy "avatars_select_public" on storage.objects
  for select to public
  using (bucket_id = 'avatars');

drop policy if exists "avatars_insert_own" on storage.objects;
create policy "avatars_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ============================================================================
-- 13. SUPABASE REALTIME — SINCRONIZAÇÃO INSTANTÂNEA ENTRE DISPOSITIVOS
-- ============================================================================

do $$
declare
  tbl text;
  rt_tables text[] := array[
    'profiles',
    'user_devices',
    'productivity_settings',
    'task_categories',
    'tasks',
    'task_occurrences',
    'calendar_events',
    'subjects',
    'study_topics',
    'study_cycles',
    'study_cycle_subjects',
    'study_sessions',
    'study_session_pauses',
    'study_goals',
    'productivity_goals',
    'time_entries',
    'notifications',
    'notification_preferences',
    'weekly_reports'
  ];
begin
  foreach tbl in array rt_tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
