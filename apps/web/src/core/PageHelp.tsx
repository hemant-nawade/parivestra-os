import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/** Plain-language help shown at the top of every page. One place to edit the wording. */
interface Help {
  what: string;
  steps: string[];
  terms?: [string, string][];
}

const HELP: [string, Help][] = [
  ['/overview', {
    what: 'Your home screen. See the whole company at a glance: live deals, open work, accuracy and today’s alerts.',
    steps: ['Read the 5 numbers at the top', 'Check “Today from the Brain” for risks and opportunities', 'Click any module box at the bottom to open it'],
  }],
  ['/tasks', {
    what: 'All work in one place. People and AI agents pick up tasks here.',
    steps: ['Use “Everyone / Mine / Agents” to filter', 'Use the small dropdown on a card to move it to In progress or Done'],
    terms: [['P1', 'most urgent'], ['⚙', 'task done by an AI agent']],
  }],
  ['/deals', {
    what: 'Every deal is one brand (who pays) and one partner (who delivers). All other tools are linked to these deals.',
    steps: ['Click “+ Party” to add a new brand or partner', 'Click “+ Deal” to connect a brand with a partner', 'Use the filters to see Core, Games or Media deals'],
    terms: [['Track', 'Core, Games or Media'], ['PATE code', 'client code from the PATE Portal']],
  }],
  ['/people', {
    what: 'Everyone who does work: people with a login and AI agents.',
    steps: ['Admin can change a person’s role from the dropdown', 'Click “+ Agent” to add a new AI agent', 'Click “Kill switch” to stop an agent at once'],
    terms: [['L0', 'only watches'], ['L1', 'suggests'], ['L2', 'acts after a human says yes'], ['L3', 'acts alone within limits']],
  }],
  ['/pulse/entries', {
    what: 'Every rupee earned, with proof. Entries are never edited, so the record stays clean.',
    steps: ['Click “+ Report revenue”, pick the deal, enter the amount and attach proof', 'Finance or a lead clicks Confirm or Reject', 'To fix a mistake, click Adjust and add a correction'],
    terms: [['Rule', 'you cannot confirm revenue you reported yourself']],
  }],
  ['/pulse/targets', {
    what: 'Set one revenue target per deal per month. The DRR board uses it.',
    steps: ['Pick the month at the top right', 'Choose a deal, type the target, click “Save target”'],
  }],
  ['/pulse', {
    what: 'Is each deal on track for this month? Green is on track, amber is close, red needs action.',
    steps: ['Look at “Red deals” first', 'Use the colour filter to see only red deals'],
    terms: [['DRR', 'revenue earned per working day'], ['Required DRR', 'what we need per day from now to hit target'], ['Gap', 'amount still left to hit target']],
  }],
  ['/eod/plan', {
    what: 'Plan your tasks in the morning: what you will do and what result you expect.',
    steps: ['Type the task name and deadline', 'Add the number you expect (expected outcome)', 'Click “Add to plan”'],
  }],
  ['/eod/submit', {
    what: 'Write what you did today in your own words. AI turns it into a standard report.',
    steps: ['Type your day in plain words, with numbers and where they came from', 'Click “Process with AI”, check the result, fix anything wrong', 'Click “Confirm and submit”. No AI? Click “Save without AI”'],
  }],
  ['/eod/blockers', { what: 'Anything stopping your work. Your lead sees it.', steps: ['Describe the blocker and pick a priority', 'Click Resolve when it is fixed'] }],
  ['/eod/leave', { what: 'Ask for leave. Your lead approves or rejects it here.', steps: ['Pick the type and dates', 'Click “Request leave”'] }],
  ['/eod/history', { what: 'Past EOD reports, with what the AI read and what the person corrected.', steps: ['Pick a date range', 'Click a report to open it'] }],
  ['/eod', {
    what: 'Your day: tasks planned, done, pending and blockers.',
    steps: ['Morning: open “Daily plan”', 'Evening: open “Submit EOD”'],
  }],
  ['/workflows', {
    what: 'Break a process into steps. Each step is done by an AI agent or a person, with approval where needed.',
    steps: ['Click “Start run” on a workflow', 'In “Runs”, click Review to approve or reject a step', 'Click “+ Workflow” to build a new one'],
    terms: [['Rule', 'anything that messages a client or moves money needs a human approval']],
  }],
  ['/brain/feedback', {
    what: 'For every task: what we expected vs what actually happened. This builds a score for people and agents.',
    steps: ['Check “Average accuracy” at the top', 'In the table, “Over” means the estimate was too high'],
  }],
  ['/brain/improvement', {
    what: 'The system finds repeated mistakes and turns them into notes that guide the next task.',
    steps: ['See who is improving in “Accuracy by actor”', '“Active notes” are used automatically in future work'],
  }],
  ['/brain/insights', { what: 'Things the system noticed, each with proof and a rupee value.', steps: ['Red = risk, green = opportunity'] }],
  ['/brain/entities', { what: 'A profile card for every brand, partner and person, with the source of each fact.', steps: ['Search a name', 'Click a card to see its facts'] }],
  ['/dsp', {
    what: 'A separate flow for media. Which channels suit which industry, and which new brands we should approach.',
    steps: ['Media mapping: save which channels fit an industry', 'Opportunity mapping: click a brand under “Related-industry gaps”, then “→ Task”', 'Campaigns & ROAS: add a campaign and update its numbers'],
    terms: [['ROAS', 'revenue ÷ ad spend (3x or more is good)']],
  }],
  ['/module', { what: 'This module is coming soon. Below is what it will do.', steps: [] }],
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
      <div className="mb-3 flex justify-end">
        <button onClick={() => setHidden(hidden.filter((p) => p !== pathname))}
          className="rounded-full border border-line bg-white px-3 py-1 text-[13px] font-semibold text-agent hover:bg-agent/5">
          ? How to use this page
        </button>
      </div>
    );
  }

  return (
    <div className="mb-4 rounded-xl border border-agent/20 bg-agent/5 p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-agent text-[14px] font-bold text-white">?</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold leading-snug text-navy">{help.what}</p>
          {help.steps.length > 0 && (
            <ol className="mt-2 flex flex-col gap-1">
              {help.steps.map((s, i) => (
                <li key={s} className="flex gap-2 text-[13.5px] text-[#33415A]">
                  <span className="font-bold text-agent">{i + 1}.</span>{s}
                </li>
              ))}
            </ol>
          )}
          {help.terms && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {help.terms.map(([t, d]) => (
                <span key={t} className="rounded-md bg-white px-2 py-1 text-[12.5px] text-[#33415A]">
                  <b className="text-navy">{t}</b> = {d}
                </span>
              ))}
            </div>
          )}
        </div>
        <button onClick={() => setHidden([...hidden, pathname])}
          className="shrink-0 rounded-lg px-2 py-1 text-[13px] font-semibold text-agent hover:bg-agent/10">
          Got it
        </button>
      </div>
    </div>
  );
}
