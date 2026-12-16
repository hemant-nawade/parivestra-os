import {
  BarChart3, Workflow, Settings2, BookOpen, Grid3x3, Mail, Building2, CheckSquare, ClipboardList, GitBranch, Home, IndianRupee, Lightbulb,
  Megaphone, Radar, Link2, Target, TrendingUp, Users, Crosshair, Contact,
  type LucideIcon,
} from 'lucide-react';

/**
 * One place for every page's plain-language name. The sidebar and the page headers both read this,
 * so a non-technical person sees the same words everywhere. `tech` is the internal name, shown small
 * for the team.
 */
export interface NavPage {
  to: string;
  label: string;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  tech?: string;
}

export interface NavGroup {
  title: string;
  pages: NavPage[];
}

export const NAV: NavGroup[] = [
  {
    title: 'My work',
    pages: [
      { to: '/overview', label: 'Home', icon: Home, title: 'Home', subtitle: 'What needs your attention today, and how the company is doing.' },
      { to: '/eod', label: 'My day', icon: ClipboardList, title: 'My day', subtitle: 'Plan your work in the morning, report what you did in the evening.', tech: 'EOD + SLM' },
      { to: '/tasks', label: 'Tasks', icon: CheckSquare, title: 'Tasks', subtitle: 'All work for people and AI agents, in one place.', tech: 'Task board' },
    ],
  },
  {
    title: 'Reporting',
    pages: [
      { to: '/reporting/guide', label: 'Guide (Type 1–4)', icon: BookOpen, title: 'Reporting guide', subtitle: 'What Type 1–4 mean, how the money is split, and how to add a new account.', tech: 'Reporting · how it works' },
      { to: '/reporting/setup', label: 'Setup (client → vendor)', icon: Settings2, title: 'Setup: client → vendor', subtitle: 'Link a client sheet once, add each vendor with its unique IDs and %. Data goes to every vendor sheet by itself every day.', tech: 'Reporting · automatic runner' },
      { to: '/reporting/master', label: 'Master view', icon: Grid3x3, title: 'Master view', subtitle: 'Every demand account against every supply partner, down to the PID: what goes to whom today, this week and this month.', tech: 'Reporting · demand × supply' },
      { to: '/reporting', label: 'Dashboard', icon: Workflow, title: 'Reporting dashboard', subtitle: 'Client se kitna aaya, vendors ko kitna gaya, hamare paas kitna: yesterday, last 7 days or this month, with a daily chart.', tech: 'Business snapshot' },
      { to: '/reporting/reports', label: 'Reports', icon: Mail, title: 'Reports', subtitle: 'View or download any partner’s report as CSV, and switch on email automation with a frequency.', tech: 'CSV + email automation' },
    ],
  },
  {
    title: 'Money',
    pages: [
      { to: '/pulse', label: 'Deal health', icon: BarChart3, title: 'Deal health', subtitle: 'Is each deal earning enough this month to reach its target?', tech: 'Pulse · DRR board' },
      { to: '/pulse/entries', label: 'Money received', icon: IndianRupee, title: 'Money received', subtitle: 'Every amount earned, with proof. Nothing is edited later, so the record stays honest.', tech: 'Pulse · Revenue ledger' },
      { to: '/pulse/targets', label: 'Monthly targets', icon: Target, title: 'Monthly targets', subtitle: 'How much each deal should earn this month.', tech: 'Pulse · Targets' },
    ],
  },
  {
    title: 'Business',
    pages: [
      { to: '/scouting', label: 'Lead finder', icon: Radar, title: 'Lead finder', subtitle: 'People on LinkedIn and other sites who are looking for partners, publishers or agencies. Save them, check them, follow up.', tech: 'Scouting' },
      { to: '/deals', label: 'Deals & companies', icon: Building2, title: 'Deals & companies', subtitle: 'A deal joins a brand that pays us with a partner that does the work.', tech: 'Deals & parties' },
      { to: '/dsp', label: 'Media & new brands', icon: Megaphone, title: 'Media & new brands', subtitle: 'Which ad channels suit each industry, which new brands to approach, and how ads are performing.', tech: 'DSP · Media & opportunity map' },
    ],
  },
  {
    title: 'Team & AI',
    pages: [
      { to: '/people', label: 'People & AI agents', icon: Users, title: 'People & AI agents', subtitle: 'Everyone who does work: team members and AI helpers.', tech: 'Actors' },
      { to: '/workflows', label: 'Processes', icon: GitBranch, title: 'Processes', subtitle: 'Step-by-step processes where AI and people work together, with a human approval where it matters.', tech: 'Workflows' },
    ],
  },
  {
    title: 'Learning',
    pages: [
      { to: '/brain/feedback', label: 'Expected vs actual', icon: Crosshair, title: 'Expected vs actual', subtitle: 'For every task: what we expected and what really happened. This is how we measure accuracy.', tech: 'Brain · Feedback loop' },
      { to: '/brain/improvement', label: 'Getting better', icon: TrendingUp, title: 'Getting better', subtitle: 'Repeated mistakes become simple lessons, and those lessons guide the next task.', tech: 'Brain · Improvement' },
      { to: '/brain/insights', label: 'Alerts & ideas', icon: Lightbulb, title: 'Alerts & ideas', subtitle: 'Risks and opportunities the system noticed, each with proof and a rupee value.', tech: 'Brain · Insights' },
      { to: '/brain/entities', label: 'Company profiles', icon: Contact, title: 'Company profiles', subtitle: 'A profile for every brand, partner and person, with where each fact came from.', tech: 'Brain · Entity cards' },
    ],
  },
];

export const COMING: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/module/pate', label: 'PATE link', icon: Link2 },
];

export function pageFor(path: string): NavPage | undefined {
  const all = NAV.flatMap((g) => g.pages);
  return all.find((p) => p.to === path) ?? all.filter((p) => path.startsWith(p.to + '/')).sort((a, b) => b.to.length - a.to.length)[0];
}
