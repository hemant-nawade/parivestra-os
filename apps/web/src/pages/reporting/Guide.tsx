import PageTitle from '@/core/PageTitle';
import { Link } from 'react-router-dom';
import { ArrowRight, Database, FileSpreadsheet, MoreHorizontal, Smartphone } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui';

interface TypeInfo {
  n: number; name: string; icon: LucideIcon; what: string; how: string;
  examples: string; fill: string[]; status: { text: string; tone: 'ok' | 'warn' };
}

const TYPES: TypeInfo[] = [
  {
    n: 1, name: 'Sheet to sheet', icon: FileSpreadsheet,
    what: 'The client shares a Google Sheet with every sale. We pick out each vendor’s rows and put them in the vendor’s sheet.',
    how: 'Client sheet → filter by the vendor’s unique ID → vendor’s % → vendor sheet',
    examples: 'Hypd (Meesho, Amazon), LehLah (Nykaa)',
    fill: ['Client sheet link + tab name', 'Which column has the date, unique ID and commission', 'What % the client gives us (Hypd = 70%)', 'Each vendor: unique IDs, % of our share, vendor sheet link'],
    status: { text: 'Runs by itself from the Setup page', tone: 'ok' },
  },
  {
    n: 2, name: 'CRM to sheet / MMP', icon: Database,
    what: 'The client has its own dashboard or CRM (no sheet). Someone exports the data from there, and from that point it works like Type 1.',
    how: 'Client dashboard → export → same flow as Type 1',
    examples: 'Hypd Storefront, Tomhill (UpPromote dashboards)',
    fill: ['Dashboard link', 'Who exports, and how often', 'Vendors with unique IDs and %'],
    status: { text: 'Export is manual for now', tone: 'warn' },
  },
  {
    n: 3, name: 'MMP to sheet / email', icon: Smartphone,
    what: 'App installs and events come from AppsFlyer (the MMP). Each vendor has a PID; we count its paid events × the rate and send the vendor a report by email.',
    how: 'AppsFlyer API → count per PID × ₹ rate → vendor email / sheet',
    examples: 'PhonePe, Snapdeal, Jar, EaseMyTrip, Google',
    fill: ['AppsFlyer app + paid event name', '₹ rate per event', 'Each vendor: PIDs and email'],
    status: { text: 'AppsFlyer connector in progress (Arya)', tone: 'warn' },
  },
  {
    n: 4, name: 'Misc', icon: MoreHorizontal,
    what: 'Anything that does not fit 1–3: PDFs, a one-off file, a partner who sends numbers on WhatsApp or mail.',
    how: 'Load the CSV on the account page → same split by unique ID',
    examples: 'One-off campaigns',
    fill: ['Account name', 'Vendors with unique IDs and %', 'Load the file on the account page when it arrives'],
    status: { text: 'Manual CSV upload', tone: 'warn' },
  },
];

const WORDS: [string, string][] = [
  ['Client (demand)', 'The company that pays us: Hypd, LehLah, PhonePe…'],
  ['Vendor (supply / partner)', 'Who runs the ads and gets a commission from us: Affalliances, Appmonetise…'],
  ['Unique ID', 'The username, click ID, tracking ID or PID in the client data that tells us which vendor made the sale. Capitals and spaces don’t matter.'],
  ['Client gives us %', 'Our share of the commission in the client sheet. Hypd gives us 70%.'],
  ['Vendor gets %', 'Of OUR share. ₹100 in the sheet → we get ₹70 → vendor at 50% gets ₹35, we keep ₹35.'],
  ['MRR / WRR / DRR', 'Commission this month / last 7 days / per working day this month (Mon–Sat, minus holidays, same as Deal health).'],
  ['MRC / WRC / DRC', 'Same, but only what we keep.'],
  ['✅ / ❌', 'Did today’s automatic run work for this client or vendor. Hover ❌ to see why.'],
];

export default function Guide() {
  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/reporting/guide" />

      <section className="rounded-2xl border border-accent/25 bg-accent/5 p-4">
        <h2 className="text-[16px] font-bold tracking-tight">How money flows</h2>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[14px] font-semibold text-navy">
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">Client pays commission</span>
          <ArrowRight size={16} className="text-muted" />
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">We get our share (e.g. 70%)</span>
          <ArrowRight size={16} className="text-muted" />
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">Vendor gets its % of our share</span>
          <ArrowRight size={16} className="text-muted" />
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">We keep the rest</span>
        </div>
        <p className="mt-2 text-[13.5px] text-ink2">
          Every account is one of four types, depending on <b>how the client’s data reaches us</b>. The type only changes the first step;
          after that every account is split by unique ID in the same way.
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {TYPES.map((t) => (
          <Card key={t.n}>
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><t.icon size={20} /></span>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">Type {t.n}</div>
                <h3 className="text-[17px] font-bold tracking-tight">{t.name}</h3>
              </div>
              <span className={`ml-auto rounded-full px-2 py-[2px] text-[12px] font-semibold ${t.status.tone === 'ok' ? 'bg-ok/10 text-ok' : 'bg-warn/10 text-warn'}`}>{t.status.text}</span>
            </div>
            <p className="mt-3 text-[14px] text-ink2">{t.what}</p>
            <div className="mt-3 rounded-lg bg-soft px-3 py-2 font-mono text-[12.5px] text-navy">{t.how}</div>
            <div className="mt-3 text-[13.5px]"><span className="font-semibold">Examples: </span><span className="text-ink2">{t.examples}</span></div>
            <div className="mt-3">
              <div className="text-[13.5px] font-semibold">What to fill</div>
              <ul className="ml-4 mt-1 list-disc space-y-0.5 text-[13.5px] text-ink2">
                {t.fill.map((f) => <li key={f}>{f}</li>)}
              </ul>
            </div>
          </Card>
        ))}
      </div>

      <Card title="Words used in Reporting">
        <dl className="grid gap-x-6 gap-y-2.5 md:grid-cols-2">
          {WORDS.map(([w, d]) => (
            <div key={w}>
              <dt className="text-[13.5px] font-semibold">{w}</dt>
              <dd className="text-[13.5px] text-ink2">{d}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Adding a new account in 3 steps">
        <ol className="ml-4 list-decimal space-y-1.5 text-[14px] text-ink2">
          <li>Work out the type above (how does the client send data?).</li>
          <li>Go to <Link to="/reporting/setup" className="font-semibold text-accent">Setup (client → vendor)</Link> and link the client sheet, with the columns and what % the client gives us.</li>
          <li>Add each vendor: unique IDs, % of our share, vendor sheet. From the next morning it runs by itself, and the numbers also go to the Dashboard, Master view and the Brain.</li>
        </ol>
      </Card>
    </div>
  );
}
