import { describe, expect, it } from 'vitest';
import { emptyEntry, fromAi, hasErrors, toPayload, validateEntry, validateForm } from './validate';

const e = (p: object) => ({ ...emptyEntry(), ...p });

describe('validateEntry', () => {
  it('requires a task name', () => expect(validateEntry(e({})).task).toBeTruthy());
  it('requires a source when a value is given (R1)', () =>
    expect(validateEntry(e({ task: 'a', value: '500' })).source).toBeTruthy());
  it('accepts value with source', () =>
    expect(hasErrors(validateEntry(e({ task: 'a', value: '1,200', source: 'csv' })))).toBe(false));
  it('rejects non-numeric values', () =>
    expect(validateEntry(e({ task: 'a', value: 'abc', source: 'x' })).value).toBeTruthy());
  it('impact >= 3 needs value and proof (R3)', () => {
    const r = validateEntry(e({ task: 'a', impact: '4' }));
    expect(r.value).toBeTruthy();
    expect(r.proof_url).toBeTruthy();
  });
  it('impact must be 1 to 5', () => expect(validateEntry(e({ task: 'a', impact: '9' })).impact).toBeTruthy());
  it('baseline needs a target metric', () =>
    expect(validateEntry(e({ task: 'a', baseline: '10' })).target_metric).toBeTruthy());
});

describe('validateForm', () => {
  it('blocks future dates', () => expect(validateForm('2026-12-05', '2026-12-02', 'x', [], true).date).toBeTruthy());
  it('needs text for AI', () => expect(validateForm('2026-12-02', '2026-12-02', ' ', [], true).text).toBeTruthy());
  it('needs an entry without AI', () =>
    expect(validateForm('2026-12-02', '2026-12-02', '', [], false).entries).toBeTruthy());
});

describe('mapping', () => {
  it('keeps nulls empty and parses numbers', () => {
    const x = fromAi({ task: 'T', metric: null, value: 5, source: null, source_ref: null, blocker: null,
      target_metric: null, target_link: null, baseline: null, expected: null, actual: null });
    expect(x.metric).toBe('');
    expect(toPayload(x).value).toBe(5);
    expect(toPayload(x).source).toBeNull();
  });
});
