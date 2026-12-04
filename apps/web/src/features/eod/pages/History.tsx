import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Card, Empty, ErrorBox, Field, Input, Loading } from '@/features/eod/ui';
import { useQuery } from '@/lib/useQuery';
import { todayIST, useSession } from '@/lib/session';
import { listReports, reportDetail } from '../api';

export default function History() {
  const { uid, role } = useSession();
  const wide = role === 'lead' || role === 'admin';
  const [sp, setSp] = useSearchParams();
  const open = sp.get('open');
  const today = todayIST();
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const list = useQuery(() => (uid ? listReports(from, to, !wide, uid) : Promise.resolve([])), [uid, from, to, wide]);
  const detail = useQuery(() => (open ? reportDetail(open) : Promise.resolve(null)), [open]);

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card title="Reports">
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Field label="From"><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} max={today} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {list.loading ? <Loading what="reports" /> : list.error ? <ErrorBox error={list.error} retry={list.refetch} /> :
          !list.data?.length ? <Empty>No reports in this date range.</Empty> : (
            <ul className="divide-y divide-line text-[14.5px]">{list.data.map((r) => (
              <li key={r.id}><button className="w-full py-2 text-left" onClick={() => setSp({ open: r.id })}>
                <span className="font-semibold">{r.report_date}</span>{wide && <span className="ml-2 text-muted">{r.actors?.display_name}</span>}
                <div className="truncate text-[13.5px] text-muted">{r.body}</div></button></li>))}</ul>)}
      </Card>
      <div>
        {!open ? <Empty>Select a report to see the details.</Empty> : detail.loading ? <Loading what="report" /> :
          detail.error ? <ErrorBox error={detail.error} retry={detail.refetch} /> : detail.data && (() => {
            const d = detail.data; const latest = d.versions[0];
            return (
              <div className="space-y-4">
                <Card title={`${d.report.report_date} · ${d.report.actors?.display_name ?? ''}`}
                  right={d.report.actor_id === uid ? <Link className="font-semibold text-accent" to={`/eod/submit?edit=${d.report.id}`}>Edit report</Link> : undefined}>
                  <div className="mb-1 text-[12.5px] font-semibold text-muted">Original text <Badge tone="ok">employee input</Badge></div>
                  <pre className="whitespace-pre-wrap text-[14.5px]">{latest?.original_text ?? d.report.body}</pre>
                </Card>
                <Card title="What the AI understood vs what the person fixed">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div><Badge tone="agent">AI output</Badge>
                      <pre className="mt-1 max-h-60 overflow-auto rounded bg-canvas p-2 text-[13px]">{latest?.ai_output ? JSON.stringify(latest.ai_output.tasks, null, 2) : 'Saved without AI'}</pre></div>
                    <div><Badge tone="ok">Employee-corrected</Badge>
                      <pre className="mt-1 max-h-60 overflow-auto rounded bg-canvas p-2 text-[13px]">{JSON.stringify(latest?.corrected_output?.tasks ?? [], null, 2)}</pre></div>
                  </div>
                </Card>
                <Card title="Tasks">
                  {d.tasks.length === 0 ? <Empty>No task entries.</Empty> : (
                    <div className="overflow-x-auto"><table className="w-full text-left text-[14px]">
                      <thead className="text-muted"><tr><th>Task</th><th>Metric</th><th>Value</th><th>Source</th><th>Baseline</th><th>Expected</th><th>Actual</th><th>Proof</th></tr></thead>
                      <tbody>{d.tasks.map((t) => (<tr key={t.id} className="border-t border-line">
                        <td className="py-1.5">{t.title}</td><td>{t.metric ?? '–'}</td><td>{t.value ?? '–'}</td><td>{t.source ?? '–'}</td>
                        <td>{t.baseline ?? '–'}</td><td>{t.expected ?? '–'}</td><td>{t.actual ?? '–'}</td>
                        <td>{t.proof_url ? <a className="text-agent underline" href={t.proof_url} target="_blank" rel="noreferrer noopener">open</a> : '–'}</td></tr>))}</tbody>
                    </table></div>)}
                  <p className="mt-2 text-[12.5px] text-muted">Reported figures are employee claims until confirmed through the revenue workflow.</p>
                </Card>
                <Card title="Problems">{d.blockers.length === 0 ? <Empty>No blockers on this report.</Empty> :
                  d.blockers.map((b) => <div key={b.id} className="text-[14.5px]"><Badge>{b.status}</Badge> {b.description}</div>)}</Card>
                <Card title="Change history">{d.versions.map((v) => (
                  <div key={v.id} className="border-t border-line py-1.5 text-[14px] first:border-0">Version {v.version} · {new Date(v.created_at).toLocaleString()}</div>))}</Card>
              </div>); })()}
      </div>
    </div>
  );
}
