/**
 * `restore|recover|validate database <name> <word>` measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, syntax errors only): the first word after DATABASE is read as a pluggable database name, so the
 * second one is the first unacceptable word (RMAN-01009 with the long list of the verb, RMAN-01008, column of that word: 22 for restore and recover, 23 for validate).
 * The simulator ran the restore (`restore database foo bar baz`), said `unsupported RECOVER clause` or `unknown command`. A keyword after the name (`restore database foo preview`) stays valid.
 * Also checked against the same container: `restore database until restore point foo bar`, `to restore point foo bar` and `show ... for foo` already matched (the TODO.md entry that listed them was stale).
 * Discriminated with git stash on src/terminal: 3 of the 4 cases fall; the witness (a keyword after the name is not refused) passes either way.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('a stray word after a database name', () => {
  it('RESTORE stops at the second word', () => {
    const out = run('restore database foo bar baz;');
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "allforeign, application, archivelog, asdecrypted');
    expect(out).toContain('until, using, validate, comma, (, ;"');
    expect(out).toContain('RMAN-01008: the bad identifier was: bar');
    expect(out).toContain('RMAN-01007: at line 1 column 22 file: standard input');
  });

  it('RECOVER stops at the second word', () => {
    const out = run('recover database foo bar baz;');
    expect(out).toContain('found "identifier": expecting one of: "allow, application, archivelog, auxiliary');
    expect(out).toContain('validate, comma, ;"');
    expect(out).toContain('RMAN-01007: at line 1 column 22 file: standard input');
  });

  it('VALIDATE stops at the second word', () => {
    const out = run('validate database foo bar baz;');
    expect(out).toContain('found "identifier": expecting one of: "check, device, from, include, mirror, noexclude, nonlogged, plus, section, skipoffline, skip readonly, skipinaccessible, comma, ;"');
    expect(out).toContain('RMAN-01007: at line 1 column 23 file: standard input');
  });

  it('witness: a keyword after the name is not refused', () => {
    expect(run('restore database foo preview;')).not.toContain('RMAN-01009');
  });
});
