// Dates and times, in the browser's own locale and time zone.

const TIME = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const TIME_WITH_SECONDS = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const DATE_AND_TIME = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** A time of day, such as "14:05". */
export function formatTime(epochMilliseconds: number): string {
  return TIME.format(epochMilliseconds);
}

/** A time of day with seconds, such as "14:05:09". */
export function formatTimeWithSeconds(epochMilliseconds: number): string {
  return TIME_WITH_SECONDS.format(epochMilliseconds);
}

/** An ISO 8601 date and time from the API, such as "10 Nov 2026, 14:05". */
export function formatDateAndTime(iso: string): string {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? "an unknown time" : DATE_AND_TIME.format(time);
}
