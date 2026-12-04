import PageTitle from '@/core/PageTitle';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import clsx from 'clsx';
import Blockers from './pages/Blockers';
import DailyPlan from './pages/DailyPlan';
import EodDashboard from './pages/EodDashboard';
import History from './pages/History';
import Leave from './pages/Leave';
import SubmitEod from './pages/SubmitEod';

const NAV = [
  ['/eod', 'Today', true], ['/eod/plan', '1. Plan my day'], ['/eod/submit', '2. Report my day'],
  ['/eod/blockers', 'Problems'], ['/eod/leave', 'Leave'], ['/eod/history', 'Past reports'],
] as const;

/** Mount at /eod/* inside the Pulse shell. */
export default function EodRoutes() {
  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/eod" />
      <nav aria-label="EOD" className="flex gap-1 overflow-x-auto border-b border-line pb-2">
        {NAV.map(([to, label, end]) => (
          <NavLink key={to} to={to} end={!!end} className={({ isActive }) =>
            clsx('whitespace-nowrap rounded-md px-3 py-2 text-[14px] font-medium', isActive ? 'bg-accent text-white' : 'text-[#55688B] hover:bg-canvas')}>
            {label}
          </NavLink>
        ))}
      </nav>
      <div>
        <Routes>
          <Route index element={<EodDashboard />} />
          <Route path="plan" element={<DailyPlan />} />
          <Route path="submit" element={<SubmitEod />} />
          <Route path="blockers" element={<Blockers />} />
          <Route path="leave" element={<Leave />} />
          <Route path="history" element={<History />} />
          <Route path="*" element={<Navigate to="/eod" replace />} />
        </Routes>
      </div>
    </div>
  );
}
