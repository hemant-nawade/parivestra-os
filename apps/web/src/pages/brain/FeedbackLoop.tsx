import PageTitle from '@/core/PageTitle';
import { AccuracyPill, ActorChip, Card, DirectionTag, Empty, ErrorBox, Stat } from '@/components/ui';
import { fetchOpenExpectations, fetchScoredRuns } from '@/lib/feedback';
import { metricValue, sinceLabel } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';

export default function FeedbackLoop() {
  const runs = useQuery(() => fetchScoredRuns(40));
  const open = useQuery(fetchOpenExpectations);

  if (runs.error) return <ErrorBox error={runs.error} />;

  const rows = runs.data ?? [];
  const scored = rows.length;
  const avg = scored ? rows.reduce((s, r) => s + r.accuracy, 0) / scored : 0;
  const offTarget = rows.filter((r) => r.accuracy < 0.5).length;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <PageTitle to="/brain/feedback" />
      </div>

      <div className="flex gap-3">
        <Stat label="Tasks scored" value={String(scored)} sub="last 40" />
        <Stat
          label="Average accuracy"
          value={scored ? `${Math.round(avg * 100)}%` : '—'}
          sub={avg >= 0.8 ? 'on target' : 'needs attention'}
          tone={avg >= 0.8 ? 'ok' : 'warn'}
        />
        <Stat
          label="Way off"
          value={String(offTarget)}
          sub="accuracy below 50%"
          tone={offTarget ? 'bad' : 'ok'}
        />
        <Stat
          label="Waiting for result"
          value={String(open.data?.length ?? 0)}
          sub="expectation registered, result pending"
        />
      </div>

      <Card title="Expected vs actual" right={runs.loading ? 'loading…' : `${scored} runs`}>
        {!runs.loading && scored === 0 && (
          <Empty>
            Abhi tak koi scored run nahi. Jaise hi koi module record_expectation aur
            record_outcome call karega, yahan dikhega.
          </Empty>
        )}
        {scored > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-line text-left text-[12.5px] font-semibold text-muted">
                  <th className="pb-2 pr-2">Who</th>
                  <th className="pb-2 pr-2">About</th>
                  <th className="pb-2 pr-2">Metric</th>
                  <th className="pb-2 pr-2 text-right">Expected</th>
                  <th className="pb-2 pr-2 text-right">Actual</th>
                  <th className="pb-2 pr-2">Guess was</th>
                  <th className="pb-2 pr-2 text-right">Accuracy</th>
                  <th className="pb-2 text-right">When</th>
                </tr>
              </thead>
              <tbody className="text-[13px] text-[#40506B]">
                {rows.map((r) => (
                  <tr key={r.expectation_id} className="border-b border-line/60 last:border-0">
                    <td className="py-2 pr-2">
                      <ActorChip name={r.actor_name} kind={r.actor_kind} />
                    </td>
                    <td className="py-2 pr-2">
                      <span className="rounded bg-[#F2F4F8] px-1.5 py-[2px] text-[11.5px] font-semibold text-[#55688B]">
                        {r.subject_type}
                      </span>
                    </td>
                    <td className="py-2 pr-2">{r.metric}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {metricValue(r.metric_kind, r.expected_value, r.expected_label)}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {metricValue(r.metric_kind, r.actual_value, r.actual_label)}
                    </td>
                    <td className="py-2 pr-2">
                      <DirectionTag direction={r.direction} />
                    </td>
                    <td className="py-2 pr-2 text-right">
                      <AccuracyPill value={r.accuracy} />
                    </td>
                    <td className="py-2 text-right text-[12px] text-muted">
                      {sinceLabel(r.scored_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Waiting for result" right="we know what was expected, the result is not in yet">
        {(open.data ?? []).length === 0 ? (
          <Empty>Sab expectations close ho chuki hain.</Empty>
        ) : (
          <ul className="divide-y divide-line/60">
            {(open.data ?? []).slice(0, 10).map((o) => (
              <li key={o.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold">
                    {o.metric} · <span className="font-normal text-muted">{o.subject_type}</span>
                  </div>
                  <div className="text-[11.5px] text-muted">
                    {o.actor} · expected{' '}
                    {o.expected_label ?? o.expected_value ?? '—'}
                  </div>
                </div>
                <span className="shrink-0 text-[12px] text-muted">
                  open {sinceLabel(o.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
