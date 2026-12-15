import clsx from 'clsx';

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={onChange}
      className={clsx('relative inline-flex h-6 w-11 items-center rounded-full transition disabled:opacity-50', on ? 'bg-ok' : 'bg-fieldline')}>
      <span className={clsx('inline-block h-5 w-5 rounded-full bg-white shadow transition', on ? 'translate-x-5' : 'translate-x-0.5')} />
      <span className="sr-only">{on ? 'On' : 'Off'}</span>
    </button>
  );
}
