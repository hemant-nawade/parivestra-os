import { pageFor } from '@/core/nav';
import PageHelp from '@/core/PageHelp';

/** Page heading in plain words, with the internal name in small text for the team. */
export default function PageTitle({ to }: { to: string }) {
  const p = pageFor(to);
  if (!p) return null;
  const Icon = p.icon;
  return (
    <div className="flex flex-col gap-3">
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
        <Icon size={20} />
      </span>
      <div className="min-w-0">
        <h1 className="flex flex-wrap items-center gap-2 text-[22px] font-bold tracking-tight text-navy">
          {p.title}
          {p.tech && <span className="rounded-md bg-canvas px-2 py-0.5 text-[11.5px] font-medium text-muted">{p.tech}</span>}
        </h1>
        <p className="mt-0.5 max-w-3xl text-[14px] leading-snug text-[#4A5873]">{p.subtitle}</p>
      </div>
    </div>
    <PageHelp />
    </div>
  );
}
