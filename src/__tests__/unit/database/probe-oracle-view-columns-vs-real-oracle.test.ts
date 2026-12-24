/**
 * Column lists of the dictionary and dynamic views against a real Oracle Database 19c EE 19.9 (container ora19, non-CDB): for each of the
 * 764 views the simulator answers, DESC must list the same columns in the same order as the reference's DBA_TAB_COLUMNS.
 * The first version of this probe was measured on Oracle Database Free 23.26.4, a false premise since the target is 19c: it kept 23ai-only
 * columns (DATA_DEFAULT_VC, DOMAIN_*, MFA, …) and listed 319 views as known different. The reference is now 19c and the views take their
 * shape from views/realViewColumns.json, so the known-different list is empty; it stays as a ratchet.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import fixture from './fixtures/oracle-19c-view-columns.json';

const real = fixture.columns as Record<string, string[]>;
const known = new Set(fixture.knownDifferent);
const simulated: Record<string, string[]> = {};

beforeAll(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  const sh = SqlPlusSubShell.create(new LinuxServer('linux-server', 'viewcols', 100, 100), ['/', 'as', 'sysdba']).subShell;
  for (const name of Object.keys(real)) {
    const text = sh.processLine(`DESC ${name}`).output.join('\n');
    simulated[name] = text.split('\n')
      .map(line => /^\s*([A-Z][A-Z0-9_$#-]*)\s+(?:NOT NULL\s+)?[A-Z]/.exec(line)?.[1])
      .filter((column): column is string => !!column && column !== 'Name');
  }
}, 120000);

describe('view columns against a real Oracle', () => {
  const aligned = Object.keys(real).filter(name => !known.has(name));

  it.each(aligned)('%s lists the same columns as the reference', name => {
    expect(simulated[name]).toEqual(real[name]);
  });

  it('every view in the known-different list still differs (an aligned view must leave the list)', () => {
    const stale = [...known].filter(name => JSON.stringify(simulated[name]) === JSON.stringify(real[name]));
    expect(stale).toEqual([]);
  });

  it('WITNESS: the reference and the simulator agree on a view that was never touched', () => {
    expect(simulated['DBA_USERS']).toEqual(real['DBA_USERS']);
  });
});
