import { Navigate, useParams } from 'react-router-dom';
import { Card } from '@/components/ui';
import { Badge } from '@/components/form';
import { moduleByKey } from '@/core/modules';

export default function ComingSoon() {
  const { key = '' } = useParams();
  const m = moduleByKey(key);
  if (!m) return <Navigate to="/overview" replace />;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight">{m.name}</h1>
          <Badge tone="warn">Coming in V1</Badge>
        </div>
        <p className="mt-0.5 text-[13.5px] text-muted">
          {m.summary} · Owner: <b className="text-navy">{m.owner}</b>
        </p>
      </div>

      <div className="grid gap-3.5 md:grid-cols-2">
        <Card title="What it will do">
          <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[13.5px] text-[#40506B]">
            {(m.plan ?? []).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Card>
        <Card title="Feedback loop hooks" right="register with the Brain">
          <p className="mb-2 text-[13px] text-muted">
            Kaam shuru hote hi <code>recordExpectation()</code>, result aate hi <code>recordOutcome()</code>.
          </p>
          <ul className="flex flex-col gap-1.5">
            {(m.feedback ?? []).map((f) => (
              <li key={f}>
                <Badge tone="agent">{f}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Already available from Core">
        <p className="text-[13.5px] leading-relaxed text-[#40506B]">
          Login and roles, people and agents (<code>actors</code>), parties and deals (with <code>track</code> and{' '}
          <code>client_code</code>), the shared task board (<code>tasks</code>), <code>agent_runs</code>,{' '}
          <code>events</code>, and <code>callLLM()</code> for the Unsloth model. Build on these IDs; do not create
          your own copies.
        </p>
      </Card>
    </div>
  );
}
