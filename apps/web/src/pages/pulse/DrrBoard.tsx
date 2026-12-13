import PageTitle from '@/core/PageTitle';
import { useMemo, useState } from 'react';
import { Badge, Select } from '@/components/form';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { useQuery } from '@/lib/useQuery';
import { fetchDrrBoard, flagBehindDeals, type DrrColour } from '@/lib/pulse';
import { Button } from '@/components/form';
import { useAuth } from '@/core/auth';
import { inr, pct } from '@/lib/format';
import type { Track } from '@/lib/core';

const COLOUR_WORD: Record<DrrColour, string> = { green: 'On track', amber: 'Almost there', red: 'Behind', none: 'No target set' };
const COLOUR_TONE: Record<DrrColour, 'ok' | 'warn' | 'bad' | 'muted'> = { green: 'ok', amber: 'warn', red: 'bad', none: 'muted' };

export default function DrrBoard() {
  const board = useQuery(fetchDrrBoard);
  const { isLeadOrAdmin } = useAuth();
  const [flagMsg, setFlagMsg] = useState('');
  const [flagErr, setFlagErr] = useState<unknown>(null);
  const [track, setTrack] = useState<'all' | Track>('all');
  const [colour, setColour] = useState<'all' | DrrColour>('all');
  const rows = useMemo(() => (board.data ?? []).filter((r) =>
    (track === 'all' || r.track === track) && (colour === 'all' || r.colour === colour)
  ), [board.data, track, colour]);
  const all = board.data ?? [];
  // Same meaning as each deal's badge: money so far vs the pace expected for the days passed (only deals with a target)
  const withTarget = all.filter((r) => r.monthly_target > 0);
  const target = withTarget.reduce((sum, r) => sum + r.monthly_target, 0);
  const confirmed = withTarget.reduce((sum, r) => sum + r.confirmed_till_date, 0);
  const expected = withTarget.reduce((sum, r) => sum + r.daily_target * r.working_days_passed, 0);
  const overall = expected > 0 ? confirmed / expected : 0;
  const monthDone = target > 0 ? confirmed / target : 0;
  const noTargetMoney = all.filter((r) => r.monthly_target <= 0).reduce((sum, r) => sum + r.confirmed_till_date, 0);
  const redCount = all.filter((r) => r.colour === 'red').length;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <PageTitle to="/pulse" />
      </div>
      {board.error !== null && <ErrorBox error={board.error} />}
      {flagErr !== null && <ErrorBox error={flagErr} />}
      {isLeadOrAdmin && <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink2">
        <Button variant="ghost" className="!py-1.5" onClick={async () => { setFlagErr(null); try { const n = await flagBehindDeals(); setFlagMsg(n ? `${n} recovery task${n > 1 ? 's' : ''} created` : 'Every behind deal already has a task'); } catch (x) { setFlagErr(x); } }}>Check behind deals now</Button>
        <span>{flagMsg || 'Runs by itself every morning at 10. Creates a recovery task for each “Behind” deal that has none.'}</span>
      </div>}
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Stat label="Target this month" value={inr(target)} />
        <Stat label="Confirmed so far" value={inr(confirmed)} sub={noTargetMoney > 0 ? `+ ${inr(noTargetMoney)} from deals with no target` : `across ${withTarget.length} deals with a target`} />
        <Stat label="On pace for today" value={pct(overall)} sub={`${pct(monthDone)} of the full month done`} tone={overall >= 1 ? 'ok' : overall >= 0.8 ? 'warn' : 'bad'} />
        <Stat label="Deals behind" value={String(redCount)} tone={redCount ? 'bad' : 'ok'} />
      </div>
      <Card title="All deals this month" right={<div className="flex gap-2">
        <Select value={track} onChange={(e) => setTrack(e.target.value as typeof track)} className="!w-28 !py-1">
          <option value="all">All types</option><option value="core">Core</option><option value="games">Games</option><option value="media">Media</option>
        </Select>
        <Select value={colour} onChange={(e) => setColour(e.target.value as typeof colour)} className="!w-28 !py-1">
          <option value="all">All deals</option><option value="red">Behind</option><option value="amber">Almost there</option><option value="green">On track</option><option value="none">No target set</option>
        </Select>
      </div>}>
        {board.loading && !board.data ? <Empty>Loading deal performance…</Empty> : rows.length === 0 ? <Empty>No deals match. Set a monthly target for a deal to start tracking.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] border-collapse">
              <thead><tr className="border-b border-line text-left text-[12.5px] font-semibold text-muted">
                <th className="pb-2 pr-3">Deal</th><th className="pb-2 pr-3">Owner</th><th className="pb-2 pr-3">Status</th><th className="pb-2 pr-3">Month target</th><th className="pb-2 pr-3">Should earn per day</th><th className="pb-2 pr-3">Received per day</th><th className="pb-2 pr-3">Still to earn</th><th className="pb-2 pr-3">Needed per day now</th><th className="pb-2">Month-end estimate</th>
              </tr></thead>
              <tbody className="text-[13px] text-ink2">
                {rows.map((r) => <tr key={r.deal_id} className="border-b border-line/60 last:border-0">
                  <td className="py-2.5 pr-3"><div className="font-semibold text-navy">{r.brand_name} × {r.partner_name}</div><div className="mt-0.5 text-[11px] text-muted">{r.track}{r.deal_status !== 'live' && <span className="ml-1.5 rounded bg-warn/10 px-1.5 py-px font-semibold text-warn">{r.deal_status}</span>}</div></td>
                  <td className="py-2.5 pr-3">{r.owner_name}</td>
                  <td className="py-2.5 pr-3"><Badge tone={COLOUR_TONE[r.colour]}>{COLOUR_WORD[r.colour]}{r.colour !== 'none' && ` · ${pct(r.pct_achieved)}`}</Badge></td>
                  <td className="py-2.5 pr-3 tabular-nums">{inr(r.monthly_target)}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.daily_target)}</td><td className="py-2.5 pr-3 tabular-nums font-semibold">{inr(r.drr)}</td>
                  <td className="py-2.5 pr-3 tabular-nums">{r.above_target > 0 ? <span className="font-semibold text-ok">Above by {inr(r.above_target)}</span> : inr(r.gap)}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.required_drr)}</td><td className="py-2.5 tabular-nums">{inr(r.projection)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[11.5px] text-muted">How it works: “Received per day” = money confirmed in Money received so far ÷ working days passed (Mon–Sat). On track = 100% or more of target pace, Almost there = 80–99%, Behind = below 80%. Money not yet checked by finance is not counted. (Team term: DRR = daily run rate.)</p>
    </div>
  );
}
