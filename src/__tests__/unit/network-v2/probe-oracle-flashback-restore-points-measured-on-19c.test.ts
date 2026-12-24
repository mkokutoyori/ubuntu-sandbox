/**
 * Probe: Flashback Database on normal, preserved and guaranteed restore points.
 *
 * Authority: transcripts p44 and p45 of Oracle Database 19.3 (SQL*Plus and RMAN),
 * the same scripts being replayed on the simulator and compared line by line.
 *
 * Measured before the change: one small file per commit in the recovery area, a
 * guaranteed point pinned nothing and was accepted in NOARCHIVELOG, the options
 * PRESERVE and AS OF were refused, a flashed back database could be neither
 * read nor recovered to the present, the recovery area ignored the logs.
 *
 * Discrimination (git stash of src/database, src/adapters, src/terminal): 12 of the
 * 13 cases fall; the one that passes either way is the witness of the lab
 * (FLASHBACK ON is accepted once in ARCHIVELOG).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
const sql = (...lines: string[]): string => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEOF`);
const answer = (query: string): string => sql('set heading off feedback off', query).replace(/\s+/g, ' ').trim();
const remount = (): string => sql('shutdown immediate', 'startup mount');
const FLB = '/u01/app/oracle/fast_recovery_area/ORCL/flashback';

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
  lab = await buildRmanLab();
});

const archivelog = (): void => { sql('shutdown immediate', 'startup mount', 'alter database archivelog;', 'alter database open;'); };

const migration = (): void => {
  sql('create table gifts (id number);', 'insert into gifts values (1);', 'commit;', 'create restore point before_it guarantee flashback database;',
    'insert into gifts values (2);', 'commit;');
};

describe('turning Flashback on and off', () => {
  it('witness: accepted once in ARCHIVELOG', () => {
    archivelog();
    expect(sql('alter database flashback on;')).toContain('Database altered.');
  });

  it('names the refusal and its reason', () => {
    expect(sql('alter database flashback on;')).toMatch(/ORA-38706: Cannot turn on FLASHBACK DATABASE logging\.\nORA-38707/);
    archivelog();
    sql('alter database flashback on;');
    expect(sql('alter database flashback on;')).toMatch(/ORA-38706[^\n]*\nORA-38713: Flashback Database logging is already turned on\./);
    remount();
    expect(sql('alter database noarchivelog;')).toContain('ORA-38774');
  });
});

describe('creating restore points', () => {
  it('a guaranteed one needs ARCHIVELOG', () => {
    expect(sql('create restore point g guarantee flashback database;')).toMatch(/ORA-38784: Cannot create restore point 'G'\.\nORA-38785/);
  });

  it('accepts PRESERVE and AS OF SCN, refuses the future and a guarantee in the past', () => {
    archivelog();
    const scn = answer('select current_scn from v$database;');
    expect(sql(`create restore point p as of scn ${scn} preserve;`)).toContain('Restore point created.');
    expect(answer("select scn, preserved, guarantee_flashback_database from v$restore_point where name = 'P';")).toBe(`${scn} YES NO`);
    expect(sql('create restore point f as of scn 99999999999;')).toContain('ORA-38865');
    expect(sql(`create restore point h as of scn ${scn} guarantee flashback database;`)).toContain('ORA-38864');
  });

  it('a guaranteed one alone keeps one 200 MB log until it is dropped', () => {
    archivelog();
    migration();
    expect(answer('select flashback_on from v$database;')).toBe('RESTORE POINT ONLY');
    expect(answer('select storage_size from v$restore_point;')).toBe('209715200');
    expect(lab.sh(lab.prod, `ls -l ${FLB}`)).toMatch(/ 209723392 .*o1_mf_\w{8}_\.flb/);
    expect(answer("select number_of_files from v$recovery_area_usage where file_type = 'FLASHBACK LOG';")).toBe('1');
    sql('drop restore point before_it;');
    expect(answer('select flashback_on from v$database;')).toBe('NO');
    expect(lab.sh(lab.prod, `ls ${FLB}`).trim()).toBe('');
  });
});

describe('going back', () => {
  it('reads the past, then RECOVER brings the present back', () => {
    archivelog();
    migration();
    remount();
    expect(sql('flashback database to restore point before_it;')).toContain('Flashback complete.');
    expect(sql('alter database open;')).toContain('ORA-01589');
    sql('alter database open read only;');
    expect(answer('select count(*) from gifts;')).toBe('1');
    remount();
    expect(sql('recover database;')).toContain('Media recovery complete.');
    expect(sql('alter database open;')).toContain('Database altered.');
    expect(answer('select count(*) from gifts;')).toBe('2');
  });

  it('OPEN RESETLOGS settles it, drops the later tablespace and keeps the restore point', () => {
    archivelog();
    migration();
    sql("create tablespace late datafile '/u01/app/oracle/oradata/ORCL/late01.dbf' size 10m;");
    remount();
    sql('flashback database to restore point before_it;', 'alter database open resetlogs;');
    expect(answer('select count(*) from gifts;')).toBe('1');
    expect(answer("select count(*) from dba_tablespaces where tablespace_name = 'LATE';")).toBe('0');
    expect(lab.sh(lab.prod, 'ls /u01/app/oracle/oradata/ORCL')).not.toContain('late01');
    expect(answer('select name from v$restore_point;')).toBe('BEFORE_IT');
  });

  it('an added column leaves with the past and comes back with the present', () => {
    archivelog();
    migration();
    sql("alter table gifts add (currency varchar2(3) default 'EUR');", "insert into gifts values (5, 'USD');", 'commit;');
    remount();
    sql('flashback database to restore point before_it;', 'alter database open read only;');
    expect(answer("select count(*) from dba_tab_columns where table_name = 'GIFTS';")).toBe('1');
    remount();
    sql('recover database;', 'alter database open;');
    expect(answer("select id, currency from gifts order by id;")).toBe('1 EUR 2 EUR 5 USD');
    remount();
    sql('flashback database to restore point before_it;', 'alter database open resetlogs;');
    expect(sql('insert into gifts values (6);')).toContain('1 row created.');
  });

  it('a key freed by the return is free again, the row index following the restored rows', () => {
    archivelog();
    sql('create table keyed (id number primary key);', 'insert into keyed select level from dual connect by level <= 500;', 'commit;',
      'create restore point before_key guarantee flashback database;', 'insert into keyed values (501);', 'commit;', 'insert into keyed values (501);');
    remount();
    sql('flashback database to restore point before_key;', 'alter database open resetlogs;');
    expect(sql('insert into keyed values (501);')).toContain('1 row created.');
    expect(sql('insert into keyed values (7);')).toContain('ORA-00001');
  });

  it('with logging off only a guaranteed point is reachable', () => {
    archivelog();
    sql('create restore point plain;');
    remount();
    expect(sql('flashback database to restore point plain;')).toContain("ORA-38782: cannot flashback database to non-guaranteed restore point 'PLAIN'");
    expect(sql('flashback database to scn 1;')).toContain('ORA-38726');
  });

  it('TO BEFORE RESETLOGS returns to the abandoned branch', () => {
    archivelog();
    sql('alter database flashback on;');
    migration();
    remount();
    sql('flashback database to restore point before_it;', 'alter database open resetlogs;', 'insert into gifts values (3);', 'insert into gifts values (4);', 'commit;');
    remount();
    expect(sql('flashback database to before resetlogs;')).toContain('Flashback complete.');
    sql('alter database open read only;');
    expect(answer('select count(*) from gifts;')).toBe('1');
  });
});

describe('neighbours', () => {
  it('FLASHBACK TABLE needs row movement, enabled before the point', () => {
    archivelog();
    sql('create user u identified by Pw_12345 quota unlimited on users;', 'create table u.t (a number);', 'insert into u.t values (1);', 'commit;', 'create restore point rp;');
    expect(sql('flashback table u.t to restore point rp;')).toContain('ORA-08189');
    sql('alter table u.t enable row movement;');
    expect(sql('flashback table u.t to restore point rp;')).toContain('ORA-01466');
  });

  it('SQL*Plus RECOVER does not know UNTIL RESTORE POINT', () => {
    archivelog();
    remount();
    expect(sql('recover database until restore point rp;')).toContain('ORA-00277: illegal option to the UNTIL recovery flag RESTORE');
  });
});
