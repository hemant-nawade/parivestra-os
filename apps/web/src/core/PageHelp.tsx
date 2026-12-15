import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/** Plain-language help shown at the top of every page. One place to edit the wording. */
interface Help {
  what: string;
  steps: string[];
  terms?: [string, string][];
}

const HELP: [string, Help][] = [
  ['/tasks', { what: '', steps: ['Pick “My tasks” at the top to see only your work', 'Use the small menu on a task to move it to In progress or Done'], terms: [['AI ·', 'the task is done by an AI agent'], ['P1', 'most urgent']] }],
  ['/deals', { what: '', steps: ['Click “+ Company” to add a brand or partner', 'Click “+ New deal” to join a brand with a partner'], terms: [['Area', 'Core, Games or Media'], ['PATE code', 'the client code used in the PATE Portal']] }],
  ['/people', { what: '', steps: ['An admin can change someone’s role from the menu next to their name', 'Click “+ AI agent” to add a new AI helper', 'Click “Switch off” to stop an AI agent at once'], terms: [['member', 'does own work'], ['lead', 'approves and sets targets'], ['finance', 'checks money'], ['admin', 'can do everything']] }],
  ['/pulse/entries', { what: '', steps: ['Click “+ Add money received”, pick the deal, enter the amount and attach proof', 'Finance or a lead presses Confirm or Reject', 'Made a mistake? Press “Fix mistake” and add a correction'], terms: [['Rule', 'the person who adds an amount cannot confirm it']] }],
  ['/pulse/targets', { what: '', steps: ['Pick the month', 'Choose a deal, type the target and press “Save target”'] }],
  ['/pulse', { what: '', steps: ['Look at “Deals behind” first', 'Pick “Behind” in the filter to see only those deals'] }],
  ['/eod/plan', { what: '', steps: ['Write the task and the deadline', 'Write the number you expect to reach', 'Press “Add to plan”'] }],
  ['/eod/submit', { what: '', steps: ['Write your day in normal words, with numbers and where they came from', 'Add tasks and anything stopping your work', 'Press “Submit report”'] }],
  ['/eod/blockers', { what: '', steps: ['Write what is stopping your work and how urgent it is', 'Press “Mark fixed” when it is solved'] }],
  ['/eod/leave', { what: '', steps: ['Choose the type and dates', 'Press “Request leave”. Your lead approves it here'] }],
  ['/eod/history', { what: '', steps: ['Choose the dates', 'Click a report to open it'] }],
  ['/eod', { what: '', steps: ['Morning: open “1. Plan my day”', 'Evening: open “2. Report my day”'] }],
  ['/workflows', { what: '', steps: ['Press “Start” on a process and say what it is for', 'When a step needs you, press “Approve / reject”', 'Press “+ New process” to build your own'], terms: [['Rule', 'anything that messages a client or moves money needs a person to approve']] }],
  ['/brain/feedback', { what: '', steps: ['Check “Average accuracy” at the top', '“Guess was over” means we expected more than we got'] }],
  ['/brain/improvement', { what: '', steps: ['See who is improving in the first table', 'A lead presses “Approve lesson” to start using a suggested lesson'] }],
  ['/brain/insights', { what: '', steps: ['Red means risk, green means opportunity', 'Every alert shows the proof it is based on'] }],
  ['/brain/entities', { what: '', steps: ['Type a name in the search box', 'Click a profile to see its facts'] }],
  ['/reporting/guide', { what: '', steps: ['Find which type your account is (how the client sends data)', 'Read “What to fill” for that type', 'Go to Setup and add it'] }],
  ['/reporting/setup', { what: '', steps: ['Add client sheet: client, account, sheet link, tab, and what % the client gives us', 'Add vendor under it: name, its unique IDs (username / click ID), its % of our share, its sheet link', 'Done. Every day, at each account’s run time, the data goes to each vendor by itself; ✅ / ❌ shows how the last run went. AppsFlyer apps: pick “Data comes from AppsFlyer” and give the app ID, paid event and ₹ per event'], terms: [['Unique ID', 'username, click ID or tracking ID that tells us which vendor made the sale'], ['Vendor gets %', 'of our share, e.g. Hypd gives us 70%, vendor gets 50% of that']] }],
  ['/reporting/master', { what: '', steps: ['Pick Today, Last 7 days or This month at the top', 'Click a client row to open it down to each PID', 'Click a cell to see that partner’s PIDs or change its %'], terms: [['Cell', 'commission going to that partner · its % · orders'], ['·', 'this partner is not on this account']] }],
  ['/reporting/reports', { what: '', steps: ['Find the report (client → partner)', 'View CSV to see or download the rows for any dates', 'Email to switch on automatic sending: who, how often, what time'] }],
  ['/reporting/accounts', { what: '', steps: ['Add the demand account first: client, sub-account, type, input source', 'Then add each supply partner under it: name, PIDs, %, partner sheet'] }],
  ['/reporting', { what: '', steps: ['Top cards: this month’s commission, week vs last week, largest client, what we pass to vendors, and how many feeds are up to date', 'Clients tab: money coming in per client for yesterday, this week and this month (switch between commission and what we keep)', 'Vendors tab: what each vendor gets from us. Switching accounts on or off and changing % is done on Setup'], terms: [['Per day', 'this month ÷ working days so far (Mon–Sat, minus holidays)'], ['Data till', 'the last date we have data for; red/orange means the feed is late']] }],
  ['/scouting', { what: '', steps: ['Press “Add a lead”, paste the post link and its text, then Save', 'Pick an owner and move the lead: New → Reviewed → Contacted → Won / Lost', 'Press “Make company + task” to add the company and a follow-up task'], terms: [['Clearly asking', 'the post says “looking for”, “need partners”, “DM me”…'], ['Risky category', 'betting, crypto or forex: check with a lead first']] }],
  ['/dsp', { what: '', steps: ['Tab 1: save which ad channels suit an industry', 'Tab 2: click a missing brand, then “Make a task”', 'Tab 3: add an ad campaign and update its numbers'], terms: [['Return', 'money earned for every ₹1 spent on ads (3x or more is good)']] }],
];

function helpFor(path: string) {
  return HELP.find(([p]) => path === p || path.startsWith(p + '/'))?.[1];
}

const KEY = 'pos-help-hidden';
function readHidden(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

export default function PageHelp() {
  const { pathname } = useLocation();
  const help = helpFor(pathname);
  const [hidden, setHidden] = useState<string[]>(readHidden);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(hidden)); } catch { /* storage off */ }
  }, [hidden]);
  if (!help) return null;

  if (hidden.includes(pathname)) {
    return (
      <div className="flex">
        <button onClick={() => setHidden(hidden.filter((p) => p !== pathname))}
          className="rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-semibold text-agent hover:bg-agent/5">
          ? How to use this page
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-agent/15 bg-agent/[0.04] px-4 py-3">
      <div className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-agent text-[14px] font-bold text-white">?</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold leading-snug text-navy">How to use this page</p>
          {help.steps.length > 0 && (
            <ol className="mt-2 flex flex-col gap-1">
              {help.steps.map((s, i) => (
                <li key={s} className="flex gap-2 text-[13.5px] text-ink2">
                  <span className="font-bold text-agent">{i + 1}.</span>{s}
                </li>
              ))}
            </ol>
          )}
          {help.terms && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {help.terms.map(([t, d]) => (
                <span key={t} className="rounded-md bg-surface px-2 py-1 text-[12.5px] text-ink2">
                  <b className="text-navy">{t}</b> = {d}
                </span>
              ))}
            </div>
          )}
        </div>
        <button onClick={() => setHidden([...hidden, pathname])}
          className="shrink-0 rounded-lg px-2 py-1 text-[13px] font-semibold text-agent hover:bg-agent/10">
          Hide
        </button>
      </div>
    </div>
  );
}
