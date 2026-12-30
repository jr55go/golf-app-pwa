const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isDateString(value) {
  return typeof value === "string" && DATE_RE.test(value);
}

export function isTimeString(value) {
  return typeof value === "string" && TIME_RE.test(value);
}

export function zonedParts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: parts.weekday,
  };
}

export function dateInZone(date, timeZone) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function timeInZone(date, timeZone) {
  const p = zonedParts(date, timeZone);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function weekdayInZone(dateStr, timeZone) {
  const noon = zonedLocalToUtc(dateStr, "12:00", timeZone);
  const wd = zonedParts(noon, timeZone).weekday;
  return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[wd];
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

export function compareDates(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function eachDate(from, toInclusive) {
  const out = [];
  let cur = from;
  while (compareDates(cur, toInclusive) <= 0) {
    out.push(cur);
    cur = addDays(cur, 1);
  }
  return out;
}

export function weekStartMonday(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const day = utc.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  return addDays(dateStr, -diff);
}

export function zonedLocalToUtc(dateStr, timeStr, timeZone) {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const [h, mi] = timeStr.split(":").map(Number);
  let utc = Date.UTC(y, mo - 1, d, h, mi, 0);
  for (let i = 0; i < 4; i += 1) {
    const p = zonedParts(new Date(utc), timeZone);
    const asIf = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const desired = Date.UTC(y, mo - 1, d, h, mi, 0);
    utc += desired - asIf;
  }
  return new Date(utc);
}

export function endOfZonedDay(dateStr, timeZone) {
  return zonedLocalToUtc(addDays(dateStr, 1), "00:00", timeZone);
}

export function minutesBetween(startIso, endDate) {
  const ms = endDate.getTime() - new Date(startIso).getTime();
  return Math.max(0, Math.floor(ms / 1000));
}

export function isValidTimeZone(tz) {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}
