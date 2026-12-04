import { useState, type FormEvent } from 'react';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import {
  createDeal,
  createParty,
  fetchActors,
  fetchDeals,
  fetchParties,
  updateDeal,
  type DealStatus,
  type PayoutModel,
  type Track,
} from '@/lib/core';
import { useQuery } from '@/lib/useQuery';

const TAGS = ['brand', 'marketplace', 'coupon', 'affiliate_network', 'agency', 'individual', 'survey_app'];
const STATUS_TONE = { live: 'ok', prospect: 'agent', paused: 'warn', ended: 'muted' } as const;

export default function Deals() {
  const { isLeadOrAdmin } = useAuth();
  const deals = useQuery(fetchDeals);
  const parties = useQuery(fetchParties);
  const actors = useQuery(fetchActors);
  const [track, setTrack] = useState<'all' | Track>('all');
  const [status, setStatus] = useState<'all' | DealStatus>('all');
  const [dealOpen, setDealOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  const partyName = (id: string | null) => (parties.data ?? []).find((p) => p.id === id)?.name ?? '—';
  const actorName = (id: string | null) => (actors.data ?? []).find((a) => a.id === id)?.display_name ?? '—';
  const rows = (deals.data ?? []).filter(
    (d) => (track === 'all' || d.track === track) && (status === 'all' || d.status === status)
  );

  const refresh = () => {
    deals.refetch();
    parties.refetch();
  };

  if (deals.error) return <ErrorBox error={deals.error} />;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Deals & parties</h1>
          <p className="mt-0.5 text-[13.5px] text-muted">
            One deal = one brand (who pays) × one partner (who delivers). Every tool hangs off these IDs.
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={() => setPartyOpen(true)}>
            + Party
          </Button>
          {isLeadOrAdmin && <Button onClick={() => setDealOpen(true)}>+ Deal</Button>}
        </div>
      </div>

      {err !== null && <ErrorBox error={err} />}

      <Card
        title="Deals"
        right={
          <div className="flex gap-2">
            <Select value={track} onChange={(e) => setTrack(e.target.value as typeof track)} className="!w-28 !py-1">
              <option value="all">All tracks</option>
              <option value="core">Core</option>
              <option value="games">Games</option>
              <option value="media">Media</option>
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="!w-28 !py-1">
              <option value="all">All status</option>
              <option value="live">Live</option>
              <option value="prospect">Prospect</option>
              <option value="paused">Paused</option>
              <option value="ended">Ended</option>
            </Select>
          </div>
        }
      >
        {rows.length === 0 ? (
          <Empty>{deals.loading ? 'Loading…' : 'Koi deal nahi. "+ Deal" se pehla deal banao.'}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-line text-left text-[11px] font-bold tracking-wider text-muted">
                  <th className="pb-2 pr-2">BRAND (DEMAND)</th>
                  <th className="pb-2 pr-2">PARTNER (SUPPLY)</th>
                  <th className="pb-2 pr-2">VIA</th>
                  <th className="pb-2 pr-2">TYPE · PAYOUT</th>
                  <th className="pb-2 pr-2">OWNER</th>
                  <th className="pb-2 pr-2">TRACK</th>
                  <th className="pb-2 pr-2">PATE CODE</th>
                  <th className="pb-2">STATUS</th>
                </tr>
              </thead>
              <tbody className="text-[13px] text-[#40506B]">
                {rows.map((d) => (
                  <tr key={d.id} className="border-b border-line/60 last:border-0">
                    <td className="py-2 pr-2 font-semibold text-navy">{partyName(d.brand_id)}</td>
                    <td className="py-2 pr-2">{partyName(d.partner_id)}</td>
                    <td className="py-2 pr-2 text-muted">{partyName(d.via_id)}</td>
                    <td className="py-2 pr-2">
                      {d.campaign_type ?? '—'} · <b>{d.payout_model}</b>
                    </td>
                    <td className="py-2 pr-2">{actorName(d.owner_actor_id)}</td>
                    <td className="py-2 pr-2">
                      <Badge tone={d.track === 'core' ? 'muted' : 'accent'}>{d.track}</Badge>
                    </td>
                    <td className="py-2 pr-2 font-mono text-[12.5px]">{d.client_code ?? '—'}</td>
                    <td className="py-2">
                      {isLeadOrAdmin ? (
                        <select
                          value={d.status}
                          onChange={async (e) => {
                            try {
                              await updateDeal(d.id, { status: e.target.value as DealStatus });
                              deals.refetch();
                            } catch (error) {
                              setErr(error);
                            }
                          }}
                          className="rounded border border-line bg-white px-1.5 py-0.5 text-[12.5px]"
                        >
                          <option value="prospect">prospect</option>
                          <option value="live">live</option>
                          <option value="paused">paused</option>
                          <option value="ended">ended</option>
                        </select>
                      ) : (
                        <Badge tone={STATUS_TONE[d.status]}>{d.status}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Parties" right="a party is a client in one deal and a vendor in another">
        <div className="flex flex-wrap gap-2">
          {(parties.data ?? []).map((p) => (
            <span key={p.id} className="rounded-lg border border-line px-2.5 py-1.5 text-[13px]">
              <b className="text-navy">{p.name}</b>
              <span className="ml-1.5 text-muted">{p.tags.join(', ') || 'untagged'}</span>
            </span>
          ))}
          {(parties.data ?? []).length === 0 && <Empty>No parties yet.</Empty>}
        </div>
      </Card>

      <PartyModal open={partyOpen} onClose={() => setPartyOpen(false)} onSaved={refresh} />
      <DealModal
        open={dealOpen}
        onClose={() => setDealOpen(false)}
        onSaved={refresh}
        parties={parties.data ?? []}
        owners={(actors.data ?? []).filter((a) => a.kind === 'person')}
      />
    </div>
  );
}

function PartyModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [tag, setTag] = useState('brand');
  const [industry, setIndustry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createParty({ name, tags: [tag], industry });
      setName('');
      setIndustry('');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title="Add party" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div>
          <Label>NAME</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Myntra, Hyzzo…" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>TYPE</Label>
            <Select value={tag} onChange={(e) => setTag(e.target.value)}>
              {TAGS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>INDUSTRY</Label>
            <Input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Fashion e-commerce" />
          </div>
        </div>
        {error !== null && <ErrorBox error={error} />}
        <Button type="submit" disabled={busy}>
          Save party
        </Button>
      </form>
    </Modal>
  );
}

function DealModal({
  open,
  onClose,
  onSaved,
  parties,
  owners,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  parties: { id: string; name: string }[];
  owners: { id: string; display_name: string }[];
}) {
  const [form, setForm] = useState({
    brand_id: '',
    partner_id: '',
    via_id: '',
    campaign_type: '',
    payout_model: 'CPS' as PayoutModel,
    owner_actor_id: '',
    track: 'core' as Track,
    client_code: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.brand_id === form.partner_id) {
      setError(new Error('Brand aur partner alag hone chahiye'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createDeal({
        brand_id: form.brand_id,
        partner_id: form.partner_id,
        via_id: form.via_id || null,
        campaign_type: form.campaign_type || null,
        payout_model: form.payout_model,
        owner_actor_id: form.owner_actor_id || null,
        status: 'live',
        track: form.track,
        client_code: form.client_code || null,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const partyOptions = parties.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
    </option>
  ));

  return (
    <Modal open={open} title="Add deal" onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div>
          <Label>BRAND · WHO PAYS</Label>
          <Select value={form.brand_id} onChange={(e) => set('brand_id', e.target.value)} required>
            <option value="">Select</option>
            {partyOptions}
          </Select>
        </div>
        <div>
          <Label>PARTNER · WHO DELIVERS</Label>
          <Select value={form.partner_id} onChange={(e) => set('partner_id', e.target.value)} required>
            <option value="">Select</option>
            {partyOptions}
          </Select>
        </div>
        <div>
          <Label>VIA NETWORK (OPTIONAL)</Label>
          <Select value={form.via_id} onChange={(e) => set('via_id', e.target.value)}>
            <option value="">—</option>
            {partyOptions}
          </Select>
        </div>
        <div>
          <Label>CAMPAIGN TYPE</Label>
          <Input value={form.campaign_type} onChange={(e) => set('campaign_type', e.target.value)} placeholder="coupons, cps, cpm…" />
        </div>
        <div>
          <Label>PAYOUT MODEL</Label>
          <Select value={form.payout_model} onChange={(e) => set('payout_model', e.target.value)}>
            {['CPS', 'CPA', 'CPL', 'fixed', 'other'].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label>OWNER</Label>
          <Select value={form.owner_actor_id} onChange={(e) => set('owner_actor_id', e.target.value)}>
            <option value="">—</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.display_name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label>TRACK</Label>
          <Select value={form.track} onChange={(e) => set('track', e.target.value)}>
            <option value="core">core</option>
            <option value="games">games</option>
            <option value="media">media</option>
          </Select>
        </div>
        <div>
          <Label>PATE CLIENT CODE</Label>
          <Input value={form.client_code} onChange={(e) => set('client_code', e.target.value)} placeholder="CL-0001" />
        </div>
        {error !== null && (
          <div className="col-span-2">
            <ErrorBox error={error} />
          </div>
        )}
        <Button type="submit" disabled={busy} className="col-span-2">
          Save deal
        </Button>
      </form>
    </Modal>
  );
}
