export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

export const WEEKDAY_NAMES_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

export const WEEKDAY_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

/**
 * Retorna a data atual no fuso especificado (padrão America/Sao_Paulo) no formato YYYY-MM-DD.
 */
export function getTodayISO(timeZone = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Retorna a hora atual no fuso especificado no formato HH:mm (24h).
 */
export function getCurrentTimeHHMM(timeZone = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = (parts.find((p) => p.type === 'hour')?.value ?? '00').padStart(2, '0');
  const min = (parts.find((p) => p.type === 'minute')?.value ?? '00').padStart(2, '0');
  return `${h === '24' ? '00' : h}:${min}`;
}

/**
 * Formata YYYY-MM-DD para DD/MM/AAAA (padrão pt-BR).
 */
export function formatDateBR(dateIso: string | null | undefined): string {
  if (!dateIso) return '—';
  const clean = dateIso.slice(0, 10);
  const [y, m, d] = clean.split('-');
  if (!y || !m || !d) return dateIso;
  return `${d}/${m}/${y}`;
}

/**
 * Formata ISO timestamp para DD/MM/AAAA HH:mm no fuso America/Sao_Paulo.
 */
export function formatDateTimeBR(
  isoString: string | null | undefined,
  timeZone = DEFAULT_TIMEZONE,
): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Normaliza HH:mm:ss para HH:mm.
 */
export function formatTimeShort(timeStr: string | null | undefined): string {
  if (!timeStr) return '—';
  return timeStr.slice(0, 5);
}

/**
 * Converte HH:mm ou HH:mm:ss em minutos desde 00:00.
 */
export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const parts = timeStr.split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
  return parts[0] * 60 + parts[1];
}

/**
 * Converte minutos desde 00:00 para HH:mm.
 */
export function minutesToTimeHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Calcula duração entre dois horários HH:mm.
 */
export function diffMinutesBetweenTimes(start?: string | null, end?: string | null): number | null {
  const s = parseTimeToMinutes(start);
  const e = parseTimeToMinutes(end);
  if (s === null || e === null || e <= s) return null;
  return e - s;
}

/**
 * Formata minutos em formato humano legível (ex: 2h 15min, 45min, 0min).
 */
export function formatMinutesHuman(minutes: number | null | undefined): string {
  const safe = Math.max(0, Math.round(minutes ?? 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}min`;
}

/**
 * Formata segundos para HH:MM:SS (cronômetro).
 */
export function formatSecondsClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Soma/subtrai dias de uma data YYYY-MM-DD (seguro contra DST usando UTC meio-dia).
 */
export function addDaysISO(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const yr = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const da = String(dt.getUTCDate()).padStart(2, '0');
  return `${yr}-${mo}-${da}`;
}

/**
 * Retorna dia da semana (0=Dom..6=Sáb) para uma data YYYY-MM-DD.
 */
export function getDayOfWeekISO(dateIso: string): number {
  const [y, m, d] = dateIso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

/**
 * Retorna início e fim da semana contendo `dateIso` (padrão weekStartsOn = 1 segunda-feira).
 */
export function getWeekBoundsISO(dateIso: string, weekStartsOn = 1): { start: string; end: string } {
  const dow = getDayOfWeekISO(dateIso);
  const diff = (dow - weekStartsOn + 7) % 7;
  const start = addDaysISO(dateIso, -diff);
  const end = addDaysISO(start, 6);
  return { start, end };
}

/**
 * Retorna início e fim do mês contendo `dateIso`.
 */
export function getMonthBoundsISO(dateIso: string): { start: string; end: string } {
  const [y, m] = dateIso.slice(0, 10).split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
  const mo = String(m).padStart(2, '0');
  return {
    start: `${y}-${mo}-01`,
    end: `${y}-${mo}-${String(lastDay).padStart(2, '0')}`,
  };
}

/**
 * Lista todas as datas YYYY-MM-DD inclusivas entre startIso e endIso.
 */
export function listDatesBetween(startIso: string, endIso: string): string[] {
  const result: string[] = [];
  let cursor = startIso;
  let guard = 0;
  while (cursor <= endIso && guard < 400) {
    result.push(cursor);
    cursor = addDaysISO(cursor, 1);
    guard += 1;
  }
  return result;
}

/**
 * Verifica automaticamente se uma tarefa/ocorrência está atrasada com base na data e horário limite.
 */
export function isItemOverdue(
  status: string,
  scheduledDate: string | null | undefined,
  endTime?: string | null,
  timeZone = DEFAULT_TIMEZONE,
): boolean {
  if (!scheduledDate) return false;
  if (status === 'completed' || status === 'cancelled') return false;
  const today = getTodayISO(timeZone);
  if (scheduledDate < today) return true;
  if (scheduledDate === today && endTime) {
    const nowTime = getCurrentTimeHHMM(timeZone);
    return endTime.slice(0, 5) < nowTime;
  }
  return false;
}
