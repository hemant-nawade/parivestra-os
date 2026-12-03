/** Indian grouping, no decimals: 1842000 -> ₹ 18,42,000 */
export function inr(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const sign = n < 0 ? '-' : '';
  const s = Math.round(Math.abs(n)).toString();
  if (s.length <= 3) return `${sign}₹ ${s}`;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${sign}₹ ${rest},${last3}`;
}

export function pct(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined) return '—';
  return `${(n * 100).toFixed(digits)}%`;
}

/** Shows an expected or actual value the way its metric kind should read. */
export function metricValue(
  kind: 'numeric' | 'ratio' | 'boolean' | 'categorical',
  value: number | null,
  label: string | null
): string {
  if (kind === 'categorical') return label ?? '—';
  if (value === null) return '—';
  if (kind === 'ratio') return pct(value);
  if (kind === 'boolean') return value === 1 ? 'Yes' : 'No';
  return value.toLocaleString('en-IN');
}

export function sinceLabel(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function accuracyTone(a: number): 'ok' | 'warn' | 'bad' {
  if (a >= 0.8) return 'ok';
  if (a >= 0.5) return 'warn';
  return 'bad';
}
