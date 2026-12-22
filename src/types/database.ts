export type ThemeMode = 'dark' | 'light' | 'system';
export type TimeFormat = '24h' | '12h';
export type DeviceType = 'desktop' | 'mobile' | 'tablet';

export type CategoryGroupType =
  | 'work'
  | 'study'
  | 'health'
  | 'personal'
  | 'appointment'
  | 'project'
  | 'free_time'
  | 'other';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'postponed' | 'cancelled';
export type TaskHistoryAction =
  | 'created'
  | 'updated'
  | 'completed'
  | 'postponed'
  | 'rescheduled'
  | 'cancelled'
  | 'deleted'
  | 'restored';

export type RecurrenceFrequency =
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'yearly'
  | 'custom';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  daysOfWeek?: number[]; // 0=Dom ... 6=Sáb
  dayOfMonth?: number;
  exceptionDates?: string[]; // YYYY-MM-DD
}

export type CalendarEventType = 'appointment' | 'planned_free' | 'reminder';

export type SubjectStatus = 'active' | 'paused' | 'archived';
export type TopicStatus = 'not_started' | 'in_progress' | 'completed' | 'review';
export type StudyActivityType =
  | 'theory'
  | 'reading'
  | 'exercises'
  | 'review'
  | 'mock_exam'
  | 'video'
  | 'other';
export type StudySessionMode = 'stopwatch' | 'pomodoro' | 'manual';
export type StudySessionStatus = 'running' | 'paused' | 'completed' | 'cancelled';

export type CycleStatus = 'active' | 'paused' | 'completed' | 'archived';

export type StudyGoalType =
  | 'daily_hours'
  | 'weekly_hours'
  | 'monthly_hours'
  | 'subject_hours'
  | 'study_days'
  | 'streak_days';

export type ProductivityGoalType =
  | 'daily_tasks'
  | 'weekly_tasks'
  | 'monthly_tasks'
  | 'completion_rate';

export type GoalStatus = 'active' | 'achieved' | 'missed' | 'superseded';

export type NotificationType =
  | 'task_upcoming'
  | 'task_overdue'
  | 'task_pending'
  | 'study_goal_warning'
  | 'goal_achieved'
  | 'weekly_report'
  | 'system';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  timezone: string;
  time_format: TimeFormat;
  theme: ThemeMode;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserDevice {
  id: string;
  user_id: string;
  device_fingerprint: string;
  device_name: string;
  browser: string | null;
  os: string | null;
  device_type: DeviceType;
  last_seen_at: string;
  is_revoked: boolean;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductivitySettings {
  id: string;
  user_id: string;
  pomodoro_focus_minutes: number;
  pomodoro_short_break_minutes: number;
  pomodoro_long_break_minutes: number;
  pomodoro_cycles_before_long: number;
  day_start_hour: number;
  day_end_hour: number;
  default_daily_study_minutes: number;
  default_weekly_study_minutes: number;
  default_daily_tasks_goal: number;
  week_starts_on: number;
  created_at: string;
  updated_at: string;
}

export interface TaskCategory {
  id: string;
  user_id: string;
  name: string;
  color: string;
  icon: string;
  group_type: CategoryGroupType;
  is_system: boolean;
  sort_order: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  category_id: string | null;
  title: string;
  description: string | null;
  notes: string | null;
  scheduled_date: string | null;
  start_time: string | null;
  end_time: string | null;
  estimated_minutes: number | null;
  actual_minutes: number | null;
  priority: TaskPriority;
  status: TaskStatus;
  completed_at: string | null;
  postpone_reason: string | null;
  is_recurring: boolean;
  recurrence_rule: RecurrenceRule | null;
  recurrence_start_date: string | null;
  recurrence_end_date: string | null;
  reminder_minutes_before: number | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskOccurrence {
  id: string;
  user_id: string;
  task_id: string;
  occurrence_date: string;
  start_time: string | null;
  end_time: string | null;
  estimated_minutes: number | null;
  actual_minutes: number | null;
  status: TaskStatus;
  is_exception: boolean;
  postpone_reason: string | null;
  notes: string | null;
  completed_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskReminder {
  id: string;
  user_id: string;
  task_id: string;
  occurrence_id: string | null;
  remind_at: string;
  minutes_before: number;
  channels: string[];
  sent_at: string | null;
  dismissed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskHistory {
  id: string;
  user_id: string;
  task_id: string | null;
  occurrence_id: string | null;
  task_title: string;
  action: TaskHistoryAction;
  previous_status: string | null;
  new_status: string | null;
  reason: string | null;
  snapshot: Record<string, unknown>;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  user_id: string;
  category_id: string | null;
  task_id: string | null;
  title: string;
  description: string | null;
  event_type: CalendarEventType;
  event_date: string;
  start_time: string;
  end_time: string;
  planned_minutes: number;
  actual_minutes: number | null;
  status: TaskStatus;
  color: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Subject {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  color: string;
  weekly_goal_minutes: number;
  monthly_goal_minutes: number;
  status: SubjectStatus;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudyTopic {
  id: string;
  user_id: string;
  subject_id: string;
  name: string;
  description: string | null;
  status: TopicStatus;
  sort_order: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RebalanceHistoryEntry {
  at: string;
  from_subject_id: string;
  from_subject_name: string;
  redistributed_minutes: number;
  targets: Array<{ subject_id: string; subject_name: string; added_minutes: number }>;
  note?: string;
}

export interface StudyCycle {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  start_date: string;
  end_date: string | null;
  weekly_goal_minutes: number;
  monthly_goal_minutes: number;
  status: CycleStatus;
  current_position: number;
  cycle_round: number;
  rebalance_history: RebalanceHistoryEntry[];
  created_at: string;
  updated_at: string;
}

export interface StudyCycleSubject {
  id: string;
  user_id: string;
  cycle_id: string;
  subject_id: string;
  sort_order: number;
  priority: number;
  target_minutes: number;
  completed_minutes: number;
  carried_over_minutes: number;
  last_studied_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudySession {
  id: string;
  user_id: string;
  subject_id: string;
  topic_id: string | null;
  cycle_id: string | null;
  cycle_subject_id: string | null;
  session_date: string;
  started_at: string;
  ended_at: string | null;
  planned_minutes: number | null;
  net_seconds: number;
  paused_seconds: number;
  activity_type: StudyActivityType;
  mode: StudySessionMode;
  pomodoro_cycles_completed: number;
  status: StudySessionStatus;
  notes: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudySessionPause {
  id: string;
  user_id: string;
  session_id: string;
  paused_at: string;
  resumed_at: string | null;
  duration_seconds: number;
  created_at: string;
}

export interface StudyGoal {
  id: string;
  user_id: string;
  subject_id: string | null;
  title: string;
  goal_type: StudyGoalType;
  target_value: number;
  period_start: string;
  period_end: string | null;
  status: GoalStatus;
  achieved_at: string | null;
  previous_goal_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductivityGoal {
  id: string;
  user_id: string;
  category_id: string | null;
  title: string;
  goal_type: ProductivityGoalType;
  target_value: number;
  period_start: string;
  period_end: string | null;
  status: GoalStatus;
  achieved_at: string | null;
  previous_goal_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimeEntry {
  id: string;
  user_id: string;
  category_id: string | null;
  task_id: string | null;
  title: string;
  entry_date: string;
  start_time: string;
  end_time: string;
  planned_minutes: number;
  actual_minutes: number;
  entry_type: 'activity' | 'planned_free';
  notes: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  dedupe_key: string | null;
  read_at: string | null;
  scheduled_for: string | null;
  created_at: string;
}

export interface NotificationPreferences {
  id: string;
  user_id: string;
  in_app_enabled: boolean;
  browser_enabled: boolean;
  email_enabled: boolean;
  push_enabled: boolean;
  daily_summary_email: boolean;
  weekly_summary_email: boolean;
  daily_summary_time: string;
  weekly_summary_day: number;
  default_reminder_minutes: number;
  active_weekdays: number[];
  alert_task_overdue: boolean;
  alert_task_pending: boolean;
  alert_study_goal: boolean;
  alert_goal_achieved: boolean;
  created_at: string;
  updated_at: string;
}

export interface PushSubscriptionRecord {
  id: string;
  user_id: string;
  device_id: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  updated_at: string;
}

export interface WeeklyReportMetrics {
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  overdueTasks: number;
  postponedTasks: number;
  completionRate: number;
  plannedMinutes: number;
  actualMinutes: number;
  studyMinutes: number;
  studyBySubject: Array<{ subjectId: string; subjectName: string; color: string; minutes: number }>;
  timeByCategory: Array<{ group: string; label: string; minutes: number }>;
  goalsAchieved: number;
  goalsMissed: number;
  dailyAverageScore: number;
  bestDay: { date: string; weekday: string; score: number } | null;
}

export interface WeeklyReportComparison {
  studyMinutesDelta: number;
  studyMinutesPct: number | null;
  completedTasksDelta: number;
  completionRateDelta: number;
  goalsAchievedDelta: number;
  categoryDeltas: Array<{ group: string; label: string; deltaMinutes: number }>;
}

export interface WeeklyReportNextPlan {
  weeklyStudyTargetHours?: number;
  priorityNotes?: string;
  rescheduledTaskIds?: string[];
  newObjectives?: string[];
}

export interface WeeklyReport {
  id: string;
  user_id: string;
  week_start_date: string;
  week_end_date: string;
  metrics: WeeklyReportMetrics;
  comparison: WeeklyReportComparison;
  insights: string[];
  next_week_plan: WeeklyReportNextPlan;
  email_sent_at: string | null;
  generated_at: string;
  created_at: string;
  updated_at: string;
}

export interface UnifiedTimelineEntry {
  source_id: string;
  source_type: 'task' | 'task_occurrence' | 'calendar_event' | 'study_session' | 'time_entry';
  user_id: string;
  title: string;
  category_name: string;
  category_group: CategoryGroupType;
  color: string;
  entry_date: string;
  start_time: string | null;
  end_time: string | null;
  planned_minutes: number;
  actual_minutes: number;
  status: TaskStatus;
  is_planned_free: boolean;
}
