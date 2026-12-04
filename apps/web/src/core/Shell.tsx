import PageHelp from './PageHelp';
import clsx from 'clsx';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/core/auth';
import { MODULES } from '@/core/modules';

const ICONS: Record<string, string> = {
  '/overview': '🏠', '/tasks': '✅', '/deals': '🤝', '/people': '👥',
  '/brain/feedback': '🎯', '/brain/improvement': '📈', '/brain/insights': '💡', '/brain/entities': '🗂️',
  '/pulse': '🚦', '/pulse/entries': '🧾', '/pulse/targets': '🎯',
  '/eod': '📝', '/workflows': '🔀', '/dsp': '📣',
};

function Item({ to, children, dim }: { to: string; children: ReactNode; dim?: boolean }) {
  return (
    <NavLink
      to={to}
      end={to === '/eod' ? false : undefined}
      className={({ isActive }) =>
        clsx(
          'flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[14px] font-medium lg:py-2',
          isActive ? 'bg-navy text-white' : dim ? 'text-muted hover:bg-canvas' : 'text-[#40506B] hover:bg-canvas'
        )
      }
    >
      {ICONS[to] && <span className="w-5 text-center text-[15px]">{ICONS[to]}</span>}
      {children}
    </NavLink>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 px-2.5 text-[11px] font-bold tracking-[0.12em] text-muted">{title}</div>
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
  const live = MODULES.filter((m) => m.status === 'live');
  const coming = MODULES.filter((m) => m.status === 'coming');

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const nav = (
    <>
      <nav className="flex-1 overflow-y-auto">
        <Section title="CORE">
          <Item to="/overview">Overview</Item>
          <Item to="/tasks">Task board</Item>
          <Item to="/deals">Deals & parties</Item>
          <Item to="/people">People & agents</Item>
        </Section>

        {live.map((m) => (
          <Section key={m.key} title={m.name.toUpperCase()}>
            {m.links.map((l) => (
              <Item key={l.to} to={l.to}>
                {l.label}
              </Item>
            ))}
          </Section>
        ))}

        {coming.length > 0 && (
          <Section title="COMING IN V1">
            {coming.map((m) => (
              <Item key={m.key} to={`/module/${m.key}`} dim>
                <span className="h-1.5 w-1.5 rounded-full bg-warn" />
                {m.name}
              </Item>
            ))}
          </Section>
        )}
      </nav>

      <div className="mt-3 border-t border-line px-2 pt-3">
        <div className="truncate text-[13.5px] font-semibold">{profile?.full_name || profile?.email}</div>
        <div className="mb-2 text-[12px] text-muted">{profile?.role}</div>
        <button onClick={signOut} className="text-[13px] font-semibold text-muted hover:text-navy">
          Sign out
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-canvas text-navy lg:flex">
      {/* phone / tablet top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-white px-4 py-2.5 lg:hidden">
        <button
          aria-label="Open menu"
          onClick={() => setMenuOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-[18px]"
        >
          ☰
        </button>
        <Brand />
      </header>

      {/* phone / tablet slide-in menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy/40" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white px-3 py-4 shadow-xl">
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
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-white px-3 py-4 lg:flex">
        <div className="mb-5 px-2">
          <Brand />
        </div>
        {nav}
      </aside>

      <main className="min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-5">
        <div className="mx-auto max-w-[1300px]">
          <PageHelp />
          {children}
        </div>
      </main>
    </div>
  );
}
