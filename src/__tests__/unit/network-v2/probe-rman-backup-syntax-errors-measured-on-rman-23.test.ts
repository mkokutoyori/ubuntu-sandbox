/**
 * BACKUP syntax errors measured on RMAN 23.26.4 (container ora; 53 statements, every one refused at parse time, columns included; none of them started a backup).
 * Incomplete clauses end on the word the grammar still needs: `include current` (controlfile), `keep until` (time), `keep until time` / `not backed up since time` (the two quoted-string kinds), `not backed up since`
 * (time), `current` (controlfile), `current controlfile for` (farsync, standby), `spfile format` (new + quoted strings), `section size` and `archivelog from sequence` (integer). A stray word after a scope is
 * `found "identifier"` + the bad identifier with the long clause list (`archivelog all foo` and `spfile foo` (a list without root and the string kinds), `current controlfile foo` (the same list plus `for`), `incremental level 0 foo`
 * with its own list, `datafile abc` expecting an integer), `skip`, `maxcorrupt` and `duration` after DATABASE are `found "<word>"` with that list, `format 5` is `found "integer"`, `filesperset abc` expects an
 * integer. The simulator accepted ten of the incomplete clauses and most stray words without any error, or answered `unknown command`.
 * Long lists are compared by their first 30 and last 24 characters. Discriminated with git stash on src/terminal: 22 of the 53 cases fall; the other 31 (already measured, table or gate) pass either way
 * and serve as witnesses that the new gate does not swallow a statement the table already answered.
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

describe('BACKUP syntax errors', () => {
  it.each<[string, string, string, string | undefined, number]>([
    ["backup incremental level;", ";", "integer, ", undefined, 25],
    ["backup as;", ";", "backupset, compressed, copy, nonsparse, sparse", undefined, 10],
    ["backup as compressed;", ";", "backupset", undefined, 21],
    ["backup database format;", ";", "new, double-quoted-string, single-quoted-string, ", undefined, 23],
    ["backup database tag;", ";", "double-quoted-string, identifier, single-quoted-string, ", undefined, 20],
    ["backup database filesperset;", ";", "integer, ", undefined, 28],
    ["backup database include;", ";", "current", undefined, 24],
    ["backup database include current;", ";", "controlfile", undefined, 32],
    ["backup database keep;", ";", "forever, until", undefined, 21],
    ["backup database keep until;", ";", "time", undefined, 27],
    ["backup database keep until time;", ";", "double-quoted-string, single-quoted-string, ", undefined, 32],
    ["backup database skip;", "skip", "application, archivelog, auxil\u2026ngle-quoted-string, (, ;", undefined, 17],
    ["backup database not backed up since;", ";", "time", undefined, 36],
    ["backup database not backed up since time;", ";", "double-quoted-string, single-quoted-string, ", undefined, 41],
    ["backup database delete;", ";", "all, input", undefined, 23],
    ["backup tablespace;", ";", "root, double-quoted-string, identifier, single-quoted-string", undefined, 18],
    ["backup datafile;", ";", "double-quoted-string, integer, single-quoted-string", undefined, 16],
    ["backup datafile abc;", "identifier", "double-quoted-string, integer, single-quoted-string", "abc", 17],
    ["backup archivelog;", ";", "all, from, high, like, low, scn, sequence, time, until", undefined, 18],
    ["backup archivelog like;", ";", "double-quoted-string, single-quoted-string", undefined, 23],
    ["backup archivelog from;", ";", "scn, sequence, time", undefined, 23],
    ["backup archivelog from sequence;", ";", "integer, ", undefined, 32],
    ["backup current;", ";", "controlfile", undefined, 15],
    ["backup current controlfile for;", ";", "farsync, standby", undefined, 31],
    ["backup spfile format;", ";", "new, double-quoted-string, single-quoted-string, ", undefined, 21],
    ["backup copy of;", ";", "application, database, databas\u2026e, pluggable, tablespace", undefined, 15],
    ["backup validate;", ";", "application, archivelog, as, a\u2026 unplug into, validate, ", undefined, 16],
    ["backup controlfilecopy;", ";", "all, like, double-quoted-string, single-quoted-string", undefined, 23],
    ["backup backupset;", ";", "all, completed, from, integer", undefined, 17],
    ["backup device;", ";", "type", undefined, 14],
    ["backup device type;", ";", "disk, double-quoted-string, id\u2026, single-quoted-string, ", undefined, 19],
    ["backup section;", ";", "size", undefined, 15],
    ["backup section size;", ";", "integer, ", undefined, 20],
    ["backup database section size;", ";", "integer, ", undefined, 29],
    ["backup database maxsetsize;", ";", "integer, ", undefined, 27],
    ["backup database maxcorrupt;", "maxcorrupt", "application, archivelog, auxil\u2026ngle-quoted-string, (, ;", undefined, 17],
    ["backup database check;", "check", "application, archivelog, auxil\u2026ngle-quoted-string, (, ;", undefined, 17],
    ["backup database diskratio;", ";", "integer, ", undefined, 26],
    ["backup database duration;", "duration", "application, archivelog, auxil\u2026ngle-quoted-string, (, ;", undefined, 17],
    ["backup database plus;", ";", "archivelog", undefined, 21],
    ["backup tablespace users foo;", "identifier", "application, archivelog, auxil\u2026ckup, colon, comma, (, ;", "foo", 25],
    ["backup datafile 1 foo;", "identifier", "application, archivelog, auxil\u2026 xml backup, comma, (, ;", "foo", 19],
    ["backup archivelog all foo;", "identifier", "application, archivelog, auxil\u2026ag, to, xml backup, (, ;", "foo", 23],
    ["backup spfile foo;", "identifier", "application, archivelog, auxil\u2026ag, to, xml backup, (, ;", "foo", 15],
    ["backup current controlfile foo;", "identifier", "application, archivelog, auxil\u2026ag, to, xml backup, (, ;", "foo", 28],
    ["backup database skip foo;", "skip", "application, archivelog, auxil\u2026ngle-quoted-string, (, ;", undefined, 17],
    ["backup database tag 'a' foo;", "identifier", "application, archivelog, auxil\u2026ag, to, xml backup, (, ;", "foo", 25],
    ["backup as foo;", "identifier", "backupset, compressed, copy, nonsparse, sparse", "foo", 11],
    ["backup foo;", "identifier", "application, archivelog, as, a\u2026, validate, xml backup, ", "foo", 8],
    ["backup incremental level 0 foo;", "identifier", "all, application, archivelog, \u2026 unplug into, validate, ", "foo", 28],
    ["backup incremental level foo;", "identifier", "integer, ", "foo", 26],
    ["backup database format 5;", "integer", "new, double-quoted-string, single-quoted-string, ", undefined, 24],
    ["backup database filesperset abc;", "identifier", "integer, ", "abc", 29],  ])('%s', (line, found, list, bad, column) => {
    const out = run(line);
    const [head, tail] = list.split('…');
    const body = tail === undefined ? escape(head) : `${escape(head)}.*${escape(tail)}`;
    expect(out).toMatch(new RegExp(`RMAN-01009: syntax error: found "${escape(found)}": expecting one of: "${body}"`));
    if (bad !== undefined) expect(out).toContain(`RMAN-01008: the bad identifier was: ${bad}`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
    expect(out).not.toContain('Finished backup');
  });
});
