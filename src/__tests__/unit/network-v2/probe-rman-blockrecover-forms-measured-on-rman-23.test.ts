/**
 * BLOCKRECOVER forms, measured on RMAN 23.26.4 (container ora, FREE): `blockrecover datafile 7` with no block prints `Starting recover`, the channel lines, then RMAN-03002 and
 * `RMAN-05060: block specifier must be specified to recover block`; `blockrecover datafile 7 block 1 from backupset` runs like the form without the clause (`starting media recovery`,
 * `media recovery complete`). The simulator refused both as an unknown top-level verb. The lab's datafiles are 1 to 4, so the cases use datafile 1; the order of the file lookup and of the
 * block-specifier check for a file that does not exist was not measured (the simulator looks the file up first).
 * Discriminated with git stash on src/terminal: 7 of the 11 cases fall against the state before the BLOCKRECOVER syntax rules (3 more against the state before the first BLOCKRECOVER commit); the four that pass either way are the witness `blockrecover datafile 1 block 1` and the three syntax cases the tables already answered.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  batch('backup database;');
});

describe('BLOCKRECOVER syntax (measured on `ora`, datafile 7)', () => {
  it.each([
    ['blockrecover datafile 1 block', ';', 'integer', 30],
    ['blockrecover datafile 1 block 1 foo', 'identifier', 'allow, archivelog, auxiliary, check, clear, corruption, datafile, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, tablespace, test, to, undo, using, validate, comma, ;', 33],
    ['blockrecover datafile 1 block 1 from tag', ';', 'like, double-quoted-string, identifier, single-quoted-string, ', 41],
    ['blockrecover datafile 1 block 1 from backupset foo', 'identifier', 'allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, test, undo, using, validate, comma, ;', 48],
    ['blockrecover datafile 1 block 1 from backupset tag', 'tag', 'allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, test, undo, using, validate, comma, ;', 48],
  ])('%s', (typed, found, list, column) => {
    const out = batch(`${typed};`);
    expect(out).toContain(`RMAN-01009: syntax error: found "${found}": expecting one of: "${list}"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
  it.each(['blockrecover datafile 1 block 1, 2', 'blockrecover datafile 1 block 1 from datafilecopy'])('%s runs', (typed) => {
    const out = batch(`${typed};`);
    expect(out).toContain('Finished recover at');
  });
});

describe('BLOCKRECOVER', () => {
  it('witness: blockrecover datafile 1 block 1 recovers', () => {
    expect(batch('blockrecover datafile 1 block 1;')).toContain('Finished recover at');
  });
  it('without a block specifier is RMAN-05060 after the channel lines', () => {
    const out = batch('blockrecover datafile 1;');
    expect(out).toContain('Starting recover at');
    expect(out).toContain('allocated channel: ORA_DISK_1');
    expect(out).toContain('RMAN-03002: failure of recover command at');
    expect(out).toContain('RMAN-05060: block specifier must be specified to recover block');
  });
  it.each(['blockrecover', 'recover'])('%s datafile 1 block 1 from backupset runs', (verb) => {
    const out = batch(`${verb} datafile 1 block 1 from backupset;`);
    expect(out).toContain('Finished recover at');
    expect(out).not.toContain('RMAN-01009');
  });
});
