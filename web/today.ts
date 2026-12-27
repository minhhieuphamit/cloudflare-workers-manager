export type Hourly = {
  start: number;
  end: number;
  rows: { name: string; hour: number; requests: number; errors: number }[];
};
export function today(series: Hourly, day: string) {
  const start = Date.parse(day + 'T00:00:00Z');
  if (series.start > start || series.end < start || series.end >= start + 86400000) return null;
  const scripts = new Map<string, { requests: number; errors: number }>();
  let requests = 0,
    errors = 0;
  for (const row of series.rows) {
    if (row.hour < start || row.hour > series.end) continue;
    const r = Number(row.requests),
      e = Number(row.errors);
    if (!Number.isFinite(r) || !Number.isFinite(e)) return null;
    requests += r;
    errors += e;
    const prev = scripts.get(row.name);
    scripts.set(row.name, { requests: r + (prev?.requests || 0), errors: e + (prev?.errors || 0) });
  }
  return { requests, errors, scripts, unknown: scripts.get('__unknown__')?.requests || 0 };
}
