/**
 * ALLOCATE CHANNEL options and BACKUP DATABASE pieces measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4) (throwaway container from the image of `ora`, box FREE):
 * - an option the statement does not know is refused with RMAN-01009 `found "identifier": expecting one of: "auxiliary, connect, format, maxopenfiles, maxpiecesize, parms, rate, send, to, ;"`,
 *   RMAN-01008 and the column of the word (44 for `run { allocate channel c1 device type disk foo 5; }`); `maxpiecesize` without a number stops at `;` with `expecting one of: "integer, "`;
 * - FORMAT and MAXPIECESIZE of the channel that does the work apply to the backup (c1 here, the first one allocated: a MAXPIECESIZE given to c2 changes nothing);
 * - a BACKUP DATABASE cut by MAXPIECESIZE writes ONE set of N pieces per container (#Pieces N in LIST BACKUP SUMMARY), not N sets;
 * - %U expands to `%u_%s_%p_%c` (set count between the name and the piece number), where the documentation says `%u_%p_%c`.
 * The simulator ignored every option after DEVICE TYPE (rule 6), made one set per piece for BACKUP DATABASE and left the set count out of %U.
 * Discriminated with git stash on src/terminal: 5 of the 7 cases fall; two pass either way: the plain channel (witness) and the MAXPIECESIZE of the second channel (nothing was applied before, nothing is applied now).
 * Corrected later: the %U bullet is the form of 23.26.4, while the simulator prints the 19c banner. RMAN 19.9.1 (container ora19) named FORMAT '/tmp/st_%s_%t_%U'
 * st_3_1252447193_035adkup_1_1, so %U is `%u_%p_%c` there, as the documentation says; 23.26.4 named the same format st_2_1797718422_02mc0lol_2_1_1. The two
 * cases that read %U now pin the 19c form (probe-oracle-stamps-measured-on-19c-and-23 measures it).
 * The MAXPIECESIZE cases are sized against the occupied bytes (USERS 3080192, the database 1419706368), because a backup set holds only the occupied blocks
 * (probe-rman-backup-set-holds-only-occupied-blocks); they first cut the whole files, which pinned that defect.
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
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
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

const handles = (out: string): string[] => [...out.matchAll(/piece handle=(\S+)/g)].map(match => match[1]);

describe('ALLOCATE CHANNEL options', () => {
  it('refuses a word it does not know, with the list and the column', () => {
    const out = run('run { allocate channel c1 device type disk foo 5; }');
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "auxiliary, connect, format, maxopenfiles, maxpiecesize, parms, rate, send, to, ;"');
    expect(out).toContain('RMAN-01008: the bad identifier was: foo');
    expect(out).toContain('RMAN-01007: at line 1 column 44 file: standard input');
  });

  it('wants a number after maxpiecesize', () => {
    const out = run('run { allocate channel c1 device type disk maxpiecesize; }');
    expect(out).toContain('RMAN-01009: syntax error: found ";": expecting one of: "integer, "');
    expect(out).toContain('RMAN-01007: at line 1 column 56 file: standard input');
  });

  it('applies FORMAT and MAXPIECESIZE of the channel', () => {
    const out = run("run { allocate channel c1 device type disk format '/tmp/zy_%U.bkp' maxpiecesize 1m; backup datafile 4 tag 'AF2'; }");
    expect(handles(out).length).toBe(3);
    expect(handles(out).every(handle => /^\/tmp\/zy_\w{8}_\d+_1\.bkp$/.test(handle))).toBe(true);
    expect(out.match(/backup set complete/g)?.length).toBe(1);
  });

  it('ignores the MAXPIECESIZE of a channel that does not do the work', () => {
    const out = run("run { allocate channel c1 device type disk; allocate channel c2 device type disk maxpiecesize 1m; backup datafile 4 tag 'AF3'; }");
    expect(handles(out).length).toBe(1);
  });

  it('witness: a channel without options backs up one plain piece', () => {
    const out = run("run { allocate channel c1 device type disk; backup datafile 4 tag 'AF0'; }");
    expect(handles(out).length).toBe(1);
  });
});

describe('BACKUP DATABASE with MAXPIECESIZE', () => {
  it('writes one set of five pieces', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 300M;');
    run("BACKUP DATABASE TAG 'MP1';");
    const summary = run('LIST BACKUP SUMMARY;');
    expect(summary).toMatch(/^\d+\s+B\s+F\s+A\s+DISK\s+\S+\s+5\s+1\s+NO\s+MP1$/m);
  });
});

describe('%U', () => {
  it('expands %U to the name, the piece number and the copy number, as RMAN 19c does', () => {
    const out = run("BACKUP DATAFILE 4 FORMAT '/tmp/u_%U.bkp' TAG UU;");
    expect(handles(out)[0]).toMatch(/^\/tmp\/u_\w{8}_1_1\.bkp$/);
  });
});
