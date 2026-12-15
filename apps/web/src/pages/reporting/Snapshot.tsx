import PageTitle from '@/core/PageTitle';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';
import { fetchDashClients, fetchDashVendors, type DashClient } from '@/lib/reporting';

/** Dashboard: numbers only, like the Business Snapshot / Executive Insights sheet. On/off lives on Setup. */

type Basis = 'gross' | 'ours';
const change = (now: number, before: number) => (before > 0 ? (now - before) / before : null);
const pctTxt = (x: number | null) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(0)}%`);
const lakh = (n: number) => (Math.abs(n) >= 100000 ? `₹${(n / 100000).toFixed(2)} L` : inr(n));
const label = (c: DashClient) => `${c.client_name}${c.sub_account ? ` · ${c.sub_account}` : ''}`;

function daysAgo(iso: string | null) {
  if (!iso) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return Math.round((Date.parse(today) - Date.parse(iso)) / 86400000);
}

function Feed({ c }: { c: DashClient }) {
  const d = daysAgo(c.data_till);
  if (d == null) return <span className="text-muted">No data yet</span>;
  const when = new Date(`${c.data_till}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return <span className={clsx(d <= 1 ? 'text-ok' : d <= 3 ? 'text-warn' : 'text-bad', 'font-medium')}>{when}{d > 1 ? ` · ${d} days late` : ''}</span>;
}

export default function Snapshot() {
  const clients = useQuery(fetchDashClients);
  const vendors = useQuery(fetchDashVendors);
  const [tab, setTab] = useState<'clients' | 'vendors'>('clients');
  const [basis, setBasis] = useState<Basis>('gross');

  const all = useMemo(() => clients.data ?? [], [clients.data]);
  const pick = (c: DashClient, p: 'yesterday' | 'week' | 'month') =>
    basis === 'gross' ? c[`gross_${p}`] : c[`ours_${p}`];

  const sum = (f: (c: DashClient) => number) => all.reduce((a, c) => a + (Number(f(c)) || 0), 0);
  const mtd = sum((c) => pick(c, 'month'));
  const mtdGross = sum((c) => c.gross_month);
  const sameDaysLast = sum((c) => c.gross_same_days_last_month);
  const week = sum((c) => c.gross_week);
  const lastWeek = sum((c) => c.gross_last_week);
  const top = [...all].sort((a, b) => b.gross_month - a.gross_month)[0];
  const withData = all.filter((c) => c.live || c.gross_month > 0);
  const upToDate = withData.filter((c) => { const d = daysAgo(c.data_till); return d != null && d <= 1; }).length;
  const passed = sum((c) => c.passed_month);

  const rows = [...all].sort((a, b) => b.gross_month - a.gross_month || Number(b.live) - Number(a.live));
  const af = rows.filter((c) => c.is_appsflyer);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/reporting" />
      {(clients.error ?? vendors.error) != null && <ErrorBox error={clients.error ?? vendors.error} />}

      {/* Executive summary */}
      <div className="flex flex-wrap gap-3">
        <Stat label={basis === 'gross' ? 'Commission this month' : 'We keep this month'} value={lakh(mtd)}
          sub={sameDaysLast > 0 ? `${pctTxt(change(mtdGross, sameDaysLast))} vs same days last month` : 'no data for last month yet'}
          tone={change(mtdGross, sameDaysLast) == null ? undefined : (change(mtdGross, sameDaysLast)! >= 0 ? 'ok' : 'bad')} />
        <Stat label="This week vs last week" value={pctTxt(change(week, lastWeek))} sub={`${lakh(week)} vs ${lakh(lastWeek)}`}
          tone={change(week, lastWeek) == null ? undefined : (change(week, lastWeek)! >= 0 ? 'ok' : 'bad')} />
        <Stat label="Largest client" value={top && top.gross_month > 0 ? label(top) : '—'}
          sub={top && mtdGross > 0 ? `${((top.gross_month / mtdGross) * 100).toFixed(0)}% of this month` : undefined} />
        <Stat label="Passed to vendors this month" value={lakh(passed)} sub={mtdGross > 0 ? `we keep ${lakh(mtdGross - passed)}` : undefined} />
        <Stat label="Feeds up to date" value={`${upToDate} of ${withData.length}`} sub="data till yesterday or today"
          tone={withData.length && upToDate < withData.length ? 'warn' : 'ok'} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-line bg-surface p-1">
          {(['clients', 'vendors'] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)}
              className={clsx('rounded-lg px-4 py-1.5 text-[14px] font-semibold', tab === k ? 'bg-accent text-white' : 'text-ink2')}>
              {k === 'clients' ? `Clients (${all.length})` : `Vendors (${vendors.data?.length ?? 0})`}
            </button>
          ))}
        </div>
        {tab === 'clients' && (
          <div className="ml-auto flex rounded-xl border border-line bg-surface p-1 text-[13px]">
            {(['gross', 'ours'] as const).map((k) => (
              <button key={k} onClick={() => setBasis(k)}
                className={clsx('rounded-lg px-3 py-1 font-semibold', basis === k ? 'bg-soft text-navy' : 'text-muted')}>
                {k === 'gross' ? 'Commission (gross)' : 'What we keep'}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === 'clients' ? (
        <>
          <Card title="Clients: money coming in">
            {clients.loading ? <Empty>Loading…</Empty> : rows.length === 0 ? <Empty>No accounts you can see yet.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-[13.5px]">
                  <thead>
                    <tr className="border-b border-line text-left text-[12px] font-semibold uppercase tracking-wide text-muted">
                      <th className="py-2 pr-3">Client</th>
                      <th className="py-2 pr-3 text-right">Yesterday</th>
                      <th className="py-2 pr-3 text-right">This week</th>
                      <th className="py-2 pr-3 text-right">This month</th>
                      <th className="py-2 pr-3 text-right">Per day</th>
                      <th className="py-2 pr-3 text-right">vs last month</th>
                      <th className="py-2 pr-3 text-right">Orders / events (month)</th>
                      <th className="py-2 pr-3">Data till</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => {
                      const ch = change(c.gross_month, c.gross_same_days_last_month);
                      return (
                        <tr key={c.stream_id} className={clsx('border-b border-line/60', !c.live && c.gross_month === 0 && 'opacity-50')}>
                          <td className="py-2.5 pr-3">
                            <Link to={`/reporting/${c.stream_id}`} className="font-semibold hover:text-accent">{label(c)}</Link>
                            <div className="text-[11.5px] text-muted">{c.is_appsflyer ? 'AppsFlyer' : `Type ${c.pipeline_type}`} · {c.vendors} vendor{c.vendors === 1 ? '' : 's'}</div>
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{inr(pick(c, 'yesterday'))}</td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{inr(pick(c, 'week'))}</td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-right font-semibold tabular-nums">{inr(pick(c, 'month'))}</td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{inr(basis === 'gross' ? c.gross_per_day : c.ours_per_day)}</td>
                          <td className={clsx('whitespace-nowrap py-2.5 pr-3 text-right tabular-nums', ch == null ? 'text-muted' : ch >= 0 ? 'text-ok' : 'text-bad')}>{pctTxt(ch)}</td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{Number(c.orders_month).toLocaleString('en-IN')}</td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-[12.5px]"><Feed c={c} /></td>
                        </tr>
                      );
                    })}
                    <tr className="font-bold">
                      <td className="py-2.5 pr-3">Total</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{inr(sum((c) => pick(c, 'yesterday')))}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{inr(sum((c) => pick(c, 'week')))}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{inr(mtd)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{inr(sum((c) => (basis === 'gross' ? c.gross_per_day : c.ours_per_day)))}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{pctTxt(change(mtdGross, sameDaysLast))}</td>
                      <td colSpan={2} />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-[12px] text-muted">
              Per day = this month ÷ working days so far (Mon–Sat, minus holidays). “vs last month” compares the same days.
              Switch accounts on or off, or change vendors and %, on <Link to="/reporting/setup" className="text-accent">Setup</Link>.
            </p>
          </Card>

          {af.length > 0 && (
            <Card title="AppsFlyer: paid events">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-[13.5px]">
                  <thead>
                    <tr className="border-b border-line text-left text-[12px] font-semibold uppercase tracking-wide text-muted">
                      <th className="py-2 pr-3">App</th><th className="py-2 pr-3 text-right">Yesterday</th>
                      <th className="py-2 pr-3 text-right">This week</th><th className="py-2 pr-3 text-right">This month</th>
                    </tr>
                  </thead>
                  <tbody>
                    {af.map((c) => (
                      <tr key={c.stream_id} className="border-b border-line/60">
                        <td className="py-2.5 pr-3 font-semibold">{c.client_name}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{Number(c.orders_yesterday).toLocaleString('en-IN')}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{Number(c.orders_week).toLocaleString('en-IN')}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{Number(c.orders_month).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      ) : (
        <Card title="Vendors: money going out">
          {vendors.loading ? <Empty>Loading…</Empty> : (vendors.data ?? []).length === 0 ? <Empty>No vendors yet.</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-[13.5px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] font-semibold uppercase tracking-wide text-muted">
                    <th className="py-2 pr-3">Vendor</th>
                    <th className="py-2 pr-3">Works on</th>
                    <th className="py-2 pr-3 text-right">Yesterday</th>
                    <th className="py-2 pr-3 text-right">This week</th>
                    <th className="py-2 pr-3 text-right">This month</th>
                    <th className="py-2 pr-3 text-right">Orders / events (month)</th>
                  </tr>
                </thead>
                <tbody>
                  {(vendors.data ?? []).map((v) => (
                    <tr key={v.vendor_key} className="border-b border-line/60 align-top">
                      <td className="py-2.5 pr-3 font-semibold">{v.vendor}
                        {v.pct_missing && <div className="text-[11.5px] font-medium text-warn">% not set on some accounts</div>}
                      </td>
                      <td className="max-w-[320px] py-2.5 pr-3 text-[12.5px] text-ink2">{v.accounts} account{v.accounts === 1 ? '' : 's'}: {v.account_names}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{inr(v.passed_yesterday)}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{inr(v.passed_week)}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right font-semibold tabular-nums">{inr(v.passed_month)}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{Number(v.orders_month).toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-[12px] text-muted">What each vendor gets from us (their % of our share). The same vendor on several accounts is shown once.</p>
        </Card>
      )}
    </div>
  );
}
