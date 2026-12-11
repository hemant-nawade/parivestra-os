import { describe, expect, it } from 'vitest';
import { vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: {} }));
import { guessColumns, overlappingIds, parseCsv, toIngestRows, toIsoDate, type Destination } from './reporting';

describe('reporting helpers', () => {
  it('reads CSV with quotes, commas and Windows line ends', () => {
    const { header, rows } = parseCsv('Date,Tracking ID,GMV,Gross Commission\r\n25-09-2026,ayush80,"4,500",450\r\n26/09/2026,"sayan07",900,"1,20"\r\n\r\n');
    expect(header).toEqual(['Date', 'Tracking ID', 'GMV', 'Gross Commission']);
    expect(rows).toEqual([['25-09-2026', 'ayush80', '4,500', '450'], ['26/09/2026', 'sayan07', '900', '1,20']]);
  });

  it('turns Indian dates (day first) into ISO', () => {
    expect(toIsoDate('25-09-2026')).toBe('2026-09-25');
    expect(toIsoDate('5/9/26')).toBe('2026-09-05');
    expect(toIsoDate('2026-12-10')).toBe('2026-12-10');
    expect(toIsoDate('')).toBeNull();
  });

  it('guesses columns from header words', () => {
    expect(guessColumns(['Date', 'influencer_username', 'Order Count', 'GMV', 'Gross Commission'])).toEqual({
      date: 'Date', identifier: 'influencer_username', orders: 'Order Count', sales: 'GMV', commission: 'Gross Commission',
    });
  });

  it('keeps every original column and adds the standard fields', () => {
    const r = toIngestRows(['Date', 'ID', 'Comm', 'Catalog'], [['25-09-2026', 'ayush80', '450', 'Kurti']],
      { date: 'Date', identifier: 'ID', orders: '', sales: '', commission: 'Comm' });
    expect(r[0]).toMatchObject({ date: '2026-09-25', identifier: 'ayush80', commission: '450', Catalog: 'Kurti', orders: '' });
  });

  it('finds IDs listed under two active partners', () => {
    const d = (partner_name: string, identifiers: string[], active = true) => ({ partner_name, identifiers, active } as Destination);
    const m = overlappingIds([d('Mobavenue', ['vfine_int', 'x']), d('AppBoomBox', ['vfine_int']), d('Old', ['x'], false)]);
    expect([...m]).toEqual([['vfine_int', ['Mobavenue', 'AppBoomBox']]]);
  });
});
