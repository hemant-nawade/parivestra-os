/**
 * Lead qualification by rules, ported from hemant-nawade/linkedin-lead-scout (app/parsing.py).
 * No AI: keyword match, intent, lead type, vertical, campaign model, GEO, contacts, compliance, post date.
 */

export const DEFAULT_INTENT_WORDS = [
  'looking for', 'need agency', 'need an agency', 'hiring', 'recommend', 'seeking',
  'searching for', 'in search of', 'need partners', 'partners needed', 'publishers needed',
  'looking to onboard', 'want to onboard', 'dm me', 'dm for', 'reach out', 'connect with me',
  'inviting', 'open for', 'required', 'requirement', 'actively looking', 'looking to connect',
  'looking to partner', 'looking to collaborate', 'opening new partner', 'partner spots', "let's connect",
  'feel free to dm', 'dm us', 'who can bring', 'who can help',
];

const LEAD_TYPE_RULES: Record<string, string[]> = {
  'Needs partners / publishers': [
    'publisher', 'publishers', 'traffic partner', 'execution partner', 'affiliate partner',
    'traffic source', 'media buyer', 'partners needed', 'looking for partners', 'need partners',
    'run campaign', 'running campaign', 'live campaign', 'campaign is live', 'campaign live',
    'traffic partners', 'quality traffic', 'affiliate networks', 'cpa networks', 'direct publishers',
    'sub-publishers', 'execution vendors', 'execution partners', 'affiliate partners', 'media buyers',
    'available campaigns', 'campaigns available', 'traffic',
  ],
  'Needs advertisers': [
    'advertiser', 'advertisers', 'direct campaign', 'direct campaigns', 'direct offers',
    'looking for brands', 'brands looking', 'direct clients', 'offers wanted', 'need offers',
    'direct advertisers', 'brand partnerships', 'active campaigns', 'looking for campaigns',
    'looking for active', 'direct campaigns only', 'advertisers and direct agencies',
  ],
  'Needs an agency': [
    'need agency', 'need an agency', 'looking for an agency', 'looking for agency',
    'meta ads', 'facebook ads', 'google ads agency', 'influencer agency',
    'influencer marketing agency', 'ads agency', 'marketing agency',
  ],
  'Vendor onboarding': ['vendor', 'vendors', 'onboard', 'onboarding', 'empanel', 'demat'],
  'Needs client projects': [
    'client projects', 'bring projects', 'bring clients', 'get projects', 'projects',
    'channel partner', 'referral partner', 'partners who can bring', 'provide us with client projects',
    'access to potential clients', 'bring in projects',
  ],
};

const VERTICAL_RULES: Record<string, string[]> = {
  BFSI: ['bfsi', 'bank', 'banking', 'loan', 'credit card', 'demat', 'insurance', 'mutual fund',
    'fintech', 'trading account', 'personal loan', 'upi', 'savings account', 'angel one',
    'upstox', 'motilal', 'finance', 'loans'],
  Crypto: ['crypto', 'cryptocurrency', 'bitcoin', 'usdt', 'web3', 'bybit', 'wazirx', 'binance'],
  iGaming: ['igaming', 'i-gaming', 'casino', 'betting', 'sportsbook', 'gambling', 'fantasy', 'linebet', 'sports betting'],
  Forex: ['forex', 'fx broker', 'cfd', 'exness', 'iforex'],
  Beauty: ['beauty', 'skincare', 'cosmetic', 'makeup'],
  'E-commerce': ['ecommerce', 'e-commerce', 'd2c', 'shopify', 'marketplace', 'meesho', 'zalora', 'shopping'],
  EdTech: ['edtech', 'course', 'education', 'students'],
  Health: ['health', 'pharma', 'wellness', 'nutra', 'nutraceutical'],
  'Apps/Gaming': ['app install', 'mobile game', 'gaming app', 'cpi', 'android & ios', 'mobile app'],
  'Real estate': ['real estate', 'property', 'realty'],
  Travel: ['travel', 'hotel', 'flight'],
};

const COMPLIANCE_TERMS = ['igaming', 'i-gaming', 'betting', 'casino', 'gambling', 'sportsbook',
  'crypto', 'cryptocurrency', 'forex', 'usdt', 'linebet', 'bybit', 'wazirx', 'exness', 'iforex'];

const GEO_TERMS = ['India', 'USA', 'US', 'UK', 'UAE', 'GCC', 'KSA', 'Saudi', 'LATAM', 'Brazil', 'Mexico',
  'Indonesia', 'Philippines', 'Vietnam', 'Thailand', 'Malaysia', 'Bangladesh', 'Pakistan',
  'Nepal', 'Sri Lanka', 'Nigeria', 'Kenya', 'South Africa', 'Europe', 'EU', 'Canada',
  'Australia', 'Tier 1', 'Tier-1', 'Tier 2', 'Global', 'Worldwide', 'APAC', 'MENA', 'SEA'];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (tl: string, term: string) => {
  const t = term.toLowerCase().trim();
  return !!t && new RegExp(`(?<![a-z0-9])${esc(t)}(?![a-z0-9])`).test(tl);
};
const uniq = <T,>(a: T[]) => Array.from(new Set(a));

export function matchKeywords(text: string, keywords: string[]): string[] {
  const tl = (text || '').toLowerCase();
  const found = keywords.filter((k) => has(tl, k));
  return found.filter((k) => !found.some((o) => o !== k && o.toLowerCase().includes(k.toLowerCase())));
}

export function detectIntent(text: string, words = DEFAULT_INTENT_WORDS) {
  const tl = (text || '').toLowerCase();
  const hits = words.filter((w) => has(tl, w));
  return { intent: (hits.length ? 'High' : 'Normal') as 'High' | 'Normal', hits };
}

export function detectLeadTypes(text: string): string[] {
  const tl = (text || '').toLowerCase();
  return Object.entries(LEAD_TYPE_RULES)
    .map(([lt, terms]) => [terms.filter((t) => has(tl, t)).length, lt] as const)
    .filter(([n]) => n > 0)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 2)
    .map(([, lt]) => lt);
}

export function detectVertical(text: string): string {
  const tl = (text || '').toLowerCase();
  let best = '', bestN = 0;
  for (const [v, terms] of Object.entries(VERTICAL_RULES)) {
    const n = terms.filter((t) => has(tl, t)).length;
    if (n > bestN) { best = v; bestN = n; }
  }
  return best;
}

export function detectCampaignModels(text: string): string[] {
  const out: string[] = [];
  for (const m of (text || '').matchAll(/\b(CPA|CPL|CPI|CPS|CPE|CPC|CPM|CPR|CPO|CPV|Rev\s?Share|Revenue\s?Share)\b/gi)) {
    let v = m[1].toUpperCase().replace(/\s/g, '');
    if (v.startsWith('REV')) v = 'RevShare';
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

export function detectGeo(text: string): string {
  const t = text || '';
  const m = t.match(/\bGEOs?\s*[:\-–]\s*([A-Za-z][A-Za-z0-9 ,/+&|-]{1,60})/i);
  if (m) {
    const v = m[1].split(/\s+(?:DM|dm|Dm|contact|Contact|mail|email|call|payouts?|Payouts?|with|for|USDT|CPA|CPL|CPI|CPS)\b/)[0]
      .replace(/\s*\|\s*/g, ', ').replace(/^[\s.,|-]+|[\s.,|-]+$/g, '');
    if (v) return v;
  }
  const found = GEO_TERMS.filter((g) => {
    if (!new RegExp(`(?<![A-Za-z])${esc(g)}(?![A-Za-z])`).test(t)) return false;
    return !(g === 'US' && t.includes('USDT') && !/\bUS\b(?!DT)/.test(t));
  });
  return uniq(found).join(', ').slice(0, 120);
}

export function detectCompliance(text: string): string[] {
  const tl = (text || '').toLowerCase();
  return COMPLIANCE_TERMS.filter((t) => has(tl, t));
}

const ACTIVITY_RE = /(?:urn:li:|urn%3Ali%3A)?(activity|share|ugcPost)(?::|%3A|-)(\d{15,22})/i;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const WA_RE = /(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\/[^\s<>"')]+/gi;

export interface Contacts { emails: string[]; phones: string[]; whatsapp: string[]; links: string[] }

export function extractContacts(text: string): Contacts {
  const t = text || '';
  const emails = uniq(t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []);
  const whatsapp = uniq(t.match(WA_RE) ?? []);
  const links = uniq((t.match(URL_RE) ?? []).map((u) => u.replace(/[.,]+$/, ''))).filter((u) => !u.includes('linkedin.com/feed/hashtag'));
  const noUrls = t.replace(WA_RE, ' ').replace(URL_RE, ' ');
  const phones = uniq(
    (noUrls.match(/(?<![\w/])(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,6}(?![\w/])/g) ?? [])
      .filter((p) => { const d = p.replace(/\D/g, ''); return d.length >= 10 && d.length <= 13 && !ACTIVITY_RE.test(p); })
      .map((p) => p.trim()),
  );
  return { emails, phones, whatsapp, links };
}

/** LinkedIn post IDs carry the creation time: the first 41 bits are milliseconds since 1970. */
export function dateFromPostId(id: string): Date | null {
  try {
    const ms = Number(BigInt(id) >> 22n);
    const d = new Date(ms);
    return d > new Date('2010-01-01') && d.getTime() < Date.now() + 86400000 ? d : null;
  } catch { return null; }
}

export function parseAge(age: string, now = new Date()): Date | null {
  const s = (age || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'now' || s === 'just now') return now;
  const m = s.match(/(\d{1,3})\s*(s|m|min|mins|h|hr|hrs|d|w|wk|mo|mos|y|yr|yrs|seconds?|minutes?|hours?|days?|weeks?|months?|years?)/);
  if (!m) return null;
  const n = Number(m[1]); const u = m[2];
  const sec = u === 's' || u.startsWith('second') ? 1
    : ['m', 'min', 'mins'].includes(u) || u.startsWith('minute') ? 60
    : ['h', 'hr', 'hrs'].includes(u) || u.startsWith('hour') ? 3600
    : u === 'd' || u.startsWith('day') ? 86400
    : ['w', 'wk'].includes(u) || u.startsWith('week') ? 604800
    : ['mo', 'mos'].includes(u) || u.startsWith('month') ? 2592000 : 31536000;
  return new Date(now.getTime() - n * sec * 1000);
}

function findAgeToken(text: string): string {
  const head = (text || '').split('\n').slice(0, 8).join('\n');
  const m = head.match(/(?<![A-Za-z0-9])(\d{1,3}\s?(?:h|d|w|mo|yr|m))\s*•/);
  return m ? m[1].replace(/\s/g, '') : '';
}

export function normalizeUrl(raw: string): string {
  let url = (raw || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const pid = url.match(ACTIVITY_RE);
  if (pid && url.toLowerCase().includes('linkedin.com')) {
    const kind = { activity: 'activity', share: 'share', ugcpost: 'ugcPost' }[pid[1].toLowerCase()] ?? 'activity';
    return `https://www.linkedin.com/feed/update/urn:li:${kind}:${pid[2]}/`;
  }
  try {
    const u = new URL(url);
    let host = u.host.toLowerCase().replace('m.linkedin.com', 'www.linkedin.com');
    if (host === 'linkedin.com') host = 'www.linkedin.com';
    const path = u.pathname.replace(/\/+$/, '');
    return `https://${host}${path}/`;
  } catch { return url; }
}

export function siteOf(url: string): 'linkedin' | 'indiamart' | 'tradeindia' | 'web' {
  const u = url.toLowerCase();
  if (u.includes('linkedin.com') || u.includes('lnkd.in')) return 'linkedin';
  if (u.includes('indiamart.com')) return 'indiamart';
  if (u.includes('tradeindia.com')) return 'tradeindia';
  return 'web';
}

export function pageTypeOf(url: string): string {
  const u = url.toLowerCase();
  if (u.includes('/posts/') || u.includes('/feed/update/')) return 'post';
  if (u.includes('/in/')) return 'person';
  if (u.includes('/company/')) return 'company';
  if (u.includes('/jobs/')) return 'job';
  if (u.includes('/proddetail/') || u.includes('/products/')) return 'product';
  return 'page';
}

export function profileFromPostUrl(url: string): string {
  const m = (url || '').match(/linkedin\.com\/posts\/([A-Za-z0-9\-%]+?)_/);
  return m ? `https://www.linkedin.com/in/${m[1]}/` : '';
}

export function analyzeLead(text: string, url: string, keywords: string[], ageText = '') {
  const { intent, hits } = detectIntent(text);
  const age = ageText.trim() || findAgeToken(text);
  let postDate: Date | null = null, dateSource = '';
  const pid = (url || '').match(ACTIVITY_RE);
  if (pid) { postDate = dateFromPostId(pid[2]); dateSource = postDate ? 'link' : ''; }
  if (!postDate && age) { postDate = parseAge(age); dateSource = postDate ? 'age' : ''; }
  const compliance = detectCompliance(text);
  const normalized = url ? normalizeUrl(url) : '';
  return {
    post_url: normalized,
    site: siteOf(normalized),
    page_type: pageTypeOf(normalized),
    author_url: profileFromPostUrl(url),
    keywords: matchKeywords(text, keywords),
    intent,
    intent_words: hits,
    lead_types: detectLeadTypes(text),
    vertical: detectVertical(text),
    campaign_models: detectCampaignModels(text),
    geo: detectGeo(text),
    contacts: extractContacts(text),
    compliance_flag: compliance.length > 0,
    compliance_terms: compliance,
    post_date: postDate ? postDate.toISOString() : null,
    post_date_source: dateSource,
  };
}

export function humanAge(iso: string | null): string {
  if (!iso) return 'date unknown';
  const sec = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (sec < 3600) return `${Math.max(1, Math.floor(sec / 60))}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  const d = Math.floor(sec / 86400);
  if (d < 7) return `${d}d ago`;
  if (d < 30) return `${Math.floor(d / 7)}w ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}
