/**
 * Syntax errors inside a one-line RUN block and a few verbs measured on RMAN 23.26.4 (container ora; 32 statements, every one refused at parse time, columns included; `run { shutdown foo; }` and
 * `run { startup foo; }` are parse errors too and did not touch the instance). Inside `run { ... }` the column is the one of the bad token in the WHOLE line (`run { delete foo;` is column 14), an empty block
 * (`run { }`) or an empty statement (`run { ; }`) is found "}" / ";" with the list of the statements a block accepts, `allocate channel;` expects `channel_id, ...` and `switch datafile;` also offers `all`
 * (the top-level lists differ), the stray word after `delete` is offered the list without `global` and `script`, and `send;`, `shutdown foo;` and `startup foo;` have their own lists at the top level too.
 * The simulator counted the column from the start of the statement, accepted the empty block and statement, and answered `unknown command` for show/crosscheck/send/shutdown/startup inside a block.
 * Left in TODO.md: `run { restore database foo; }` (RMAN-06813 pluggable name) and `run { alter; }` (ORA-00921 through RMAN-03002 `sql statement`).
 * Long lists are compared by their first 30 and last 24 characters. Discriminated with git stash on src/terminal: 19 of the 32 cases fall.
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

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('syntax errors inside a RUN block', () => {
  it.each<[string, string, string, string | undefined, number]>([
    ["run { foo; }", "identifier", "allocate, alter, analyze, asso…h, transport, truncate, ", "foo", 7],
    ["run { show all foo; }", "identifier", "for, ;", "foo", 16],
    ["run { ; }", ";", "allocate, alter, analyze, asso…h, transport, truncate, ", undefined, 7],
    ["run { backup; }", ";", "application, archivelog, as, a…, validate, xml backup, ", undefined, 13],
    ["run { }", "}", "allocate, alter, analyze, asso…h, transport, truncate, ", undefined, 7],
    ["run { set until scn; }", ";", "integer, ", undefined, 20],
    ["run { sql; }", ";", "alter, analyze, associate stat…er, single-quoted-string", undefined, 10],
    ["run { list backup foo; }", "list", "allocate, alter, analyze, asso…h, transport, truncate, ", undefined, 7],
    ["run { crosscheck backup foo; }", "identifier", "backed, completed, controlfile…, guid, like, of, tag, ;", "foo", 25],
    ["run { delete foo; }", "identifier", "archivelog, backuppiece, backu…roxy, preplugin, raftlog", "foo", 14],
    ["run { configure foo; }", "identifier", "archivelog, auxiliary, auxname…g, retention, snapshot, ", "foo", 17],
    ["run { exit; }", "exit", "allocate, alter, analyze, asso…h, transport, truncate, ", undefined, 7],
    ["run { run { show all; } }", "run", "allocate, alter, analyze, asso…h, transport, truncate, ", undefined, 7],
    ["run { allocate channel; }", ";", "channel_id, double-quoted-stri…, single-quoted-string, ", undefined, 23],
    ["run { backup database format; }", ";", "new, double-quoted-string, single-quoted-string, ", undefined, 29],
    ["run { show all foo; show all bar; }", "identifier", "for, ;", "foo", 16],
    ["run { list failure; }", "list", "allocate, alter, analyze, asso…h, transport, truncate, ", undefined, 7],
    ["run { recover foo; }", "identifier", "allow, application, archivelog…t, undo, using, validate", "foo", 15],
    ["run { switch datafile; }", ";", "all, double-quoted-string, integer, single-quoted-string", undefined, 22],
    ["run { catalog; }", ";", "archivelog, backuppiece, backu…raftlog, recovery, start", undefined, 14],
    ["run { report foo; }", "identifier", "device, need, obsolete, of, sc…recoverable, using, with", "foo", 14],
    ["run { validate foo; }", "identifier", "application, archivelog, backu…ible, spfile, tablespace", "foo", 16],
    ["run { change foo; }", "identifier", "archivelog, backuppiece, backu…roxy, preplugin, raftlog", "foo", 14],
    ["run { send; }", ";", "channel, device, double-quoted-string, single-quoted-string", undefined, 11],
    ["run { spool; }", "spool", "allocate, alter, analyze, asso…h, transport, truncate, ", undefined, 7],
    ["run { shutdown foo; }", "identifier", "abort, immediate, newline, normal, transactional, ;", "foo", 16],
    ["run { startup foo; }", "identifier", "dba, force, mount, newline, nomount, pfile, ;", "foo", 15],
    ["send;", ";", "channel, device, double-quoted-string, single-quoted-string", undefined, 5],
    ["shutdown foo;", "identifier", "abort, immediate, newline, normal, transactional, ;", "foo", 10],
    ["startup foo;", "identifier", "dba, force, mount, newline, nomount, pfile, ;", "foo", 9],
    ["delete foo;", "identifier", "archivelog, backuppiece, backu…eplugin, raftlog, script", "foo", 8],
    ["restore foo;", "identifier", "allforeign, application, archi…g, validate, xml file, (", "foo", 9],
  ])('%s', (line, found, list, bad, column) => {
    const out = run(line);
    const [first, last] = list.split('\u2026');
    const body = last === undefined ? escape(first) : `${escape(first)}.*${escape(last)}`;
    expect(out).toMatch(new RegExp(`RMAN-01009: syntax error: found "${escape(found)}": expecting one of: "${body}"`));
    if (bad !== undefined) expect(out).toContain(`RMAN-01008: the bad identifier was: ${bad}`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
});
