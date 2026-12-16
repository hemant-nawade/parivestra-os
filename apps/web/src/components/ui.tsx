import clsx from 'clsx';
import type { ReactNode } from 'react';
import { accuracyTone, pct } from '@/lib/format';
import { niceLabel } from '@/lib/labels';

export function Card({
  title, right, children, className,
}: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(11,22,40,0.04)]', className)}>
      {title && (
        <header className="mb-3 flex items-center">
          <h2 className="text-[16px] font-semibold tracking-tight">{title}</h2>
          {right && <div className="ml-auto text-[12.5px] text-muted">{right}</div>}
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
    <div className="min-w-[150px] flex-1 rounded-2xl border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(11,22,40,0.04)]">
      <div className="text-[13px] font-medium text-ink2">{niceLabel(label)}</div>
      <div className="mt-1.5 text-[26px] font-bold leading-none tracking-tight">{value}</div>
      {sub && (
        <div
          className={clsx(
            'mt-1.5 text-[12.5px] font-semibold',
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
        'inline-block rounded px-2 py-[3px] text-[12px] font-semibold tabular-nums',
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
          'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] text-[11px] font-bold',
          kind === 'agent' ? 'bg-agent/10 text-agent' : 'bg-ok/10 text-ok'
        )}
      >
        {initials}
      </span>
      <div className="min-w-0">
        <div className="truncate text-[13.5px] font-semibold text-navy">{name}</div>
        <div className="text-[11px] text-muted">{kind}</div>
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
  return <span className={clsx('rounded px-1.5 py-[2px] text-[11px] font-bold', cls)}>{text}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-[13.5px] text-muted">{children}</p>;
}

export function ErrorBox({ error }: { error: unknown }) {
  // Supabase errors are plain objects ({ message, details, hint }), not Error instances
  const o = error as { message?: unknown; details?: unknown; hint?: unknown } | null;
  const message = error instanceof Error ? error.message
    : o && typeof o === 'object' && typeof o.message === 'string'
      ? [o.message, typeof o.details === 'string' ? o.details : '', typeof o.hint === 'string' ? o.hint : ''].filter(Boolean).join(' · ')
      : error && typeof error === 'object' ? (() => { try { return JSON.stringify(error); } catch { return 'Something went wrong. Please refresh and try again.'; } })()
      : String(error);
  return (
    <div className="rounded-lg border border-bad/25 bg-bad/5 p-3 text-[13px] leading-relaxed text-bad">
      {message}
    </div>
  );
}
