/**
 * Malformed CONFIGURE statements measured on RMAN 23.26.4 (container ora, 11 refused forms, nothing stored): `configure device type disk` expects "backup, clear, parallelism, sparse" at the end,
 * `... parallelism` expects "integer", `... sparse` expects "off, on", `configure retention policy to redundancy abc` is `found "identifier": expecting one of: "integer, "` with the bad identifier,
 * `... to none clear` expects "for, ;", `configure backup optimization maybe` expects "clear, off, on", `configure exclude clear` expects "for", `configure auxname for datafile all clear` expects
 * "double-quoted-string, integer, single-quoted-string". The simulator answered `unrecognized CONFIGURE clause: ...`, a text the real tool never prints.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (a valid CONFIGURE still stores) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const refusal = (line: string, found: string, list: string, column: number, bad?: string): void => {
  const out = run(line);
  expect(out).toContain(`RMAN-01009: syntax error: found "${found}": expecting one of: "${list}"`);
  if (bad !== undefined) expect(out).toContain(`RMAN-01008: the bad identifier was: ${bad}`);
  expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  expect(out).not.toContain('unrecognized CONFIGURE clause');
};

describe('malformed CONFIGURE', () => {
  it('a device type that stops early expects its next words', () => {
    refusal('CONFIGURE DEVICE TYPE DISK;', ';', 'backup, clear, parallelism, sparse', 27);
    refusal('CONFIGURE DEVICE TYPE DISK PARALLELISM;', ';', 'integer', 39);
    refusal('CONFIGURE DEVICE TYPE DISK SPARSE;', ';', 'off, on', 34);
  });

  it('a retention policy with a word where an integer or the end is expected', () => {
    refusal('CONFIGURE RETENTION POLICY TO REDUNDANCY ABC;', 'identifier', 'integer, ', 42, 'ABC');
    refusal('CONFIGURE RETENTION POLICY TO NONE CLEAR;', 'clear', 'for, ;', 36);
  });

  it('a backup optimization other than on, off, clear', () => {
    refusal('CONFIGURE BACKUP OPTIMIZATION MAYBE;', 'identifier', 'clear, off, on', 31, 'MAYBE');
  });

  it('EXCLUDE CLEAR and AUXNAME ... ALL', () => {
    refusal('CONFIGURE EXCLUDE CLEAR;', 'clear', 'for', 19);
    refusal('CONFIGURE AUXNAME FOR DATAFILE ALL CLEAR;', 'all', 'double-quoted-string, integer, single-quoted-string', 32);
  });

  it('WITNESS: a valid CONFIGURE still stores', () => {
    expect(run('CONFIGURE BACKUP OPTIMIZATION ON;')).toContain('new RMAN configuration parameters are successfully stored');
  });
});
