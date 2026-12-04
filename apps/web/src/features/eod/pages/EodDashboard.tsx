import { Link } from 'react-router-dom';
import { Badge, Card, Empty, ErrorBox, Loading, Stat } from '@/features/eod/ui';
import { useQuery } from '@/lib/useQuery';
import { todayIST, useSession } from '@/lib/session';
import { listBlockers, listPlanTasks, listReports, todaysReport } from '../api';

const DONE = ['done'], PENDING = ['posted', 'claimed', 'running', 'awaiting_approval'];

export default function EodDashboard() {
  const { uid, session } = useSession();
  const today = todayIST();
  const q = useQuery(async () => {
    if (!uid) return null;
    const [report, tasks, blockers, recent] = await Promise.all([
      todaysReport(uid, today), listPlanTasks(uid), listBlockers(uid, true),
      listReports(new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10), today, true, uid),
    ]);
    return { report, tasks, blockers: blockers.filter((b) => b.status !== 'resolved'), recent };
  }, [uid]);

  if (q.loading) return <Loading what="your day" />;
  if (q.error) return <ErrorBox error={q.error} retry={q.refetch} />;
  const d = q.data!;
  const count = (s: string[]) => d.tasks.filter((t) => s.includes(t.status)).length;
  const name = session?.user.email ?? 'you';

  return (
    <div className="space-y-4">
      <Card title={`EOD for ${today}`} right={name}>
        <div className="flex items-center gap-3 text-[14.5px]">
          Submission: {d.report ? <Badge tone="ok">submitted</Badge> : <Badge tone="warn">not submitted</Badge>}
          <Link className="ml-auto font-semibold text-accent" to="/eod/submit">{d.report ? 'Submit another version' : 'Submit EOD'}</Link>
        </div>
      </Card>
      <div className="flex flex-wrap gap-3">
        <Stat label="Planned tasks" value={d.tasks.length} />
        <Stat label="Pending" value={count(PENDING)} />
        <Stat label="Completed" value={count(DONE)} />
        <Stat label="Open blockers" value={d.blockers.length} sub="Tasks marked blocked are derived from blockers" />
      </div>
      <Card title="Outstanding blockers" right={<Link to="/eod/blockers">All blockers</Link>}>
        {d.blockers.length === 0 ? <Empty>No open blockers.</Empty> : (
          <ul className="space-y-1.5 text-[14.5px]">
            {d.blockers.map((b) => <li key={b.id}><Badge tone="warn">P{b.priority}</Badge> {b.description}</li>)}
          </ul>
        )}
      </Card>
      <Card title="Recent EOD submissions" right={<Link to="/eod/history">History</Link>}>
        {d.recent.length === 0 ? <Empty>Nothing submitted in the last 14 days.</Empty> : (
          <ul className="divide-y divide-line text-[14.5px]">
            {d.recent.slice(0, 7).map((r) => (
              <li key={r.id} className="py-2"><Link className="font-semibold" to={`/eod/history?open=${r.id}`}>{r.report_date}</Link>
                <span className="ml-2 text-muted">{r.body.slice(0, 90)}</span></li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
