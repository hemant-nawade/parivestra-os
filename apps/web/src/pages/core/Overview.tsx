import { Link } from 'react-router-dom';
import { Card, ErrorBox, Stat } from '@/components/ui';
import { Badge } from '@/components/form';
import { MODULES } from '@/core/modules';
import { useAuth } from '@/core/auth';
import { fetchAccuracy30d, fetchActors, fetchAgents, fetchDeals, fetchOpenTasks, fetchRecentRuns } from '@/lib/core';
import { fetchInsights } from '@/lib/brain';
import { inr, pct, sinceLabel } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';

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

  if (deals.error) return <ErrorBox error={deals.error} />;

  const live = (deals.data ?? []).filter((d) => d.status === 'live');
  const byTrack = (t: string) => live.filter((d) => d.track === t).length;
  const people = (actors.data ?? []).filter((a) => a.kind === 'person').length;
  const agentCount = (agents.data ?? []).filter((a) => !a.killed).length;
  const nameOf = (id: string | null) => (actors.data ?? []).find((a) => a.id === id)?.display_name ?? '—';
  const today = new Date().toISOString().slice(0, 10);
  const todays = (insights.data ?? []).filter((i) => i.found_on === today);
  const upside = todays.filter((i) => (i.rupee_value ?? 0) > 0).reduce((s, i) => s + (i.rupee_value ?? 0), 0);
  const downside = todays.filter((i) => (i.rupee_value ?? 0) < 0).reduce((s, i) => s + (i.rupee_value ?? 0), 0);

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Namaste, {profile?.full_name?.split(' ')[0] || 'team'}</h1>
        <p className="mt-0.5 text-[13.5px] text-muted">
          One connected system: people and AI agents moving confirmed revenue to target.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          ['📝', 'Submit my EOD', 'Tell us what you did today', '/eod/submit'],
          ['🧾', 'Report revenue', 'Add an amount with proof', '/pulse/entries'],
          ['🚦', 'Check deal health', 'Which deals are red', '/pulse'],
          ['✅', 'See my tasks', 'Work waiting for you', '/tasks'],
        ].map(([icon, title, sub, to]) => (
          <Link key={to} to={to} className="flex items-center gap-3 rounded-xl border border-line bg-white p-3 transition hover:border-navy/30 hover:shadow-sm">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-canvas text-[20px]">{icon}</span>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-navy">{title}</span>
              <span className="block text-[12.5px] text-muted">{sub}</span>
            </span>
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <Stat
          label="LIVE DEALS"
          value={String(live.length)}
          sub={`core ${byTrack('core')} · games ${byTrack('games')} · media ${byTrack('media')}`}
        />
        <Stat label="PEOPLE + AGENTS" value={`${people} + ${agentCount}`} sub="actors doing the work" />
        <Stat label="OPEN TASKS" value={String(tasks.data?.length ?? 0)} sub="on the shared board" />
        <Stat
          label="ACCURACY · 30 DAYS"
          value={accuracy.data == null ? '—' : pct(accuracy.data)}
          sub={isLeadOrAdmin ? 'everyone, expected vs actual' : 'your own runs'}
          tone={accuracy.data == null ? undefined : accuracy.data >= 0.8 ? 'ok' : 'warn'}
        />
        <Stat
          label="TODAY'S INSIGHTS"
          value={String(todays.length)}
          sub={`${inr(upside)} upside · ${inr(downside)} risk / day`}
          tone={downside < 0 ? 'warn' : 'ok'}
        />
      </div>

      <div className="grid gap-3.5 lg:grid-cols-3">
        <Card title="Today from the Brain" right={<Link to="/brain/insights">all insights →</Link>} className="lg:col-span-2">
          {todays.length === 0 ? (
            <p className="py-6 text-center text-[13.5px] text-muted">Aaj koi insight nahi.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {todays.map((i) => (
                <li key={i.id} className="flex items-start gap-3 py-2.5">
                  <Badge tone={CATEGORY_TONE[i.category]}>{i.category}</Badge>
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

        <Card title="Agent activity" right={<Link to="/people">agents →</Link>}>
          {(runs.data ?? []).length === 0 ? (
            <p className="py-6 text-center text-[13.5px] text-muted">No runs yet.</p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {(runs.data ?? []).map((r) => (
                <li key={r.id} className="text-[13px]">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{nameOf(r.agent_id)}</span>
                    <Badge tone={RUN_TONE[r.status]}>{r.status}</Badge>
                    <span className="ml-auto text-[12px] text-muted">{sinceLabel(r.created_at)}</span>
                  </div>
                  {r.summary && <div className="text-muted">{r.summary}</div>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Shared task board" right="people and agents post and pick up work here">
        {(tasks.data ?? []).length === 0 ? (
          <p className="py-6 text-center text-[13.5px] text-muted">No open tasks.</p>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-bold tracking-wider text-muted">
                <th className="pb-2 pr-2">P</th>
                <th className="pb-2 pr-2">TASK</th>
                <th className="pb-2 pr-2">MODULE</th>
                <th className="pb-2 pr-2">ASSIGNEE</th>
                <th className="pb-2 pr-2">METRIC · EXPECTED</th>
                <th className="pb-2 pr-2">STATUS</th>
                <th className="pb-2 text-right">DUE</th>
              </tr>
            </thead>
            <tbody className="text-[13px] text-[#40506B]">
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
                    <Badge tone={t.status === 'blocked' ? 'bad' : t.status === 'in_progress' ? 'agent' : 'muted'}>{t.status}</Badge>
                  </td>
                  <td className="py-2 text-right text-muted">{t.due_on ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Modules" right="each works alone or together">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {MODULES.map((m) => (
            <Link
              key={m.key}
              to={m.status === 'live' ? m.links[0].to : `/module/${m.key}`}
              className="rounded-lg border border-line p-3 hover:border-navy/30"
            >
              <div className="mb-1 flex items-center gap-2">
                <span className="text-[14px] font-semibold">{m.name}</span>
                <span className="ml-auto">
                  <Badge tone={m.status === 'live' ? 'ok' : 'warn'}>{m.status === 'live' ? 'Live' : 'Coming'}</Badge>
                </span>
              </div>
              <div className="text-[12.5px] text-muted">{m.summary}</div>
              <div className="mt-1.5 text-[12px] font-semibold text-[#55688B]">Owner · {m.owner}</div>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
