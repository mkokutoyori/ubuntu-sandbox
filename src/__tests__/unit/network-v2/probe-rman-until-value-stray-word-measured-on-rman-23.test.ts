/**
 * The word after the value of an UNTIL clause, measured on RMAN 23.26.4 (container ora, FREE; syntax errors only): `restore|recover database|tablespace|datafile ... until scn|sequence|time <value> bar` is refused
 * with the continuation list of the verb (`thread` is offered only right after `until sequence n`, and not once `thread t` was typed), at the column of the word. The simulator ran the command (a stray word after
 * the clause was never read). The clause's own continuations (`recover database until scn 5 noredo|skip offline`, `restore ... from tag`, `preview`) stay accepted: witnesses built in the same lab.
 * Discriminated with git stash on src/terminal: 18 of the 24 cases fall against the state before the series (two belong to SET UNTIL SEQUENCE ... THREAD, six to PREVIEW; the last five fall against the commit just before); the six witnesses (valid continuations, and `restore database until ... preview bar` which an earlier commit closed) pass either way (valid continuations).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

const MEASURED: ReadonlyArray<readonly [string, number, string]> = [
  ["restore database until scn 5 bar", 30, "asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, to restore point, until restore point, until, using, validate, ;"],
  ["restore database until sequence 5 bar", 35, "asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, thread, to restore point, until restore point, until, using, validate, ;"],
  ["restore database until sequence 5 thread 1 bar", 44, "asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, to restore point, until restore point, until, using, validate, ;"],
  ["restore database until time 'x' bar", 33, "asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, to restore point, until restore point, until, using, validate, ;"],
  ["restore tablespace users until scn 5 bar", 38, "asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, to restore point, until restore point, until, using, validate, ;"],
  ["restore datafile 1 until scn 5 bar", 32, "asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, to restore point, until restore point, until, using, validate, ;"],
  ["recover database until scn 5 bar", 30, "allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, fromforeign, frompreplugin, from service, high, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, skip, snapshot, test, to restore point, undo, until restore point, until, using, validate, ;"],
  ["recover database until time 'x' bar", 33, "allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, fromforeign, frompreplugin, from service, high, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, skip, snapshot, test, to restore point, undo, until restore point, until, using, validate, ;"],
  ["recover database until sequence 5 bar", 35, "allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, fromforeign, frompreplugin, from service, high, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, skip, snapshot, test, thread, to restore point, undo, until restore point, until, using, validate, ;"],
  ["recover tablespace users until scn 5 bar", 38, "allow, archivelog, auxiliary, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, fromforeign, frompreplugin, from service, high, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, preview, remap, restore, section, skip offline, skip readonly, skip, snapshot, test, to restore point, undo, until restore point, until, using, validate, ;"],
];

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('a stray word after the value of UNTIL', () => {
  it.each(MEASURED)('%s', (statement, column, list) => {
    const out = batch(`${statement};`);
    expect(out).toContain(`RMAN-01009: syntax error: found "identifier": expecting one of: "${list}"`);
    expect(out).toContain('RMAN-01008: the bad identifier was: bar');
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
  it.each([
    'recover database until scn 5 noredo',
    'recover database until scn 5 skip offline',
    "restore database until scn 5 from tag 'x'",
    'restore database until scn 5 preview',
  ])('witness: %s is not a syntax error', (statement) => {
    expect(batch(`${statement};`)).not.toContain('RMAN-00558');
  });
});

describe('SET UNTIL SEQUENCE n THREAD (measured on RMAN 23.26.4 with the same container)', () => {
  it('thread without a number expects an integer', () => {
    const out = batch('set until sequence 5 thread;');
    expect(out).toContain('RMAN-01009: syntax error: found ";": expecting one of: "integer, "');
    expect(out).toContain('RMAN-01007: at line 1 column 28 file: standard input');
  });
  it('a word after the thread number expects newline or ;', () => {
    const out = batch('set until sequence 5 thread 1 bar;');
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "newline, ;"');
    expect(out).toContain('RMAN-01008: the bad identifier was: bar');
    expect(out).toContain('RMAN-01007: at line 1 column 31 file: standard input');
  });
});

describe('PREVIEW after the value of UNTIL', () => {
  it('a word after preview lists the preview continuations', () => {
    const out = batch('restore database until scn 5 preview bar;');
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "asdecrypted, asencrypted, by, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, plugin tag, preview, recall, section, skip preplugin, skip readonly, summary, to restore point, to, until restore point, until, using, validate, ;"');
    expect(out).toContain('RMAN-01007: at line 1 column 38 file: standard input');
  });
  it.each(['summary', 'recall'])('witness: preview %s stays valid', (word) => {
    expect(batch(`restore database until scn 5 preview ${word};`)).not.toContain('RMAN-00558');
  });
});

describe('PREVIEW [SUMMARY|RECALL] followed by a word, with and without UNTIL (measured on RMAN 23.26.4)', () => {
  it.each([
    ["recover database until scn 5 preview bar", 38, "allow, archivelog, auxiliary, by, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, plugin tag, preview, recall, remap, restore, section, skip offline, skip readonly, summary, test, to, undo, using, validate, comma, ;"],
    ["recover database preview bar", 26, "allow, archivelog, auxiliary, by, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, plugin tag, preview, recall, remap, restore, section, skip offline, skip readonly, summary, test, to, undo, using, validate, comma, ;"],
    ["recover database preview summary bar", 34, "allow, archivelog, auxiliary, by, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, plugin tag, preview, recall, remap, restore, section, skip offline, skip readonly, summary, test, to, undo, using, validate, comma, ;"],
    ["recover database until scn 5 preview summary bar", 46, "allow, archivelog, auxiliary, by, check, clear, datapump, delete, drop, dump, exclude, file_name_convert, from, frompreplugin, from service, nonlogged, noparallel, noredo, notableimport, parallel, pfile, plugin dblink, plugin file, plugin tag, preview, recall, remap, restore, section, skip offline, skip readonly, summary, test, to, undo, using, validate, comma, ;"],
    ["restore database preview summary bar", 34, "asdecrypted, asencrypted, by, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, plugin tag, preview, recall, section, skip preplugin, skip readonly, summary, to restore point, to, until restore point, until, using, validate, ;"],
  ])('%s', (statement, column, list) => {
    const out = batch(`${statement};`);
    expect(out).toContain(`RMAN-01009: syntax error: found "identifier": expecting one of: "${list}"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
});
