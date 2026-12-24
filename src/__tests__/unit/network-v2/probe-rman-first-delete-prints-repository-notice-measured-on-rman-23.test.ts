/**
 * The first command of an RMAN session that does work prints `using target database control file instead of recovery catalog`, measured on RMAN 23.26.4 (container ora):
 * a DELETE as the first command (with or without the confirmation question) prints it before `allocated channel`, a second command does not repeat it.
 * Discriminated with git stash on src/terminal: the first two cases fall (the DELETE paths did not print the notice); the third (LIST first, then DELETE) passes either way as the witness that
 * the notice is printed once.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const NOTICE = 'using target database control file instead of recovery catalog';
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const shell = () => ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;

describe('repository notice on the first DELETE', () => {
  it('DELETE NOPROMPT COPY as the first command prints the notice before the channel', () => {
    const out = shell().processLine('DELETE NOPROMPT COPY;').output.join('\n');
    expect(out).toMatch(new RegExp(`^${NOTICE}\\nallocated channel: ORA_DISK_1\\n`));
  });

  it('a DELETE that asks a question prints the notice before the channel and the listing', () => {
    shell().processLine("BACKUP AS COPY TABLESPACE USERS TAG 'C1';");
    const asked = shell().processLine('DELETE COPY;').output.join('\n');
    expect(asked).toMatch(new RegExp(`^${NOTICE}\\nallocated channel: ORA_DISK_1\\n`));
    expect(asked).toContain('List of Datafile Copies');
  });

  it('WITNESS: LIST first prints the notice once and the DELETE after it does not repeat it', () => {
    const s = shell();
    expect(s.processLine('LIST COPY;').output.join('\n')).toContain(NOTICE);
    expect(s.processLine('DELETE NOPROMPT COPY;').output.join('\n')).not.toContain(NOTICE);
  });
});
