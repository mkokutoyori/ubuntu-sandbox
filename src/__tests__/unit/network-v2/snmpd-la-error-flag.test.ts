import { describe, it, expect } from 'vitest';
import { ucdRows, ucdWritables, type MaxLoad } from '@/network/snmp/snmpd/UcdMib';

const LOAD = '1.3.6.1.4.1.2021.10.1';

function read(rows: ReadonlyMap<string, () => { value: unknown }>, oid: string): unknown {
  return rows.get(oid)?.().value;
}

describe('laErrorFlag and laErrMessage follow agent/mibgroup/ucd-snmp/loadave.c', () => {
  const proc = { read: (path: string): string | null => (path === '/proc/loadavg' ? '5.00 3.00 0.50 1/100 1\n' : null) };

  it('stay clear while laConfig is 0 (the default: no limit)', () => {
    const rows = ucdRows(proc, [0, 0, 0]);
    expect(read(rows, `${LOAD}.100.1`)).toBe(0);
    expect(read(rows, `${LOAD}.101.1`)).toBe('');
  });

  it('rise for the interval whose load reaches its limit and name it', () => {
    const maxload: MaxLoad = [1, 3, 1];
    const rows = ucdRows(proc, maxload);
    expect(read(rows, `${LOAD}.100.1`)).toBe(1);
    expect(read(rows, `${LOAD}.101.1`)).toBe('1 min Load Average too high (= 5.00)');
    expect(read(rows, `${LOAD}.100.2`)).toBe(1);
    expect(read(rows, `${LOAD}.101.2`)).toBe('5 min Load Average too high (= 3.00)');
    expect(read(rows, `${LOAD}.100.3`)).toBe(0);
  });

  it('a committed laConfig write changes the limit the rows read', () => {
    const maxload: MaxLoad = [0, 0, 0];
    const rows = ucdRows(proc, maxload);
    ucdWritables(maxload).get(`${LOAD}.4.1`)?.commit({ type: 'octet-string', value: '2.50' });
    expect(read(rows, `${LOAD}.4.1`)).toBe('2.50');
    expect(read(rows, `${LOAD}.100.1`)).toBe(1);
  });
});
