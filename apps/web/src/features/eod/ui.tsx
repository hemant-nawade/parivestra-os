import clsx from 'clsx';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

export function Card({ title, right, children, className }:
  { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('rounded-xl border border-line bg-surface p-4', className)}>
      {title && (
        <header className="mb-3 flex items-center">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {right && <div className="ml-auto text-[12.5px] text-muted">{right}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="flex-1 rounded-xl border border-line bg-surface p-3.5">
      <div className="text-[12.5px] font-semibold text-muted">{label}</div>
      <div className="mt-1.5 text-2xl font-bold leading-none tracking-tight">{value}</div>
      {sub && <div className="mt-1.5 text-[12.5px] text-muted">{sub}</div>}
    </div>
  );
}

const TONES = { ok: 'bg-ok/10 text-ok', warn: 'bg-warn/10 text-warn', bad: 'bg-bad/10 text-bad',
  agent: 'bg-agent/10 text-agent', plain: 'bg-canvas text-muted' };
export function Badge({ tone = 'plain', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={clsx('inline-block rounded px-2 py-[3px] text-[12.5px] font-semibold', TONES[tone])}>{children}</span>;
}

export function Button({ variant = 'primary', className, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }) {
  return (
    <button
      {...p}
      className={clsx(
        'rounded-md px-3.5 py-2 text-[14px] font-semibold disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        variant === 'primary' && 'bg-accent text-white',
        variant === 'ghost' && 'border border-line bg-surface text-navy',
        variant === 'danger' && 'border border-bad/40 bg-surface text-bad',
        className
      )}
    />
  );
}

export function Field({ label, error, hint, children }:
  { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-[13.5px]">
      <span className="mb-1 block font-medium text-ink2">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[12.5px] text-muted">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-[12.5px] font-semibold text-bad">{error}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-md border border-line bg-surface px-2.5 py-2 text-[14.5px] focus:outline focus:outline-2 focus:outline-accent';
export function Input(p: InputHTMLAttributes<HTMLInputElement>) { return <input {...p} className={clsx(inputCls, p.className)} />; }

export function Loading({ what = 'data' }: { what?: string }) {
  return <div className="py-6 text-center text-[14px] text-muted" role="status">Loading {what}…</div>;
}
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Something went wrong';
  return (
    <div role="alert" className="rounded-lg border border-bad/30 bg-bad/5 p-3 text-[14px] text-bad">
      {msg}{retry && <button className="ml-3 underline" onClick={retry}>Try again</button>}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-line p-6 text-center text-[14px] text-muted">{children}</div>;
}
