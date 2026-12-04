const ACRONYMS = new Set(['DRR', 'ROAS', 'PATE', 'AI', 'EOD', 'SLM', 'ID', 'CPS', 'CPM', 'L0', 'L1', 'L2', 'L3', '₹', '(₹)', 'GST']);

/** "TOTAL MONTHLY TARGET" -> "Total monthly target", keeping acronyms like DRR and ₹. */
export function niceLabel(text: string): string {
  if (text !== text.toUpperCase()) return text;
  return text
    .split(' ')
    .map((w, i) => {
      if (ACRONYMS.has(w.replace(/[·,()]/g, '')) || ACRONYMS.has(w)) return w;
      const lw = w.toLowerCase();
      return i === 0 ? lw.charAt(0).toUpperCase() + lw.slice(1) : lw;
    })
    .join(' ');
}

/** Database words -> words anyone understands. */
const STATUS: Record<string, string> = {
  open: 'To do', in_progress: 'In progress', blocked: 'Stuck', done: 'Done', cancelled: 'Cancelled',
  reported: 'Waiting for check', confirmed: 'Confirmed', rejected: 'Rejected',
  succeeded: 'Done', failed: 'Failed', running: 'Working', queued: 'Waiting',
  waiting_approval: 'Needs approval', approved: 'Approved',
  live: 'Running', prospect: 'In talks', paused: 'Paused', ended: 'Ended',
  new: 'New', converted: 'Turned into task', dropped: 'Dropped', suggested: 'Suggested by AI',
  active: 'Running', planned: 'Planned', submitted: 'Submitted', resolved: 'Fixed', pending: 'Pending',
  risk: 'Risk', gap: 'Falling behind', opportunity: 'Opportunity', pattern: 'Pattern',
  core: 'Core', games: 'Games', media: 'Media',
};
export const statusLabel = (s: string | null | undefined) => (s ? STATUS[s] ?? s.replace(/_/g, ' ') : '—');
