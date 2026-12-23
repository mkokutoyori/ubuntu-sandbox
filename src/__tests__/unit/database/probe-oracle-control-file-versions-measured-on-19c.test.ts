/**
 * Measured on Oracle 19.3 (docker exec ora19, sqlplus / as sysdba):
 * - every copy of the control file carries a version (V$DATABASE.CONTROLFILE_SEQUENCE#) that a log switch, a checkpoint, a tablespace created, altered
 *   or dropped raises, and that a query leaves alone;
 * - a copy taken before a shutdown and put back in place of the second copy stops STARTUP at the mount: `ORA-00214: control file '<newer>' version n
 *   inconsistent with file '<older>' version m`; the newer file is named first wherever it stands in CONTROL_FILES; the instance stays STARTED,
 *   ALTER DATABASE MOUNT answers the same, and both `cp` of the newer copy over the older one and a second attempt open the database.
 * Discriminated with `git stash push -- src/database src/adapters src/terminal`: 4 of the 6 cases fall (the database opened with any mix of copies and
 * CONTROLFILE_SEQUENCE# was always 1). Pass either way: the WITNESS (identical copies put back before STARTUP open the database) and the copy replaced by
 * the content of the other one, a non-regression (once versions were compared, that copy was no longer written and the next STARTUP failed).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

const DATA = '/u01/app/oracle/oradata/ORCL';
const FIRST = `${DATA}/control01.ctl`;
const SECOND = `${DATA}/control02.ctl`;

let lab: RmanLab;

const sql = (script: string): string => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'Q'\nset lines 300\n${script}\nQ`);
const copy = (from: string, to: string): string => lab.sh(lab.prod, `cp ${from} ${to}`);
const version = (): number => Number(/(\d+)\s*$/.exec(sql('set head off\nselect controlfile_sequence# from v$database;').trim())?.[1]);

const inconsistent = (newer: string, older: string): RegExp =>
  new RegExp(`ORA-00214: control file '${newer}' version (\\d+)\\s+inconsistent with file '${older}' version (\\d+)`);

const agePast = (): void => {
  copy(FIRST, '/tmp/old.ctl');
  sql('alter system switch logfile;\nalter system checkpoint;\nshutdown immediate');
};

beforeEach(async () => {
  resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('control file versions measured on 19.3', () => {
  it('raises CONTROLFILE_SEQUENCE# on a structural change and leaves it alone on a query', () => {
    const before = version();
    expect(version()).toBe(before);
    sql(`create tablespace z56 datafile '${DATA}/z56.dbf' size 1m;`);
    const after = version();
    expect(after).toBeGreaterThan(before);
    sql('alter system checkpoint;');
    expect(version()).toBeGreaterThan(after);
  });

  it('refuses to mount when the second copy is older, and keeps the instance started', () => {
    agePast();
    copy('/tmp/old.ctl', SECOND);
    const out = sql('startup\nselect status from v$instance;\nalter database mount;');
    const [, newer, older] = inconsistent(FIRST, SECOND).exec(out) ?? [];
    expect(Number(newer)).toBeGreaterThan(Number(older));
    expect(out).toMatch(/STATUS\s+-+\s+STARTED/);
    expect(out.match(/ORA-00214/g)).toHaveLength(2);
    expect(out).not.toContain('Database mounted.');
  });

  it('names the newer file first when the older one is the first copy', () => {
    agePast();
    copy('/tmp/old.ctl', FIRST);
    expect(sql('startup')).toMatch(inconsistent(SECOND, FIRST));
  });

  it('opens once the newer copy replaces the older one', () => {
    agePast();
    copy('/tmp/old.ctl', SECOND);
    expect(sql('startup')).toContain('ORA-00214');
    copy(FIRST, SECOND);
    expect(sql('alter database mount;\nalter database open;\nselect status from v$instance;')).toMatch(/Database altered\.\s+Database altered\.[\s\S]*OPEN/);
  });

  it('keeps writing the copy that was replaced by the content of the other one', () => {
    agePast();
    copy(FIRST, SECOND);
    sql('startup\nalter system switch logfile;\nalter system checkpoint;\nshutdown immediate');
    expect(sql('startup')).toContain('Database opened.');
  });

  it('WITNESS: identical copies open the database', () => {
    agePast();
    copy(FIRST, SECOND);
    expect(sql('startup')).toContain('Database opened.');
  });
});
