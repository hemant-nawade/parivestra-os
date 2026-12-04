import clsx from 'clsx';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

const field =
  'w-full rounded-lg border border-line bg-white px-3 py-2 text-[14px] text-navy outline-none focus:border-navy/40';

export function Label({ children }: { children: ReactNode }) {
  return <label className="mb-1 block text-[12px] font-bold tracking-wider text-muted">{children}</label>;
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(field, props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={clsx(field, props.className)} />;
}

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }) {
  return (
    <button
      {...props}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13.5px] font-semibold transition disabled:opacity-50',
        variant === 'primary' && 'bg-navy text-white hover:bg-navy/90',
        variant === 'ghost' && 'border border-line bg-white text-navy hover:bg-canvas',
        variant === 'danger' && 'bg-bad/10 text-bad hover:bg-bad/15',
        className
      )}
    />
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center">
          <h2 className="text-[17px] font-bold tracking-tight">{title}</h2>
          <button onClick={onClose} className="ml-auto text-[18px] leading-none text-muted hover:text-navy">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Badge({
  children,
  tone = 'muted',
}: {
  children: ReactNode;
  tone?: 'ok' | 'warn' | 'bad' | 'agent' | 'accent' | 'muted';
}) {
  return (
    <span
      className={clsx(
        'inline-block rounded px-1.5 py-[2px] text-[11.5px] font-bold',
        tone === 'ok' && 'bg-ok/10 text-ok',
        tone === 'warn' && 'bg-warn/10 text-warn',
        tone === 'bad' && 'bg-bad/10 text-bad',
        tone === 'agent' && 'bg-agent/10 text-agent',
        tone === 'accent' && 'bg-accent/10 text-accent',
        tone === 'muted' && 'bg-[#F2F4F8] text-[#55688B]'
      )}
    >
      {children}
    </span>
  );
}
