/** MINE+ uses Japan calendar days independently of the server/viewer's timezone. */
const TOKYO_ZONE = "Asia/Tokyo";
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TOKYO_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const dateFormatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: TOKYO_ZONE, month: "short", day: "numeric", weekday: "short",
});
const timeFormatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: TOKYO_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export type EventDates = {
  start_at?: string | null;
  end_at?: string | null;
};

export function parseEventDate(value?: string | null): Date | null {
  if (!value) return null;
  let normalized = value.trim().replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) normalized += "T00:00:00";
  if (/[+-]\d{2}$/.test(normalized)) normalized += ":00";
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)) normalized += "+09:00";
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function tokyoDayKey(date: Date): string {
  const parts = Object.fromEntries(dayFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Calendar cells are floating (local) dates, not event timestamps. */
export function calendarDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function calendarDateFromKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function eventDayRange(event: EventDates): { start: string; end: string } | null {
  const startDate = parseEventDate(event.start_at);
  if (!startDate) return null;
  const endDate = parseEventDate(event.end_at);
  const start = tokyoDayKey(startDate);
  const end = endDate ? tokyoDayKey(endDate) : start;
  // A missing/invalid/reversed end date must not hide a valid start date.
  return { start, end: end >= start ? end : start };
}

export function eventOccursOn(event: EventDates, dayKey: string): boolean {
  const range = eventDayRange(event);
  return range !== null && range.start <= dayKey && dayKey <= range.end;
}

export function isUpcomingOrOngoing(event: EventDates, todayKey: string): boolean {
  const range = eventDayRange(event);
  // Retain undated events in the timeline, as before.
  return range === null || range.end >= todayKey;
}

export function formatCalendarEventTime(event: EventDates): string {
  const range = eventDayRange(event);
  if (range && range.start !== range.end) return "期間開催・詳細参照";
  const date = parseEventDate(event.start_at);
  if (!date) return "未定";
  const time = timeFormatter.format(date);
  return time === "00:00" ? "時間未定" : time;
}

export function formatTimelineEventDate(event: EventDates): string {
  const startDate = parseEventDate(event.start_at);
  if (!startDate) return "未定";
  const range = eventDayRange(event);
  const endDate = parseEventDate(event.end_at);
  if (range && range.start !== range.end && endDate) {
    // Include years if an event crosses into a different calendar year.
    const crossYear = range.start.slice(0, 4) !== range.end.slice(0, 4);
    const formatter = crossYear ? new Intl.DateTimeFormat("ja-JP", {
      timeZone: TOKYO_ZONE, year: "numeric", month: "short", day: "numeric", weekday: "short",
    }) : dateFormatter;
    return `${formatter.format(startDate)} 〜 ${formatter.format(endDate)}`;
  }
  const time = timeFormatter.format(startDate);
  return `${dateFormatter.format(startDate)}${time === "00:00" ? "" : " " + time}`;
}
