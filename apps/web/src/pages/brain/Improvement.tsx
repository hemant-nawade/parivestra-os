import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/core/auth';
import { AccuracyPill, Card, Empty, ErrorBox } from '@/components/ui';
import {
  draftNotesFromBias,
  fetchBias,
  fetchNoteUsage,
  fetchNotes,
  fetchPerformance,
} from '@/lib/feedback';
import { pct } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';

export default function Improvement() {
  const perf = useQuery(fetchPerformance);
  const bias = useQuery(fetchBias);
  const notes = useQuery(fetchNotes);
  const usage = useQuery(fetchNoteUsage);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [err, setErr] = useState<unknown>(null);
  const { session, isLeadOrAdmin } = useAuth();

  if (perf.error) return <ErrorBox error={perf.error} />;

  const drafts = draftNotesFromBias(bias.data ?? []).filter(
    (d) => !dismissed.includes(`${d.actorId}:${d.metric}`)
  );

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Improvement</h1>
        <p className="mt-0.5 text-[13.5px] text-muted">
          Score se seekh nikalti hai, lead approve karta hai, phir wo seekh agle run ke context
          mein jaati hai.
        </p>
      </div>

      <Card title="Accuracy by actor" right="last 30 days vs previous 30">
        {(perf.data ?? []).length === 0 ? (
          <Empty>Abhi koi scored run nahi hai.</Empty>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-bold tracking-wider text-muted">
                <th className="pb-2 pr-2">ACTOR</th>
                <th className="pb-2 pr-2">KIND</th>
                <th className="pb-2 pr-2">METRIC</th>
                <th className="pb-2 pr-2 text-right">RUNS</th>
                <th className="pb-2 pr-2 text-right">ACCURACY</th>
                <th className="pb-2 text-right">CHANGE</th>
              </tr>
            </thead>
            <tbody className="text-[13px] text-[#40506B]">
              {(perf.data ?? []).map((p) => (
                <tr key={`${p.actor_id}-${p.metric}`} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-2 font-semibold text-navy">{p.display_name}</td>
                  <td className="py-2 pr-2 text-muted">{p.actor_kind}</td>
                  <td className="py-2 pr-2">{p.metric}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{p.scored_runs}</td>
                  <td className="py-2 pr-2 text-right">
                    <AccuracyPill value={p.accuracy_30d} />
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {p.delta === null ? (
                      <span className="text-muted">new</span>
                    ) : (
                      <span className={p.delta >= 0 ? 'text-ok' : 'text-bad'}>
                        {p.delta >= 0 ? '▲' : '▼'} {pct(Math.abs(p.delta), 1)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {err !== null && <ErrorBox error={err} />}
      <Card
        title="Suggested notes"
        right="drafted from the scores · a lead approves before these reach any run"
      >
        {drafts.length === 0 ? (
          <Empty>Koi consistent bias nahi mila. Isi liye koi draft nahi hai.</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {drafts.map((d) => (
              <li
                key={`${d.actorId}:${d.metric}`}
                className="rounded-lg border border-accent/25 bg-accent/[0.04] p-3"
              >
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="rounded bg-agent/10 px-1.5 py-[2px] text-[11px] font-bold text-agent">
                    {d.scope}
                  </span>
                  <span className="ml-auto text-[12px] text-muted">
                    {d.evidenceN} runs · {pct(d.avgAccuracy)} accuracy
                  </span>
                </div>
                <p className="text-[13.5px] leading-relaxed text-[#3B4A62]">{d.note}</p>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    className="rounded-md bg-navy px-3 py-1.5 disabled:opacity-50 text-[12px] font-semibold text-white"
                    disabled={!isLeadOrAdmin}
                    title={isLeadOrAdmin ? undefined : 'Only a lead or admin can approve'}
                    onClick={async () => {
                      setErr(null);
                      const { error } = await supabase.from('improvement_notes').insert({
                        actor_id: d.actorId, scope: d.scope, note: d.note,
                        evidence_n: d.evidenceN, avg_accuracy: d.avgAccuracy, created_by: session?.user.id,
                      });
                      if (error) setErr(error);
                      else { setDismissed((x) => [...x, `${d.actorId}:${d.metric}`]); notes.refetch(); }
                    }}
                  >
                    Approve as note
                  </button>
                  <button
                    type="button"
                    className="rounded-md border border-line bg-white px-3 py-1.5 text-[12px] font-semibold text-[#44546E]"
                    onClick={() => setDismissed((x) => [...x, `${d.actorId}:${d.metric}`])}
                  >
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Active notes" right="these are injected into future runs">
        {(notes.data ?? []).length === 0 ? (
          <Empty>Abhi koi active note nahi.</Empty>
        ) : (
          <ul className="divide-y divide-line/60">
            {(notes.data ?? []).map((n) => (
              <li key={n.id} className="py-2.5">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[#F2F4F8] px-1.5 py-[2px] text-[11px] font-bold text-[#55688B]">
                    {n.scope}
                  </span>
                  <span className="text-[11.5px] text-muted">
                    {n.actor_id ? 'specific actor' : 'everyone'}
                    {n.actor_kind ? ` · ${n.actor_kind}s only` : ''}
                  </span>
                  <span className="ml-auto text-[12px] text-muted">
                    used {usage.data?.[n.id] ?? 0}× · {n.evidence_n} runs
                  </span>
                </div>
                <p className="mt-1 text-[13.5px] leading-relaxed text-[#3B4A62]">{n.note}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
