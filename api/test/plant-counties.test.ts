import { describe, it, expect, beforeEach } from 'vitest';
import worker, { decodeCountyList, resetCountyNamesForTests } from '../src/index';
import { resetUsageForTests } from '../src/guard';

const names = {
  '30031': ['Gallatin', 'MT'],
  '30049': ['Lewis and Clark', 'MT'],
  '56039': ['Teton', 'WY'],
} as Record<string, [string, string]>;

describe('decodeCountyList', () => {
  it('turns tokens into county rows, keeping their order', () => {
    expect(decodeCountyList('30031N,30049I,56039B', names)).toEqual([
      { county_fips: '30031', county_name: 'Gallatin',        state_code: 'MT', nativity: 'Native' },
      { county_fips: '30049', county_name: 'Lewis and Clark', state_code: 'MT', nativity: 'Introduced' },
      { county_fips: '56039', county_name: 'Teton',           state_code: 'WY', nativity: 'Both' },
    ]);
  });

  it('an empty list is no counties', () => {
    expect(decodeCountyList('', names)).toEqual([]);
  });

  it('gives up (null) on an unknown county or a malformed token', () => {
    expect(decodeCountyList('30031N,99999N', names)).toBeNull();
    expect(decodeCountyList('30031X', names)).toBeNull();
    expect(decodeCountyList('30031', names)).toBeNull();
    expect(decodeCountyList('30031NN', names)).toBeNull();
  });
});

/* ------------------------- plant detail end to end ------------------------ */

type Out = { results?: unknown[]; rows_read?: number };

function fakeDb(handler: (sql: string) => Out) {
  const seen: string[] = [];
  const mk = (sql: string): any => {
    const exec = async () => {
      seen.push(sql);
      const out = handler(sql);
      return { results: out.results ?? [], meta: { rows_read: out.rows_read ?? 0 } };
    };
    return {
      bind: () => mk(sql), all: exec, run: exec,
      first: async () => (await exec()).results[0] ?? null,
    };
  };
  return { db: { prepare: (sql: string) => mk(sql) } as any, seen };
}

const allow = { limit: async () => ({ success: true }) };
const env = (db: any) => ({
  DB: db, DATASET_VERSION: '2026.05',
  RATELIMIT_DEFAULT: allow, RATELIMIT_BULK: allow, RATELIMIT_SEARCH: allow,
});
const get = (path: string) => new Request('https://api.rootfast.org' + path);

function base(sql: string): Out | null {
  if (sql.includes('FROM plants p1')) return { results: [{ id: 7, usda_symbol: 'PIPO' }], rows_read: 2 };
  if (sql.includes('FROM usage_daily')) return { results: [] };
  return null;
}

describe('GET /v1/plants/{symbol} counties', () => {
  beforeEach(() => { resetUsageForTests(); resetCountyNamesForTests(); });

  it('reads the precomputed list and never touches the distribution table', async () => {
    const { db, seen } = fakeDb((sql) => base(sql)
      ?? (sql.includes('FROM plant_county_list') ? { results: [{ counties: '30031N,56039B' }], rows_read: 1 }
      : sql.includes('FROM county_name_index') ? { results: [{ body: JSON.stringify(names) }], rows_read: 1 }
      : { results: [] }));
    const res = await worker.fetch(get('/v1/plants/PIPO'), env(db));
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.counties).toEqual([
      { county_fips: '30031', county_name: 'Gallatin', state_code: 'MT', nativity: 'Native' },
      { county_fips: '56039', county_name: 'Teton',    state_code: 'WY', nativity: 'Both' },
    ]);
    expect(seen.some(s => s.includes('plant_county_distribution'))).toBe(false);
  });

  it('falls back to the base tables when the list is not there', async () => {
    const { db, seen } = fakeDb((sql) => {
      const b = base(sql); if (b) return b;
      if (sql.includes('FROM plant_county_list') || sql.includes('FROM county_name_index')) throw new Error('no such table');
      if (sql.includes('FROM plant_county_distribution')) {
        return { results: [{ county_fips: '30031', county_name: 'Gallatin', state_code: 'MT', nativity: 'Native' }], rows_read: 2 };
      }
      return { results: [] };
    });
    const res = await worker.fetch(get('/v1/plants/PIPO'), env(db));
    expect(res.status).toBe(200);
    expect((await res.json() as any).counties).toEqual([
      { county_fips: '30031', county_name: 'Gallatin', state_code: 'MT', nativity: 'Native' },
    ]);
    expect(seen.some(s => s.includes('plant_county_distribution'))).toBe(true);
  });

  it('reads the county names once per isolate', async () => {
    let nameReads = 0;
    const { db } = fakeDb((sql) => base(sql)
      ?? (sql.includes('FROM plant_county_list') ? { results: [{ counties: '30031N' }], rows_read: 1 }
      : sql.includes('FROM county_name_index') ? (nameReads++, { results: [{ body: JSON.stringify(names) }], rows_read: 1 })
      : { results: [] }));
    await worker.fetch(get('/v1/plants/PIPO'), env(db));
    await worker.fetch(get('/v1/plants/ABCD'), env(db));
    expect(nameReads).toBe(1);
  });
});
