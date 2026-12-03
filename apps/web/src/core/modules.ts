/**
 * Module registry — the ONE place a teammate touches to plug their tool in.
 *
 * To add your module:
 *   1. Put your pages in src/pages/<your-module>/
 *   2. Add your routes in App.tsx (see the "MODULE ROUTES" block)
 *   3. Flip `status` below from 'coming' to 'live' and fill `links`
 */
export type ModuleStatus = 'live' | 'coming';

export interface ModuleLink {
  to: string;
  label: string;
}

export interface ModuleDef {
  key: string;
  name: string;
  owner: string;
  status: ModuleStatus;
  summary: string;
  links: ModuleLink[];
  /** What this module must register with the feedback loop (from Brain's HANDOFF). */
  feedback?: string[];
  /** Shown on the coming-soon page. */
  plan?: string[];
}

export const MODULES: ModuleDef[] = [
  {
    key: 'brain',
    name: 'Company Brain',
    owner: 'Arya',
    status: 'live',
    summary: 'Memory, insights and the feedback loop for people and agents.',
    links: [
      { to: '/brain/feedback', label: 'Feedback loop' },
      { to: '/brain/improvement', label: 'Improvement' },
      { to: '/brain/insights', label: 'Insights' },
      { to: '/brain/entities', label: 'Entity cards' },
    ],
  },
  {
    key: 'pulse',
    name: 'Pulse · Revenue',
    owner: 'Sneha',
    status: 'live',
    summary: 'Monthly targets, revenue ledger with proof, DRR / gap / % achieved, DRR board.',
    links: [
      { to: '/pulse', label: 'DRR board' },
      { to: '/pulse/entries', label: 'Revenue entries' },
      { to: '/pulse/targets', label: 'Monthly targets' },
    ],
    feedback: ['revenue_entry · amount (numeric)', 'task · impact_score (numeric)', 'task · closed_on_time (boolean)'],
    plan: [
      'Targets per deal per month (daily target = monthly ÷ working days)',
      'Revenue ledger: reported → confirmed with proof, never edited (adjustment rows)',
      'DRR, % achieved (green ≥100, amber 80–99, red <80), gap, required DRR, projection',
      'Red deals raise a task on the shared board',
    ],
  },
  {
    key: 'eod',
    name: 'EOD + SLM',
    owner: 'Shravani',
    status: 'live',
    summary: 'Free-text end-of-day input, standardised by a small language model.',
    links: [{ to: '/eod', label: 'EOD & daily plan' }],
    feedback: ['eod_report · fields_extracted (ratio)'],
    plan: [
      'Employee writes EOD in plain words',
      'SLM (Unsloth gemma-4-E2B via the llm function) returns task, metric, value, source, blocker as JSON',
      'Missing number → sent back to the person, not guessed',
      'Plan, blockers and leave',
    ],
  },
  {
    key: 'agents',
    name: 'Agents, humans & workflows',
    owner: 'Ramsha',
    status: 'live',
    summary: 'Add new agents and humans, and build agent + human workflows.',
    links: [{ to: '/workflows', label: 'Workflows' }],
    feedback: ['agent_run · task_success (boolean)', 'agent_run · runtime_seconds (numeric)'],
    plan: [
      'Agent registry with job card, autonomy L0–L3 and kill switch (basic version already in People & agents)',
      'Workflow builder: steps, who does each step (agent or human), where approval is needed',
      'Orchestrator: red deal → task on the board → routed to an agent or a person',
    ],
  },
  {
    key: 'scouting',
    name: 'Omnichannel scouting',
    owner: 'Nihal',
    status: 'coming',
    summary: 'Leads from LinkedIn, Instagram, email, WhatsApp and the web in one place.',
    links: [{ to: '/scouting', label: 'Lead board' }],
    feedback: ['lead · lead_score (numeric)', 'lead · stage (categorical)'],
    plan: [
      'One lead board across channels (demand and supply)',
      'Scouting agents score leads; people capture and send (no automated LinkedIn browsing)',
      'Day / night shift board for 4–6 scouts',
      'Won lead → deal in Core',
    ],
  },
  {
    key: 'dsp',
    name: 'DSP · Media & opportunity map',
    owner: 'Anuradha',
    status: 'live',
    summary: 'Separate flow: media mapping and opportunity mapping across related industries.',
    links: [{ to: '/dsp', label: 'Media & opportunity map' }],
    feedback: ['campaign · roas (numeric)'],
    plan: [
      'Media mapping: which brand runs on which media / channel',
      'Opportunity mapping: brands in related industries we are not yet working with',
      'Google + Meta read-only spend and returns (later)',
    ],
  },
  {
    key: 'pate',
    name: 'PATE link',
    owner: 'Core',
    status: 'coming',
    summary: 'Deals carry the PATE Portal client code so outstanding and vendor payments line up.',
    links: [{ to: '/pate', label: 'PATE link' }],
    feedback: ['vendor_payment · days_to_clear (numeric)'],
    plan: [
      'client_code on every deal (already in Core)',
      'Read outstanding and vendor payments per client code from PATE',
      'Games and Media tracks layer on the same deals (track field already in Core)',
    ],
  },
];

export const moduleByKey = (key: string) => MODULES.find((m) => m.key === key);
