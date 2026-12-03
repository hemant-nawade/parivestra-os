import { useMemo, useState } from 'react';
import { Badge, Select } from '@/components/form';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { useQuery } from '@/lib/useQuery';
import { fetchDrrBoard, type DrrColour } from '@/lib/pulse';
import { inr, pct } from '@/lib/format';
import type { Track } from '@/lib/core';

const COLOUR_TONE: Record<DrrColour, 'ok' | 'warn' | 'bad' | 'muted'> = { green: 'ok', amber: 'warn', red: 'bad', none: 'muted' };

export default function DrrBoard() {
  const board = useQuery(fetchDrrBoard);
  const [track, setTrack] = useState<'all' | Track>('all');
  const [colour, setColour] = useState<'all' | DrrColour>('all');
  const rows = useMemo(() => (board.data ?? []).filter((r) =>
    (track === 'all' || r.track === track) && (colour === 'all' || r.colour === colour)
  ), [board.data, track, colour]);
  const all = board.data ?? [];
  const target = all.reduce((sum, r) => sum + r.monthly_target, 0);
  const confirmed = all.reduce((sum, r) => sum + r.confirmed_till_date, 0);
  const overall = target > 0 ? confirmed / target : 0;
  const redCount = all.filter((r) => r.colour === 'red').length;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Pulse · DRR Board</h1>
        <p className="mt-0.5 text-[12px] text-muted">Current-month revenue pace against each live deal's monthly target.</p>
      </div>
      {board.error !== null && <ErrorBox error={board.error} />}
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Stat label="TOTAL MONTHLY TARGET" value={inr(target)} />
        <Stat label="CONFIRMED REVENUE" value={inr(confirmed)} sub={`${all.length} live deals`} />
        <Stat label="ACHIEVED OF MONTH TARGET" value={pct(overall)} tone={overall >= 1 ? 'ok' : overall >= 0.8 ? 'warn' : 'bad'} />
        <Stat label="RED DEALS" value={String(redCount)} tone={redCount ? 'bad' : 'ok'} />
      </div>
      <Card title="Deal performance" right={<div className="flex gap-2">
        <Select value={track} onChange={(e) => setTrack(e.target.value as typeof track)} className="!w-28 !py-1">
          <option value="all">All tracks</option><option value="core">Core</option><option value="games">Games</option><option value="media">Media</option>
        </Select>
        <Select value={colour} onChange={(e) => setColour(e.target.value as typeof colour)} className="!w-28 !py-1">
          <option value="all">All colours</option><option value="green">Green</option><option value="amber">Amber</option><option value="red">Red</option><option value="none">No target</option>
        </Select>
      </div>}>
        {board.loading && !board.data ? <Empty>Loading deal performance…</Empty> : rows.length === 0 ? <Empty>No live deals match these filters. Add a target to a live deal to start tracking.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] border-collapse">
              <thead><tr className="border-b border-line text-left text-[9.5px] font-bold tracking-wider text-muted">
                <th className="pb-2 pr-3">BRAND × PARTNER</th><th className="pb-2 pr-3">OWNER</th><th className="pb-2 pr-3">TARGET</th><th className="pb-2 pr-3">DAILY TARGET</th><th className="pb-2 pr-3">DRR</th><th className="pb-2 pr-3">PACE</th><th className="pb-2 pr-3">GAP</th><th className="pb-2 pr-3">REQUIRED DRR</th><th className="pb-2">PROJECTION</th>
              </tr></thead>
              <tbody className="text-[11.5px] text-[#40506B]">
                {rows.map((r) => <tr key={r.deal_id} className="border-b border-line/60 last:border-0">
                  <td className="py-2.5 pr-3"><div className="font-semibold text-navy">{r.brand_name} × {r.partner_name}</div><div className="mt-0.5 text-[9.5px] text-muted">{r.track}</div></td>
                  <td className="py-2.5 pr-3">{r.owner_name}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.monthly_target)}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.daily_target)}</td><td className="py-2.5 pr-3 tabular-nums font-semibold">{inr(r.drr)}</td>
                  <td className="py-2.5 pr-3"><Badge tone={COLOUR_TONE[r.colour]}>{r.colour === 'none' ? 'no target yet' : `${pct(r.pct_achieved)} · ${r.colour}`}</Badge></td>
                  <td className="py-2.5 pr-3 tabular-nums">{inr(r.gap)}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.required_drr)}</td><td className="py-2.5 tabular-nums">{inr(r.projection)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[10px] text-muted">DRR = confirmed revenue ÷ working days passed. Pace compares DRR with the monthly target's daily run rate. Pending reports are excluded until Finance/Lead/Admin confirms them.</p>
    </div>
  );
}
