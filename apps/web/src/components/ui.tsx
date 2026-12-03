import clsx from 'clsx';
import type { ReactNode } from 'react';
import { accuracyTone, pct } from '@/lib/format';

export function Card({
  title, right, children, className,
}: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('rounded-xl border border-line bg-white p-4', className)}>
      {title && (
        <header className="mb-3 flex items-center">
          <h2 className="text-[13.5px] font-semibold tracking-tight">{title}</h2>
          {right && <div className="ml-auto text-[11px] text-muted">{right}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({
  label, value, sub, tone,
}: { label: string; value: string; sub?: string; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className="flex-1 rounded-xl border border-line bg-white p-3.5">
      <div className="text-[9.5px] font-bold tracking-[0.1em] text-muted">{label}</div>
      <div className="mt-1.5 text-2xl font-bold leading-none tracking-tight">{value}</div>
      {sub && (
        <div
          className={clsx(
            'mt-1.5 text-[11px] font-semibold',
            tone === 'ok' && 'text-ok',
            tone === 'warn' && 'text-warn',
            tone === 'bad' && 'text-bad',
            !tone && 'text-muted'
          )}
        >
          {sub}
        </div>
      )}
    </div>
  );
}

export function AccuracyPill({ value }: { value: number }) {
  const tone = accuracyTone(value);
  return (
    <span
      className={clsx(
        'inline-block rounded px-2 py-[3px] text-[10.5px] font-semibold tabular-nums',
        tone === 'ok' && 'bg-ok/10 text-ok',
        tone === 'warn' && 'bg-warn/10 text-warn',
        tone === 'bad' && 'bg-bad/10 text-bad'
      )}
    >
      {pct(value)}
    </span>
  );
}

export function ActorChip({ name, kind }: { name: string; kind: 'person' | 'agent' }) {
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={clsx(
          'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] text-[9.5px] font-bold',
          kind === 'agent' ? 'bg-agent/10 text-agent' : 'bg-ok/10 text-ok'
        )}
      >
        {initials}
      </span>
      <div className="min-w-0">
        <div className="truncate text-[12px] font-semibold text-navy">{name}</div>
        <div className="text-[9.5px] text-muted">{kind}</div>
      </div>
    </div>
  );
}

export function DirectionTag({ direction }: { direction: 'over' | 'under' | 'exact' | null }) {
  if (!direction) return <span className="text-muted">—</span>;
  const map = {
    over: ['bg-warn/10 text-warn', 'Over'],
    under: ['bg-agent/10 text-agent', 'Under'],
    exact: ['bg-ok/10 text-ok', 'Exact'],
  } as const;
  const [cls, text] = map[direction];
  return <span className={clsx('rounded px-1.5 py-[2px] text-[9.5px] font-bold', cls)}>{text}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-[12px] text-muted">{children}</p>;
}

export function ErrorBox({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div className="rounded-lg border border-bad/25 bg-bad/5 p-3 text-[11.5px] leading-relaxed text-bad">
      {message}
    </div>
  );
}
