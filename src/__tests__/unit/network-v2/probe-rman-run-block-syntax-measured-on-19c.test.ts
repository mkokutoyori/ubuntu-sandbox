/**
 * Syntax errors inside RUN { ... } measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, `rman target /` fed through stdin). The block is parsed before anything runs and the first bad statement aborts it: LIST is refused in a block
 * (`found "list"` at the column of the word), an unknown first word is `found "identifier"` + RMAN-01008 + the column, an incomplete statement is `found ";"` at the column of the semicolon; all three list the keywords
 * a block may start with. Typed on several lines, the error is printed at the offending line (`at line 2 column 1`, the `run {` line being line 1) and the block is abandoned: the lines after it are read as ordinary commands.
 * Discriminated with git stash on src/terminal: 5 of the 6 cases fall (the block ran its statements or reported line 1 column 1); the case that passes either way is the witness that a valid block still runs.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return (line: string): string => created.subShell.processLine(line).output.join('\n');
}

const BODY = 'advise, allocate, alter, analyze, associate statistics, audit, backup, begin, @, call, catalog, change, comment, commit';

describe('RUN block syntax', () => {
  it('WITNESS: a valid block runs', () => {
    expect(session()('run { report schema; }')).toContain('List of Permanent Datafiles');
  });

  it('LIST in a block is refused at the column of the word', () => {
    const out = session()('run { list backup summary; }');
    expect(out).toContain(`RMAN-01009: syntax error: found "list": expecting one of: "${BODY}`);
    expect(out).toMatch(/RMAN-01007: at line 1 column 7 file: standard input$/);
  });

  it('an unknown first word is an identifier with its column', () => {
    const out = session()('run { report schema; foo; }');
    expect(out).toContain('found "identifier": expecting one of: "advise, allocate, alter');
    expect(out).toMatch(/RMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 22 file: standard input$/);
    expect(out).not.toContain('List of Permanent Datafiles');
  });

  it('an incomplete statement is found ";" at the semicolon', () => {
    const out = session()('run { backup tag; }');
    expect(out).toContain('found ";": expecting one of: "double-quoted-string, identifier, single-quoted-string, "');
    expect(out).toMatch(/RMAN-01007: at line 1 column 17 file: standard input$/);
  });

  it('typed on several lines the error comes at its line and the block is abandoned', () => {
    const text = session();
    expect(text('run {')).toBe('');
    const out = text('list backup summary;');
    expect(out).toMatch(/found "list"[^\n]*\nRMAN-01007: at line 2 column 1 file: standard input$/);
    expect(text('report schema;')).toContain('List of Permanent Datafiles');
    expect(text('}')).toContain('found "}"');
  });

  it('indentation counts in the column', () => {
    const text = session();
    text('run {');
    expect(text('    list backup;')).toMatch(/at line 2 column 5 file/);
  });
});
