/** Species you've spotted while diving, saved in localStorage. */
const KEY = "freeman-fieldlog";

export interface LogEntry {
  count: number;
  first: number;
}

export function readLog(): Record<string, LogEntry> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) || "{}");
    // anything but a plain object (null, an array, a number) means the saved log is corrupt
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, LogEntry>) : {};
  } catch {
    return {};
  }
}

/** Records a sighting. Returns true the first time a species is ever spotted. */
export function logSighting(id: string): boolean {
  const log = readLog();
  const isNew = !log[id];
  log[id] = { count: (log[id]?.count ?? 0) + 1, first: log[id]?.first ?? Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(log));
  } catch {}
  return isNew;
}
