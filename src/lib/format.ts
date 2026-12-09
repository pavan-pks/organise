const DEFAULT_TIME_ZONE = "Asia/Kolkata";

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function formatINR(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0;
  return inrFormatter.format(safeAmount);
}

function parseDateInput(value: Date | string): Date | null {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
}

function getDateKeyInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

export function formatShortDate(
  value: Date | string,
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const date = parseDateInput(value);
  if (!date) {
    return "Invalid date";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

function formatTime24(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date);
}

export function formatTimeRange(
  start: Date | string,
  end: Date | string,
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const startDate = parseDateInput(start);
  const endDate = parseDateInput(end);
  if (!startDate || !endDate) {
    return "Invalid time range";
  }

  return `${formatTime24(startDate, timeZone)} – ${formatTime24(endDate, timeZone)}`;
}

export function formatEventWindow(
  start: Date | string,
  end: Date | string,
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const startDate = parseDateInput(start);
  const endDate = parseDateInput(end);
  if (!startDate || !endDate) {
    return "Invalid event window";
  }

  const startDay = getDateKeyInTimeZone(startDate, timeZone);
  const endDay = getDateKeyInTimeZone(endDate, timeZone);

  if (startDay === endDay) {
    return `${formatShortDate(startDate, timeZone)}, ${formatTimeRange(startDate, endDate, timeZone)}`;
  }

  return `${formatShortDate(startDate, timeZone)}, ${formatTime24(startDate, timeZone)} – ${formatShortDate(endDate, timeZone)}, ${formatTime24(endDate, timeZone)}`;
}
