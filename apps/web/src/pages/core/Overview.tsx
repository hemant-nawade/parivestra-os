import { statusLabel } from '@/lib/labels';
import { Link } from 'react-router-dom';
import { Card, ErrorBox, Stat } from '@/components/ui';
import { Badge } from '@/components/form';
import { useAuth } from '@/core/auth';
import { fetchAccuracy30d, fetchActors, fetchAgents, fetchDeals, fetchOpenTasks, fetchRecentRuns } from '@/lib/core';
import { fetchInsights } from '@/lib/brain';
import { inr, pct, sinceLabel } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';
import { fetchDrrBoard, fetchEntries } from '@/lib/pulse';
import { fetchRuns } from '@/lib/workflows';
import { AlertTriangle, ArrowRight, BarChart3, CheckCircle2, CheckSquare, ClipboardList, IndianRupee, ShieldCheck } from 'lucide-react';

const CATEGORY_TONE = { risk: 'bad', gap: 'warn', opportunity: 'ok', pattern: 'agent' } as const;
const RUN_TONE = { succeeded: 'ok', failed: 'bad', running: 'agent', queued: 'muted', cancelled: 'muted' } as const;

export default function Overview() {
  const { profile, isLeadOrAdmin } = useAuth();
  const deals = useQuery(fetchDeals);
  const actors = useQuery(fetchActors);
  const agents = useQuery(fetchAgents);
  const tasks = useQuery(fetchOpenTasks);
  const runs = useQuery(fetchRecentRuns);
  const accuracy = useQuery(fetchAccuracy30d);
  const insights = useQuery(() => fetchInsights());
  const drr = useQuery(fetchDrrBoard);
  const waiting = useQuery(() => fetchEntries({ status: 'reported' }));
  const wfRuns = useQuery(fetchRuns);

  if (deals.error) return <ErrorBox error={deals.error} />;

  const live = (deals.data ?? []).filter((d) => d.status === 'live');
  const byTrack = (t: string) => live.filter((d) => d.track === t).length;
  const people = (actors.data ?? []).filter((a) => a.kind === 'person').length;
  const agentCount = (agents.data ?? []).filter((a) => !a.killed).length;
  const nameOf = (id: string | null) => (actors.data ?? []).find((a) => a.id === id)?.display_name ?? '—';
  const today = new Date().toISOString().slice(0, 10);
  const todays = (insights.data ?? []).filter((i) => i.found_on === today);

  const behind = (drr.data ?? []).filter((r) => r.colour === 'red');
  const approvals = (wfRuns.data ?? []).flatMap((r) => r.workflow_run_steps.filter((st) => st.status === 'waiting_approval'));
  const stuck = (tasks.data ?? []).filter((t) => t.status === 'blocked');
  const confirmedMonth = (drr.data ?? []).reduce((a, r) => a + r.confirmed_till_date, 0);
  const withTarget = (drr.data ?? []).filter((r) => r.monthly_target > 0);
  const targetMonth = withTarget.reduce((a, r) => a + r.monthly_target, 0);
  const confirmedTargeted = withTarget.reduce((a, r) => a + r.confirmed_till_date, 0);
  const expectedToday = withTarget.reduce((a, r) => a + r.daily_target * r.working_days_passed, 0);
  const pace = expectedToday > 0 ? confirmedTargeted / expectedToday : 0;
  const attention = [
    { show: behind.length > 0, tone: 'bad', icon: AlertTriangle, text: `${behind.length} deal${behind.length > 1 ? 's are' : ' is'} behind target`, sub: behind.slice(0, 3).map((r) => `${r.brand_name} × ${r.partner_name}`).join(', '), to: '/pulse', cta: 'See deals' },
    { show: (waiting.data ?? []).length > 0 && isLeadOrAdmin, tone: 'warn', icon: IndianRupee, text: `${(waiting.data ?? []).length} money entr${(waiting.data ?? []).length > 1 ? 'ies need' : 'y needs'} checking`, sub: 'Confirm or reject them with the proof', to: '/pulse/entries', cta: 'Check now' },
    { show: approvals.length > 0, tone: 'warn', icon: ShieldCheck, text: `${approvals.length} step${approvals.length > 1 ? 's wait' : ' waits'} for your approval`, sub: 'An AI agent finished work and needs a yes or no', to: '/workflows', cta: 'Review' },
    { show: stuck.length > 0, tone: 'bad', icon: CheckSquare, text: `${stuck.length} task${stuck.length > 1 ? 's are' : ' is'} stuck`, sub: stuck.slice(0, 2).map((t) => t.title).join(' · '), to: '/tasks', cta: 'Open tasks' },
  ].filter((a) => a.show);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight">Namaste, {profile?.full_name?.split(' ')[0] || 'team'}</h1>
        <p className="mt-0.5 text-[14.5px] text-ink2">Here is what needs your attention today.</p>
      </div>

      <Card title="Needs your attention">
        {attention.length === 0 ? (
          <div className="flex items-center gap-3 py-3 text-[14.5px] text-ok"><CheckCircle2 size={20} /> All clear. Nothing urgent right now.</div>
        ) : (
          <ul className="flex flex-col gap-2">
            {attention.map((a) => {
              const Icon = a.icon;
              return (
                <li key={a.text}>
                  <Link to={a.to} className="flex items-center gap-3 rounded-xl border border-line p-3 transition hover:border-navy/25 hover:bg-canvas">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${a.tone === 'bad' ? 'bg-bad/10 text-bad' : 'bg-warn/10 text-warn'}`}><Icon size={19} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold text-navy">{a.text}</span>
                      {a.sub && <span className="block truncate text-[13px] text-muted">{a.sub}</span>}
                    </span>
                    <span className="hidden items-center gap-1 text-[13.5px] font-semibold text-accent sm:flex">{a.cta} <ArrowRight size={15} /></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {[
          [ClipboardList, 'Report my day', 'Tell us what you did today', '/eod/submit'],
          [IndianRupee, 'Add money received', 'Enter an amount with proof', '/pulse/entries'],
          [BarChart3, 'Check deal health', 'See which deals are behind', '/pulse'],
        ].map(([Icon, title, sub, to]) => {
          const I = Icon as typeof ClipboardList;
          return (
            <Link key={to as string} to={to as string} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 transition hover:border-accent/40 hover:shadow-sm">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><I size={19} /></span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-navy">{title as string}</span>
                <span className="block text-[13px] text-muted">{sub as string}</span>
              </span>
            </Link>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3">
        <Stat label="Money confirmed this month" value={inr(confirmedMonth)} sub={targetMonth ? `${pct(confirmedTargeted / targetMonth)} of ${inr(targetMonth)} target · ${pct(pace)} of today's pace` : 'no targets set'} tone={targetMonth && pace >= 0.8 ? 'ok' : 'warn'} />
        <Stat label="Deals running" value={String(live.length)} sub={`Core ${byTrack('core')} · Games ${byTrack('games')} · Media ${byTrack('media')}`} />
        <Stat label="Team" value={`${people} people`} sub={`+ ${agentCount} AI agents`} />
        <Stat label="Open tasks" value={String(tasks.data?.length ?? 0)} sub={stuck.length ? `${stuck.length} stuck` : 'none stuck'} tone={stuck.length ? 'bad' : 'ok'} />
        <Stat label="How accurate our guesses are" value={accuracy.data == null ? '—' : pct(accuracy.data)} sub={isLeadOrAdmin ? 'everyone, last 30 days' : 'your tasks, last 30 days'} tone={accuracy.data == null ? undefined : accuracy.data >= 0.8 ? 'ok' : 'warn'} />
      </div>

      <div className="grid gap-3.5 lg:grid-cols-3">
        <Card title="Alerts & ideas for today" right={<Link to="/brain/insights">see all →</Link>} className="lg:col-span-2">
          {todays.length === 0 ? (
            <p className="py-6 text-center text-[13.5px] text-muted">No new alerts today.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {todays.map((i) => (
                <li key={i.id} className="flex items-start gap-3 py-2.5">
                  <Badge tone={CATEGORY_TONE[i.category]}>{statusLabel(i.category)}</Badge>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold">{i.headline}</div>
                    {i.detail && <div className="text-[12.5px] text-muted">{i.detail}</div>}
                  </div>
                  <div className={`text-[13.5px] font-semibold tabular-nums ${(i.rupee_value ?? 0) < 0 ? 'text-bad' : 'text-ok'}`}>
                    {inr(i.rupee_value)}/day
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="What the AI agents did" right="sample data · AI not switched on yet">
          {(runs.data ?? []).length === 0 ? (
            <p className="py-6 text-center text-[13.5px] text-muted">Nothing yet.</p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {(runs.data ?? []).map((r) => (
                <li key={r.id} className="text-[13px]">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{nameOf(r.agent_id)}</span>
                    <Badge tone={RUN_TONE[r.status]}>{statusLabel(r.status)}</Badge>
                    <span className="ml-auto text-[12px] text-muted">{sinceLabel(r.created_at)}</span>
                  </div>
                  {r.summary && <div className="text-muted">{r.summary}</div>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Open tasks" right={<Link to="/tasks">open the task page →</Link>}>
        {(tasks.data ?? []).length === 0 ? (
          <p className="py-6 text-center text-[13.5px] text-muted">No open tasks.</p>
        ) : (
          <>
          <ul className="flex flex-col divide-y divide-line md:hidden">
            {(tasks.data ?? []).map((t) => (
              <li key={t.id} className="py-2.5">
                <div className="flex items-center gap-2">
                  <Badge tone={t.status === 'blocked' ? 'bad' : t.status === 'in_progress' ? 'agent' : 'muted'}>{statusLabel(t.status)}</Badge>
                  <span className="ml-auto text-[12.5px] text-muted">{t.due_on ? `due ${t.due_on}` : ''}</span>
                </div>
                <div className="mt-1 text-[14px] font-semibold text-navy">{t.title}</div>
                <div className="text-[12.5px] text-muted">{nameOf(t.assignee_actor_id)}</div>
              </li>
            ))}
          </ul>
          <table className="hidden w-full border-collapse md:table">
            <thead>
              <tr className="border-b border-line text-left text-[12.5px] font-semibold text-muted">
                <th className="pb-2 pr-2">Priority</th>
                <th className="pb-2 pr-2">Task</th>
                <th className="pb-2 pr-2">Area</th>
                <th className="pb-2 pr-2">Who</th>
                <th className="pb-2 pr-2">Aim</th>
                <th className="pb-2 pr-2">Status</th>
                <th className="pb-2 text-right">Due</th>
              </tr>
            </thead>
            <tbody className="text-[13px] text-ink2">
              {(tasks.data ?? []).map((t) => (
                <tr key={t.id} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-2 font-bold">P{t.priority}</td>
                  <td className="py-2 pr-2 font-semibold text-navy">{t.title}</td>
                  <td className="py-2 pr-2">{t.module ?? '—'}</td>
                  <td className="py-2 pr-2">{nameOf(t.assignee_actor_id)}</td>
                  <td className="py-2 pr-2">
                    {t.target_metric ?? '—'} {t.expected != null && <span className="text-muted">· {t.expected.toLocaleString('en-IN')}</span>}
                  </td>
                  <td className="py-2 pr-2">
                    <Badge tone={t.status === 'blocked' ? 'bad' : t.status === 'in_progress' ? 'agent' : 'muted'}>{statusLabel(t.status)}</Badge>
                  </td>
                  <td className="py-2 text-right text-muted">{t.due_on ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </Card>

    </div>
  );
}
