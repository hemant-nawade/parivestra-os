import { describe, expect, it } from 'vitest';
import { analyzeLead, dateFromPostId, normalizeUrl } from './scoutParse';

const KW = ['affiliate marketing', 'affiliate', 'performance marketing'];

describe('scoutParse (ported from linkedin-lead-scout)', () => {
  it('normalises any LinkedIn post URL to one key, so duplicates are caught', () => {
    const a = normalizeUrl('https://www.linkedin.com/posts/jane-doe_affiliate-activity-7300000000000000000-AbCd?utm_source=x');
    const b = normalizeUrl('linkedin.com/feed/update/urn:li:activity:7300000000000000000');
    expect(a).toBe('https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000000/');
    expect(b).toBe(a);
  });

  it('reads the post date from the LinkedIn id', () => {
    expect(dateFromPostId('7300000000000000000')?.getUTCFullYear()).toBe(2025);
  });

  it('qualifies a post by rules', () => {
    const r = analyzeLead(
      'Looking for affiliate marketing partners and publishers for our fintech loan campaign. CPA + CPL. GEO: India. Mail me at jane@x.com',
      'https://www.linkedin.com/posts/jane-doe_x-activity-7300000000000000000-AbCd', KW);
    expect(r.intent).toBe('High');
    expect(r.keywords).toEqual(['affiliate marketing']);
    expect(r.lead_types[0]).toBe('Needs partners / publishers');
    expect(r.vertical).toBe('BFSI');
    expect(r.campaign_models).toEqual(['CPA', 'CPL']);
    expect(r.geo).toBe('India');
    expect(r.contacts.emails).toEqual(['jane@x.com']);
    expect(r.compliance_flag).toBe(false);
    expect(r.post_date_source).toBe('link');
    expect(r.author_url).toBe('https://www.linkedin.com/in/jane-doe/');
  });

  it('flags risky categories', () => {
    expect(analyzeLead('Need publishers for casino and crypto offers', '', KW).compliance_flag).toBe(true);
  });
});
