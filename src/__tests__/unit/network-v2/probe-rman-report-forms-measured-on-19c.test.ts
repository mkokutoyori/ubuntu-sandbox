/**
 * REPORT forms measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, FREE; 25 statements): `report schema at sequence n` is RMAN-06137 like `at time` and `at scn`; `report obsolete orphan` is accepted (its keyword is missing from the list the error shows) and prints
 * `no obsolete backups found` without the retention-policy lines; `report obsolete device type disk` prints those lines because no policy is named and keeps only the backup sets that have a piece on that device;
 * `skip` after `report need backup` is the keyword `skip` (not an identifier) and `days <word>` expects an integer. The echo of a rejected `report need backup ...` runs one token past the offending one.
 * Discriminated with git stash on src/terminal: 6 of the 7 cases fall; the witness (report obsolete redundancy 2 keeps printing no policy lines) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf 'set echo on;\n${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('report errors', () => {
  it.each([["report schema at sequence 1;", ["RMAN-03002: failure of report command", "RMAN-06137: must have recovery catalog for REPORT SCHEMA AT TIME"]], ["report need backup skip tablespace users;", ["RMAN-01009: syntax error: found \"skip\": expecting one of: \"application, database, database root, datafile, days, device, incremental, pluggable, recovery, redundancy, tablespace, ;\"", "RMAN-01007: at line 1 column 20 file: standard input"]], ["report need backup days foo;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"integer, \"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 25 file: standard input"]]] as ReadonlyArray<readonly [string, readonly string[]]>)('%s', (statement, lines) => {
    const out = batch(statement);
    expect(out.split('\n').filter(line => /^RMAN-0(?:1007|1008|1009|3002|6137)/.test(line)).map(line => line.replace(/ at \d\d\/\d\d\/\d{4} [\d:]+/, ''))).toEqual(lines);
  });
  it('the echo of a rejected report need backup runs one token past the offending one', () => {
    expect(batch('report need backup skip tablespace users;')).toContain('RMAN> report need backup skip tablespace \n');
  });
});

describe('report obsolete', () => {
  it('orphan prints no policy lines', () => {
    const out = batch('report obsolete orphan;');
    expect(out).toContain('no obsolete backups found');
    expect(out).not.toContain('RMAN retention policy will be applied');
    expect(out).not.toContain('RMAN-00569');
  });
  it('device type disk prints the policy lines', () => {
    const out = batch('report obsolete device type disk;');
    expect(out).toContain('RMAN retention policy will be applied to the command');
  });
  it('WITNESS — a named policy prints no policy lines', () => {
    expect(batch('report obsolete redundancy 2;')).not.toContain('RMAN retention policy will be applied');
  });
});
