import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/core/auth';
import Shell from '@/core/Shell';
import Login from '@/pages/Login';
import Overview from '@/pages/core/Overview';
import Deals from '@/pages/core/Deals';
import People from '@/pages/core/People';
import Tasks from '@/pages/core/Tasks';
import ComingSoon from '@/pages/ComingSoon';
// Brain (Arya)
import Entities from '@/pages/brain/Entities';
import FeedbackLoop from '@/pages/brain/FeedbackLoop';
import Improvement from '@/pages/brain/Improvement';
import Insights from '@/pages/brain/Insights';
// Pulse Revenue (Sneha)
import DrrBoard from '@/pages/pulse/DrrBoard';
import RevenueEntries from '@/pages/pulse/RevenueEntries';
import Targets from '@/pages/pulse/Targets';
// Agents, humans & workflows (Ramsha)
import Workflows from '@/pages/agents/Workflows';
// DSP (Anuradha)
import Dsp from '@/pages/dsp/Dsp';
import LeadFinder from '@/pages/scouting/LeadFinder';
import Snapshot from '@/pages/reporting/Snapshot';
import StreamDetail from '@/pages/reporting/StreamDetail';
import MasterView from '@/pages/reporting/MasterView';
import Reports from '@/pages/reporting/Reports';
import Setup from '@/pages/reporting/Setup';
import Guide from '@/pages/reporting/Guide';
// EOD + SLM (Shravani)
import EodRoutes from '@/features/eod/routes';

export default function App() {
  const { session, loading } = useAuth();

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-[13.5px] text-muted">Loading…</div>;
  }
  if (!session) return <Login />;

  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Navigate to="/overview" replace />} />
        <Route path="/overview" element={<Overview />} />
        <Route path="/deals" element={<Deals />} />
        <Route path="/people" element={<People />} />
        <Route path="/tasks" element={<Tasks />} />

        {/* Brain · Arya */}
        <Route path="/brain" element={<Navigate to="/brain/feedback" replace />} />
        <Route path="/brain/feedback" element={<FeedbackLoop />} />
        <Route path="/brain/improvement" element={<Improvement />} />
        <Route path="/brain/insights" element={<Insights />} />
        <Route path="/brain/entities" element={<Entities />} />

        {/* Pulse Revenue · Sneha */}
        <Route path="/pulse" element={<DrrBoard />} />
        <Route path="/pulse/entries" element={<RevenueEntries />} />
        <Route path="/pulse/targets" element={<Targets />} />

        {/* EOD + SLM · Shravani */}
        <Route path="/eod/*" element={<EodRoutes />} />

        {/* Agents, humans & workflows · Ramsha */}
        <Route path="/workflows" element={<Workflows />} />

        {/* DSP · Anuradha */}
        <Route path="/dsp" element={<Dsp />} />
        <Route path="/scouting" element={<LeadFinder />} />
        <Route path="/reporting" element={<Snapshot />} />
        <Route path="/reporting/master" element={<MasterView />} />
        <Route path="/reporting/reports" element={<Reports />} />
        <Route path="/reporting/accounts" element={<Navigate to="/reporting/setup" replace />} />
        <Route path="/reporting/setup" element={<Setup />} />
        <Route path="/reporting/guide" element={<Guide />} />
        <Route path="/reporting/:id" element={<StreamDetail />} />

        {/* ───── MODULE ROUTES ─────────────────────────────────────────────
            Add your module's routes here, then set status: 'live' in
            src/core/modules.ts. Example:
              <Route path="/pulse" element={<PulseBoard />} />
           ──────────────────────────────────────────────────────────────── */}

        <Route path="/module/:key" element={<ComingSoon />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </Shell>
  );
}
