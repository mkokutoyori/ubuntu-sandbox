/**
 * DUPLICATE without an auxiliary connection, measured on RMAN 23.26.4 (container ora; 3 forms: clone, FROM ACTIVE DATABASE, FOR STANDBY).
 * With no `connect auxiliary` and no `auxiliary` on the command line every DUPLICATE prints `Starting Duplicate Db at <date>` and fails at once: RMAN-03002 `failure of Duplicate Db command`,
 * RMAN-05501 `aborting duplication of target database`, RMAN-06174 `not connected to auxiliary database` (no channel is allocated, no memory script is printed). The simulator ran the whole duplication
 * (`No backup found to duplicate`, memory scripts). `rman target / auxiliary <id>` connects the auxiliary at start and prints `connected to auxiliary database` after the target line.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (CONNECT AUXILIARY lets the duplication start) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('DUPLICATE with no auxiliary connection', () => {
  it.each([
    'DUPLICATE TARGET DATABASE TO XX;',
    'DUPLICATE DATABASE TO XX FROM ACTIVE DATABASE;',
    'DUPLICATE TARGET DATABASE FOR STANDBY;',
  ])('%s', line => {
    const out = run(line);
    expect(out).toMatch(/^Starting Duplicate Db at \S+\n/);
    expect(out).toMatch(/RMAN-03002: failure of Duplicate Db command at [^\n]*\nRMAN-05501: aborting duplication of target database\nRMAN-06174: not connected to auxiliary database\s*$/);
    expect(out).not.toContain('allocated channel');
  });

  it('the command line auxiliary connects at start', () => {
    const { banner } = ReactiveRmanSubShell.create(lab.prod, ['target', '/', 'auxiliary', '/']);
    expect(banner.join('\n')).toMatch(/connected to target database: \w+ \(DBID=\d+\)\nconnected to auxiliary database: \w+ \(not started\)/);
  });

  it('WITNESS: CONNECT AUXILIARY lets the duplication start', () => {
    run('CONNECT AUXILIARY /;');
    expect(run('DUPLICATE TARGET DATABASE TO XX;')).not.toContain('RMAN-06174');
  });
});
