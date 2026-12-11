import clsx from 'clsx';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/core/auth';
import { NAV, COMING } from '@/core/nav';
import ThemeToggle from '@/core/ThemeToggle';
import type { LucideIcon } from 'lucide-react';

function Item({ to, label, icon: Icon, dim }: { to: string; label: string; icon: LucideIcon; dim?: boolean }) {
  return (
    <NavLink
      to={to}
      end={to === '/pulse' || to === '/overview' || to === '/reporting'}
      className={({ isActive }) =>
        clsx(
          'flex items-center gap-3 rounded-lg px-3 py-2 text-[14.5px] font-medium transition',
          isActive ? 'bg-accent/10 font-semibold text-accent' : dim ? 'text-muted hover:bg-canvas' : 'text-ink2 hover:bg-canvas'
        )
      }
    >
      <Icon size={18} strokeWidth={2} className="shrink-0" />
      <span className="truncate">{label}</span>
      {dim && <span className="ml-auto rounded bg-warn/10 px-1.5 py-[1px] text-[11px] font-semibold text-warn">Soon</span>}
    </NavLink>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="mb-1 px-3 text-[12px] font-semibold text-muted">{title}</div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="h-[26px] w-[26px] rounded-lg bg-accent" />
      <div>
        <div className="text-[15.5px] font-semibold tracking-tight">Parivestra OS</div>
        <div className="text-[11.5px] text-muted">Internal tools · V1</div>
      </div>
    </div>
  );
}

/** Sidebar on laptops; a top bar + slide-in menu on phones. */
export default function Shell({ children }: { children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const nav = (
    <>
      <nav className="flex-1 overflow-y-auto">
        {NAV.map((g) => (
          <Section key={g.title} title={g.title}>
            {g.pages.map((p) => <Item key={p.to} to={p.to} label={p.label} icon={p.icon} />)}
          </Section>
        ))}
        <Section title="Coming soon">
          {COMING.map((p) => <Item key={p.to} to={p.to} label={p.label} icon={p.icon} dim />)}
        </Section>
      </nav>

      <div className="mt-3 border-t border-line px-2 pt-3">
        <div className="truncate text-[13.5px] font-semibold">{profile?.full_name || profile?.email}</div>
        <div className="mb-2 text-[12px] text-muted">{profile?.role}</div>
        <div className="mb-2.5"><ThemeToggle /></div>
        <button onClick={signOut} className="text-[13px] font-semibold text-muted hover:text-navy">
          Sign out
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-canvas text-navy lg:flex">
      {/* phone / tablet top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-surface px-4 py-2.5 lg:hidden">
        <button
          aria-label="Open menu"
          onClick={() => setMenuOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-[18px]"
        >
          ☰
        </button>
        <Brand />
        <div className="ml-auto"><ThemeToggle compact /></div>
      </header>

      {/* phone / tablet slide-in menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-surface px-3 py-4 shadow-xl">
            <div className="mb-5 flex items-center px-2">
              <Brand />
              <button aria-label="Close menu" onClick={() => setMenuOpen(false)} className="ml-auto text-[22px] leading-none text-muted">
                ×
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      {/* laptop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-surface px-3 py-4 lg:flex">
        <div className="mb-5 px-2">
          <Brand />
        </div>
        {nav}
      </aside>

      <main className="min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-5">
        <div className="mx-auto max-w-[1300px]">
          {children}
        </div>
      </main>
    </div>
  );
}
