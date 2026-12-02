/**
 * Column lists of the dictionary and dynamic views against a real Oracle Database Free 23.26.4 (PDB FREEPDB1): for each of the 451 views
 * that exist in both, DESC on the simulator must list the same columns in the same order as the reference's DBA_TAB_COLUMNS.
 * Measured: 337 of the 451 differed before the security batch (invented columns such as ENABLED in DBA_SCHEDULER_CREDENTIALS, missing ones such
 * as COMMON/INHERITED in the VPD views, OBJECT_TYPE where Oracle says TYPE in the *_TAB_PRIVS_* views, 7 of 17 columns in V$PWFILE_USERS, …);
 * 18 security-related views were aligned (DBA_POLICY_CONTEXTS, DBA_POLICY_GROUPS, DBA_SCHEDULER_CREDENTIALS, DBA_AUDIT_MGMT_LAST_ARCH_TS,
 * DBA_PROFILES, ALL/USER_TAB_PRIVS_MADE/RECD, ALL_USERS, DBA_TSDP_POLICY_FEATURE, DBA_SENSITIVE_COLUMN_TYPES, DBA_DB_LINKS, DBA_CONTEXT,
 * DBA_DIRECTORIES, ALL_DIRECTORIES, USER_ERRORS, V$PWFILE_USERS); the 319 still different are the fixture's knownDifferent list, mostly V$
 * performance views. The list is a ratchet: a view aligned by a later change must be removed from it (the second test fails otherwise), and a
 * view not in it can never drift (the first test).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import fixture from './fixtures/oracle-free-view-columns.json';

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
      .map(line => /^\s*([A-Z][A-Z0-9_$#]*)\s+(?:NOT NULL\s+)?[A-Z]/.exec(line)?.[1])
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
