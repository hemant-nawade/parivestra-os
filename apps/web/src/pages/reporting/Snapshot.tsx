import PageTitle from '@/core/PageTitle';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';
import { todayIST } from '@/lib/dates';
import { fetchDashClients, fetchDashDaily, fetchDashVendors, type DashClient, type DashDay, type DashVendor } from '@/lib/reporting';

/**
 * Dashboard as boxes + charts (Krishna sir, 16 Dec): client se kitna aaya, vendors ko kitna gaya, hamare paas kitna.
 * Every number is summed from the same rows as Reports → View CSV, so they always match.
 */

type Period = 'yesterday' | 'week' | 'month';
const PERIODS: Record<Period, string> = { yesterday: 'Yesterday', week: 'Last 7 days', month: 'This month' };
const PREV: Record<Period, string> = { yesterday: 'vs day before', week: 'vs previous 7 days', month: 'vs same days last month' };

// Chart series (validated categorical slots 1 and 2, light / dark)
const C_VENDOR = 'fill-[#257de0] dark:fill-[#338ced]';
const C_OURS = 'fill-[#f47230] dark:fill-[#e76624]';
const BG_VENDOR = 'bg-[#257de0] dark:bg-[#338ced]';
const BG_OURS = 'bg-[#f47230] dark:bg-[#e76624]';

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const short = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const money = (n: number) => (Math.abs(n) >= 100000 ? `₹${(n / 100000).toFixed(2)} L` : inr(n));
const count = (n: number) => Math.round(n).toLocaleString('en-IN');
const name = (c: DashClient) => `${c.client_name}${c.sub_account ? ` · ${c.sub_account}` : ''}`;

interface Totals { gross: number; passed: number; ours: number; orders: number }
const zero = (): Totals => ({ gross: 0, passed: 0, ours: 0, orders: 0 });
const add = (t: Totals, r: DashDay) => { t.gross += r.gross; t.passed += r.passed; t.ours += r.ours; t.orders += r.orders; return t; };

/** [from, to] date windows (inclusive) for a period and the one it is compared with. */
function windows(p: Period, today: string) {
  const y = addDays(today, -1);
  if (p === 'yesterday') return { now: [y, y], prev: [addDays(y, -1), addDays(y, -1)] };
  if (p === 'week') return { now: [addDays(today, -6), today], prev: [addDays(today, -13), addDays(today, -7)] };
  const m0 = `${today.slice(0, 8)}01`;
  return { now: [m0, today], prev: [addMonths(m0, -1), addMonths(today, -1)] };
}
const inWin = (d: string, [a, b]: string[]) => d >= a && d <= b;

function Change({ now, before, label }: { now: number; before: number; label: string }) {
  if (!(before > 0)) return <span className="text-muted">{now > 0 ? 'nothing to compare yet' : '—'}</span>;
  const x = (now - before) / before;
  return <span className={x >= 0 ? 'text-ok' : 'text-bad'}>{x >= 0 ? '▲' : '▼'} {Math.abs(x * 100).toFixed(0)}% <span className="font-medium text-muted">{label}</span></span>;
}

function BigBox({ title, hint, value, sub, change, swatch }: { title: string; hint: string; value: number; sub: string; change: React.ReactNode; swatch?: string }) {
  return (
    <div className="min-w-[220px] flex-1 rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(11,22,40,0.04)]">
      <div className="flex items-center gap-2 text-[13.5px] font-semibold text-ink2">
        {swatch && <span className={clsx('h-3 w-3 rounded-[3px]', swatch)} />}{title}
      </div>
      <div className="text-[12px] text-muted">{hint}</div>
      <div className="mt-2 text-[32px] font-bold leading-none tracking-tight tabular-nums">{money(value)}</div>
      <div className="mt-2 text-[12.5px] text-ink2">{sub}</div>
      <div className="mt-1 text-[12.5px] font-semibold">{change}</div>
    </div>
  );
}

/** Stacked daily bars: to vendors (bottom) + we keep (top) = from clients. */
function DailyChart({ days }: { days: { date: string; t: Totals }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 900, H = 220, L = 56, B = 26, T = 10;
  const max = Math.max(1, ...days.map((d) => d.t.gross));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const ticks = [0, top / 2, top];
  const bw = (W - L) / days.length;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const h = hover != null ? days[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[240px] w-full" role="img" aria-label="Commission per day">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth={1} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px]">{t >= 100000 ? `₹${(t / 100000).toFixed(1)}L` : t >= 1000 ? `₹${(t / 1000).toFixed(0)}k` : `₹${t}`}</text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = L + i * bw + bw * 0.18, w = bw * 0.64;
          const yv = y(d.t.passed), yo = y(d.t.passed + d.t.ours);
          const gap = d.t.passed > 0 && d.t.ours > 0 ? 2 : 0;
          return (
            <g key={d.date} opacity={hover == null || hover === i ? 1 : 0.45}>
              {d.t.passed > 0 && <rect x={x} y={yv} width={w} height={Math.max(0, y(0) - yv)} rx={d.t.ours > 0 ? 0 : 3} className={C_VENDOR} />}
              {d.t.ours > 0 && <rect x={x} y={yo} width={w} height={Math.max(0, yv - yo - gap)} rx={3} className={C_OURS} />}
              {(i % Math.ceil(days.length / 8) === 0) && (
                <text x={x + w / 2} y={H - 8} textAnchor="middle" className="fill-muted text-[11px]">{short(d.date)}</text>
              )}
              <rect x={L + i * bw} y={0} width={bw} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
            </g>
          );
        })}
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-0 z-10 rounded-xl border border-line bg-surface px-3 py-2 text-[12.5px] shadow-lg"
          style={{ left: `${Math.min(80, ((L + (hover! + 0.5) * bw) / W) * 100)}%` }}>
          <div className="font-semibold">{short(h.date)}</div>
          <div className="tabular-nums">From clients: <b>{inr(h.t.gross)}</b></div>
          <div className="flex items-center gap-1.5 tabular-nums"><span className={clsx('h-2.5 w-2.5 rounded-sm', BG_VENDOR)} />To vendors: {inr(h.t.passed)}</div>
          <div className="flex items-center gap-1.5 tabular-nums"><span className={clsx('h-2.5 w-2.5 rounded-sm', BG_OURS)} />We keep: {inr(h.t.ours)}</div>
          <div className="text-muted">{count(h.t.orders)} orders / events</div>
        </div>
      )}
    </div>
  );
}

function Spark({ vals }: { vals: number[] }) {
  const max = Math.max(1, ...vals);
  return (
    <div className="flex h-9 items-end gap-[2px]" aria-hidden>
      {vals.map((v, i) => <div key={i} className={clsx('flex-1 rounded-t-[2px]', v > 0 ? 'bg-navy/25' : 'bg-line')} style={{ height: `${Math.max(6, (v / max) * 100)}%` }} />)}
    </div>
  );
}

function Feed({ c, today }: { c: DashClient; today: string }) {
  if (!c.data_till) return <span className="text-muted">No data yet</span>;
  const late = Math.round((Date.parse(today) - Date.parse(c.data_till)) / 86400000);
  return <span className={clsx(late <= 1 ? 'text-ok' : late <= 3 ? 'text-warn' : 'text-bad', 'font-medium')}>Data till {short(c.data_till)}{late > 1 ? ` · ${late} days late` : ''}</span>;
}

function ClientCard({ c, t, spark, perDay, prevGross, period, today }: { c: DashClient; t: Totals; spark: number[]; perDay: number; prevGross: number; period: Period; today: string }) {
  return (
    <Link to={`/reporting/${c.stream_id}`} className={clsx('block rounded-2xl border border-line bg-surface p-4 transition hover:border-accent', !c.live && t.gross === 0 && 'opacity-60')}>
      <div className="flex items-start gap-2">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold">{name(c)}</div>
          <div className="text-[11.5px] text-muted">{c.is_appsflyer ? 'AppsFlyer' : `Sheet · Type ${c.pipeline_type}`} · {c.vendors} vendor{c.vendors === 1 ? '' : 's'}{!c.live && ' · off'}</div>
        </div>
        <div className="ml-auto text-right text-[12px] font-semibold"><Change now={t.gross} before={prevGross} label="" /></div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {[['From client', t.gross, ''], ['To vendors', t.passed, BG_VENDOR], ['We keep', t.ours, BG_OURS]].map(([l, v, sw]) => (
          <div key={l as string} className="rounded-xl bg-soft px-2.5 py-2">
            <div className="flex items-center gap-1 text-[11px] font-medium text-ink2">{sw && <span className={clsx('h-2 w-2 rounded-sm', sw as string)} />}{l as string}</div>
            <div className="mt-0.5 text-[16px] font-bold tabular-nums">{money(v as number)}</div>
          </div>
        ))}
      </div>
      <div className="mt-3"><Spark vals={spark} /><div className="mt-0.5 text-[10.5px] text-muted">From client, last 14 days</div></div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink2">
        <span>{count(t.orders)} {c.is_appsflyer ? 'events' : 'orders'} ({PERIODS[period].toLowerCase()})</span>
        <span>Per day: <b className="tabular-nums">{inr(perDay)}</b></span>
        <Feed c={c} today={today} />
      </div>
    </Link>
  );
}

function VendorCard({ v, period }: { v: DashVendor; period: Period }) {
  const val = period === 'yesterday' ? v.passed_yesterday : period === 'week' ? v.passed_week : v.passed_month;
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="text-[15px] font-semibold">{v.vendor}</div>
      <div className="text-[11.5px] text-muted">{v.accounts} account{v.accounts === 1 ? '' : 's'}</div>
      <div className="mt-2 flex items-center gap-1.5 text-[11.5px] font-medium text-ink2"><span className={clsx('h-2 w-2 rounded-sm', BG_VENDOR)} />We pay them ({PERIODS[period].toLowerCase()})</div>
      <div className="text-[24px] font-bold tabular-nums">{money(val)}</div>
      <div className="mt-1 text-[12px] text-ink2">This month {money(v.passed_month)} · {count(v.orders_month)} orders / events</div>
      <div className="mt-1 line-clamp-2 text-[12px] text-muted">{v.account_names}</div>
      {v.pct_missing && <div className="mt-1 text-[12px] font-semibold text-warn">% not set on some accounts</div>}
    </div>
  );
}

export default function Snapshot() {
  const clients = useQuery(fetchDashClients);
  const daily = useQuery(fetchDashDaily);
  const vendors = useQuery(fetchDashVendors);
  const [period, setPeriod] = useState<Period>('month');
  const [tab, setTab] = useState<'clients' | 'vendors'>('clients');
  const today = todayIST();

  const calc = useMemo(() => {
    const rows = daily.data ?? [];
    const w = windows(period, today);
    const all = { now: zero(), prev: zero() };
    const by = new Map<string, { now: Totals; prev: Totals; month: Totals }>();
    const m0 = `${today.slice(0, 8)}01`;
    const perDate = new Map<string, Totals>();
    for (const r of rows) {
      const s = by.get(r.stream_id) ?? { now: zero(), prev: zero(), month: zero() };
      if (inWin(r.row_date, w.now)) { add(all.now, r); add(s.now, r); }
      if (inWin(r.row_date, w.prev)) { add(all.prev, r); add(s.prev, r); }
      if (r.row_date >= m0) add(s.month, r);
      by.set(r.stream_id, s);
      perDate.set(r.row_date, add(perDate.get(r.row_date) ?? zero(), r));
    }
    const chart = Array.from({ length: 30 }, (_, i) => { const d = addDays(today, i - 30); return { date: d, t: perDate.get(d) ?? zero() }; });
    return { all, by, chart, rows };
  }, [daily.data, period, today]);

  const list = [...(clients.data ?? [])].sort((a, b) => (calc.by.get(b.stream_id)?.now.gross ?? 0) - (calc.by.get(a.stream_id)?.now.gross ?? 0) || Number(b.live) - Number(a.live));
  const { now, prev } = calc.all;
  const withData = new Set(calc.rows.map((r) => r.stream_id));
  const keepPct = now.gross > 0 ? (now.ours / now.gross) * 100 : 0;
  const err = clients.error ?? daily.error ?? vendors.error;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/reporting" />
      {err != null && <ErrorBox error={err} />}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-line bg-surface p-1">
          {(Object.keys(PERIODS) as Period[]).map((k) => (
            <button key={k} onClick={() => setPeriod(k)}
              className={clsx('rounded-lg px-4 py-1.5 text-[14px] font-semibold', period === k ? 'bg-accent text-white' : 'text-ink2')}>{PERIODS[k]}</button>
          ))}
        </div>
        <span className="text-[12.5px] text-muted">{(() => { const w = windows(period, today).now; return w[0] === w[1] ? short(w[0]) : `${short(w[0])} – ${short(w[1])}`; })()}</span>
      </div>

      {/* The three numbers */}
      <div className="flex flex-wrap gap-3">
        <BigBox title="From clients" hint="Client se kitna aaya (our share of their commission)" value={now.gross}
          sub={`${count(now.orders)} orders / events`} change={<Change now={now.gross} before={prev.gross} label={PREV[period]} />} />
        <BigBox title="To vendors" hint="Vendors ko kitna gaya" value={now.passed} swatch={BG_VENDOR}
          sub={now.gross > 0 ? `${(100 - keepPct).toFixed(0)}% of client money` : '—'} change={<Change now={now.passed} before={prev.passed} label={PREV[period]} />} />
        <BigBox title="We keep" hint="Hamare paas kitna bacha" value={now.ours} swatch={BG_OURS}
          sub={now.gross > 0 ? `${keepPct.toFixed(0)}% of client money` : '—'} change={<Change now={now.ours} before={prev.ours} label={PREV[period]} />} />
      </div>
      {now.gross > 0 && (
        <div className="flex h-3 overflow-hidden rounded-full bg-line" title="From clients = to vendors + we keep">
          <div className={BG_VENDOR} style={{ width: `${100 - keepPct}%` }} />
          <div className={clsx(BG_OURS, 'border-l-2 border-surface')} style={{ width: `${keepPct}%` }} />
        </div>
      )}

      <Card title="Every day, last 30 days" right={
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5"><span className={clsx('h-2.5 w-2.5 rounded-sm', BG_VENDOR)} />To vendors</span>
          <span className="flex items-center gap-1.5"><span className={clsx('h-2.5 w-2.5 rounded-sm', BG_OURS)} />We keep</span>
          <span>full bar = from clients</span>
        </span>}>
        {daily.loading ? <Empty>Loading…</Empty> : calc.rows.length === 0 ? <Empty>No data yet. Numbers show here after the runner brings data in.</Empty> : <DailyChart days={calc.chart} />}
      </Card>

      <div className="flex rounded-xl border border-line bg-surface p-1 self-start">
        {(['clients', 'vendors'] as const).map((k) => (
          <button key={k} onClick={() => setTab(k)}
            className={clsx('rounded-lg px-4 py-1.5 text-[14px] font-semibold', tab === k ? 'bg-accent text-white' : 'text-ink2')}>
            {k === 'clients' ? `Clients (${list.length})` : `Vendors (${vendors.data?.length ?? 0})`}
          </button>
        ))}
      </div>

      {tab === 'clients' ? (
        clients.loading ? <Empty>Loading…</Empty> : list.length === 0 ? <Empty>No accounts you can see yet.</Empty> : (
          <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {list.filter((c) => withData.has(c.stream_id)).map((c) => {
              const s = calc.by.get(c.stream_id) ?? { now: zero(), prev: zero(), month: zero() };
              const spark = Array.from({ length: 14 }, (_, i) => { const d = addDays(today, i - 14); return calc.rows.filter((r) => r.stream_id === c.stream_id && r.row_date === d).reduce((a, r) => a + r.gross, 0); });
              return <ClientCard key={c.stream_id} c={c} t={s.now} prevGross={s.prev.gross} spark={spark} perDay={c.gross_per_day} period={period} today={today} />;
            })}
          </div>
          {list.some((c) => !withData.has(c.stream_id)) && (
            <div className="rounded-2xl border border-dashed border-line p-4 text-[13px] text-ink2">
              <span className="font-semibold">No data yet: </span>
              {list.filter((c) => !withData.has(c.stream_id)).map((c, i) => (
                <span key={c.stream_id}>{i > 0 && ', '}<Link to={`/reporting/${c.stream_id}`} className="hover:text-accent">{name(c)}</Link>{!c.live && <span className="text-muted"> (off)</span>}</span>
              ))}
              <div className="mt-1 text-[12px] text-muted">These show up as boxes once the runner brings in their first numbers. Switch them on in Setup.</div>
            </div>
          )}
          </>
        )
      ) : (
        vendors.loading ? <Empty>Loading…</Empty> : (vendors.data ?? []).length === 0 ? <Empty>No vendors yet.</Empty> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[...(vendors.data ?? [])].sort((a, b) => (period === 'yesterday' ? b.passed_yesterday - a.passed_yesterday : period === 'week' ? b.passed_week - a.passed_week : b.passed_month - a.passed_month))
              .map((v) => <VendorCard key={v.vendor_key} v={v} period={period} />)}
          </div>
        )
      )}

      <p className="text-[12px] text-muted">
        All numbers are added up from the same rows as <Link to="/reporting/reports" className="text-accent">Reports → View CSV</Link>, so they match.
        From clients = to vendors + we keep. Per day = this month ÷ working days so far (Mon–Sat, minus holidays). Small bars on each card = last 14 days.
        Switch accounts on or off, or change vendors and %, on <Link to="/reporting/setup" className="text-accent">Setup</Link>.
      </p>
    </div>
  );
}
