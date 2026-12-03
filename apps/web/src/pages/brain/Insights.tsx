import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { fetchEvidence, fetchInsights } from '@/lib/brain';
import { inr, pct } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';

const CATEGORY_STYLE: Record<string, string> = {
  opportunity: 'bg-ok/10 text-ok',
  risk: 'bg-bad/10 text-bad',
  gap: 'bg-warn/10 text-warn',
  pattern: 'bg-agent/10 text-agent',
};

export default function Insights() {
  const insights = useQuery(fetchInsights);
  const ids = (insights.data ?? []).map((i) => i.id);
  const evidence = useQuery(() => fetchEvidence(ids), [ids.join(',')]);

  if (insights.error) return <ErrorBox error={insights.error} />;

  const rows = insights.data ?? [];
  const upside = rows
    .filter((r) => (r.rupee_value ?? 0) > 0)
    .reduce((s, r) => s + (r.rupee_value ?? 0), 0);
  const downside = rows
    .filter((r) => (r.rupee_value ?? 0) < 0)
    .reduce((s, r) => s + (r.rupee_value ?? 0), 0);

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Insights</h1>
        <p className="mt-0.5 text-[12px] text-muted">
          Har insight ke saath uska evidence aur rupee value. Source nahi to claim nahi — ye
          database mein enforce hai.
        </p>
      </div>

      <div className="flex gap-3">
        <Stat label="INSIGHTS" value={String(rows.length)} sub="last 60" />
        <Stat label="UPSIDE FOUND" value={inr(upside)} sub="per day, if acted on" tone="ok" />
        <Stat label="DOWNSIDE FLAGGED" value={inr(downside)} sub="per day at risk" tone="bad" />
        <Stat
          label="ACTED ON"
          value={`${rows.filter((r) => r.acted_on).length} / ${rows.length}`}
          sub="turned into a task or opportunity"
        />
      </div>

      <Card title="Latest" right={insights.loading ? 'loading…' : undefined}>
        {!insights.loading && rows.length === 0 && (
          <Empty>Abhi koi insight nahi. Module data bhejna shuru karenge to yahan aayenge.</Empty>
        )}
        <ul className="flex flex-col gap-2">
          {rows.map((i) => (
            <li key={i.id} className="rounded-lg border border-line bg-white p-3">
              <div className="flex items-center gap-2">
                <span
                  className={`rounded px-1.5 py-[2px] text-[9.5px] font-bold ${
                    CATEGORY_STYLE[i.category] ?? 'bg-[#F2F4F8] text-[#55688B]'
                  }`}
                >
                  {i.category}
                </span>
                {i.module && <span className="text-[10px] text-muted">{i.module}</span>}
                {i.rupee_value !== null && (
                  <span
                    className={`ml-auto text-[11.5px] font-bold tabular-nums ${
                      i.rupee_value >= 0 ? 'text-ok' : 'text-bad'
                    }`}
                  >
                    {i.rupee_value >= 0 ? '+' : ''}
                    {inr(i.rupee_value)} / day
                  </span>
                )}
              </div>

              <p className="mt-1.5 text-[12.5px] font-semibold leading-snug">{i.headline}</p>
              {i.detail && (
                <p className="mt-1 text-[11.5px] leading-relaxed text-[#3B4A62]">{i.detail}</p>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/70 pt-2 text-[9.8px] text-muted">
                <span>
                  Evidence ·{' '}
                  {(evidence.data?.[i.id] ?? []).map((e) => e.ref_label).join(' · ') || 'loading…'}
                </span>
                {i.confidence !== null && <span>confidence {pct(i.confidence)}</span>}
                <span className="ml-auto">{i.found_on}</span>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
