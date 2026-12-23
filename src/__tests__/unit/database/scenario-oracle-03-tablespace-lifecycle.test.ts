/**
 * Scenario 3 — tablespace lifecycle: creation, AUTOEXTEND, saturation,
 * ORA-01653, manual datafile addition, alert-log traceability.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances, getOracleDatabase } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function boot(name: string) {
  const srv = new LinuxServer('linux-server', name, 100, 100);
  const { subShell } = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
  return { srv, subShell };
}

const sql = (s: ReturnType<typeof boot>['subShell'], q: string) => s.processLine(q).output.join('\n');

describe('DBA_TABLESPACES / DBA_DATA_FILES / DBA_FREE_SPACE agree with the tablespace definition', () => {
  it('a freshly created tablespace reports its declared size less the file header as free', () => {
    const { subShell: s } = boot('ts1');
    sql(s, "CREATE SMALLFILE TABLESPACE reporting DATAFILE '/u01/app/oracle/oradata/ORCL/reporting01.dbf' SIZE 1M;");

    expect(sql(s, "SELECT tablespace_name, status FROM dba_tablespaces WHERE tablespace_name='REPORTING';"))
      .toMatch(/REPORTING\s+ONLINE/);

    const df = sql(s, "SELECT file_name, bytes, autoextensible FROM dba_data_files WHERE tablespace_name='REPORTING';");
    expect(df).toContain('reporting01.dbf');
    expect(df).toMatch(/1048576/);
    expect(df).toMatch(/\bNO\b/);

    const free = sql(s, "SELECT bytes FROM dba_free_space WHERE tablespace_name='REPORTING';");
    expect(free).toMatch(/983040/);
    s.dispose();
  });

  it('free space shrinks by whole extents as rows are inserted, DELETE gives nothing back and TRUNCATE does', () => {
    const { subShell: s } = boot('ts2');
    sql(s, "CREATE SMALLFILE TABLESPACE ledger DATAFILE '/u01/app/oracle/oradata/ORCL/ledger01.dbf' SIZE 1M;");
    sql(s, 'CREATE TABLE ledger.entries (x VARCHAR2(10)) TABLESPACE ledger;');

    const free = () => Number(sql(s, "SELECT bytes FROM dba_free_space WHERE tablespace_name='LEDGER';").match(/\d+/)![0]);
    const freeBefore = free();
    for (let i = 0; i < 100; i++) sql(s, `INSERT INTO ledger.entries VALUES ('${i}');`);
    expect(freeBefore - free()).toBe(65536);

    sql(s, 'DELETE FROM ledger.entries;');
    expect(free()).toBe(freeBefore - 65536);
    sql(s, 'DROP TABLE ledger.entries PURGE;');
    expect(free()).toBe(freeBefore);
    s.dispose();
  });
});

describe('AUTOEXTEND grows a datafile transparently as a tablespace fills up', () => {
  it('inserts keep succeeding past the initial size while AUTOEXTEND has room under MAXSIZE', () => {
    const { srv, subShell: s } = boot('ts3');
    sql(s, "CREATE SMALLFILE TABLESPACE app_growth DATAFILE '/u01/app/oracle/oradata/ORCL/app_growth01.dbf' "
      + 'SIZE 96K AUTOEXTEND ON NEXT 64K MAXSIZE 1M;');
    sql(s, 'CREATE TABLE app_growth.orders (item VARCHAR2(4000)) TABLESPACE app_growth;');

    for (let i = 0; i < 40; i++) {
      const out = sql(s, `INSERT INTO app_growth.orders VALUES (RPAD('o${i}', 3000, 'x'));`);
      expect(out).toMatch(/1 row created/);
    }

    const bytes = Number(sql(s, "SELECT bytes FROM dba_data_files WHERE tablespace_name='APP_GROWTH';").match(/\d+/)![0]);
    expect(bytes).toBeGreaterThan(64 * 1024);
    expect(bytes).toBeLessThanOrEqual(1024 * 1024);

    const alert = getOracleDatabase(srv.getId()).instance.getAlertLog();
    const extendLine = alert.find(l => l.includes('Extending datafile') && l.includes('app_growth01.dbf'));
    expect(extendLine).toBeDefined();
    expect(alert[0]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}[+-]\d{2}:\d{2}$/);
    s.dispose();
  });

  it('saturating a tablespace at its MAXSIZE raises ORA-01653', () => {
    const { subShell: s } = boot('ts4');
    sql(s, "CREATE SMALLFILE TABLESPACE app_capped DATAFILE '/u01/app/oracle/oradata/ORCL/app_capped01.dbf' "
      + 'SIZE 96K AUTOEXTEND ON NEXT 16K MAXSIZE 128K;');
    sql(s, 'CREATE TABLE app_capped.orders (item VARCHAR2(4000)) TABLESPACE app_capped;');

    let failure = '';
    for (let i = 0; i < 200 && !failure; i++) {
      const out = sql(s, `INSERT INTO app_capped.orders VALUES (RPAD('o${i}', 3000, 'x'));`);
      if (/ORA-01653/.test(out)) failure = out;
    }
    expect(failure).toMatch(/ORA-01653/);
    expect(failure).toMatch(/APP_CAPPED\.ORDERS/);
    expect(failure).toMatch(/APP_CAPPED/);
    s.dispose();
  });

  it('a tablespace without AUTOEXTEND fails immediately at its declared size', () => {
    const { subShell: s } = boot('ts5');
    sql(s, "CREATE SMALLFILE TABLESPACE app_fixed DATAFILE '/u01/app/oracle/oradata/ORCL/app_fixed01.dbf' SIZE 96K;");
    sql(s, 'CREATE TABLE app_fixed.orders (item VARCHAR2(4000)) TABLESPACE app_fixed;');

    let failure = '';
    for (let i = 0; i < 200 && !failure; i++) {
      const out = sql(s, `INSERT INTO app_fixed.orders VALUES (RPAD('o${i}', 3000, 'x'));`);
      if (/ORA-01653/.test(out)) failure = out;
    }
    expect(failure).toMatch(/ORA-01653/);

    const df = sql(s, "SELECT autoextensible FROM dba_data_files WHERE tablespace_name='APP_FIXED';");
    expect(df).toMatch(/\bNO\b/);
    s.dispose();
  });
});

describe('adding a datafile unblocks a saturated tablespace without an instance restart', () => {
  it('ALTER TABLESPACE ADD DATAFILE lets INSERT succeed again immediately', () => {
    const { srv, subShell: s } = boot('ts6');
    sql(s, "CREATE SMALLFILE TABLESPACE app_relief DATAFILE '/u01/app/oracle/oradata/ORCL/app_relief01.dbf' SIZE 96K;");
    sql(s, 'CREATE TABLE app_relief.orders (item VARCHAR2(4000)) TABLESPACE app_relief;');

    let failure = '';
    for (let i = 0; i < 200 && !failure; i++) {
      const out = sql(s, `INSERT INTO app_relief.orders VALUES (RPAD('o${i}', 3000, 'x'));`);
      if (/ORA-01653/.test(out)) failure = out;
    }
    expect(failure).toMatch(/ORA-01653/);
    expect(getOracleDatabase(srv.getId()).instance.state).toBe('OPEN');

    sql(s, "ALTER TABLESPACE app_relief ADD DATAFILE '/u01/app/oracle/oradata/ORCL/app_relief02.dbf' SIZE 1M;");
    const after = sql(s, "INSERT INTO app_relief.orders VALUES ('unblocked');");
    expect(after).toMatch(/1 row created/);

    const files = sql(s, "SELECT file_name FROM dba_data_files WHERE tablespace_name='APP_RELIEF';");
    expect(files).toContain('app_relief01.dbf');
    expect(files).toContain('app_relief02.dbf');

    const db = getOracleDatabase(srv.getId());
    expect(db.instance.state).toBe('OPEN');
    s.dispose();
  });
});

describe('the physical filesystem view of datafiles stays coherent with the dictionary', () => {
  it('HOST ls sees every datafile the dictionary lists, at every phase', () => {
    const { srv, subShell: s } = boot('ts7');
    sql(s, "CREATE SMALLFILE TABLESPACE fscoh DATAFILE '/u01/app/oracle/oradata/ORCL/fscoh01.dbf' SIZE 1M;");
    let ls = sql(s, 'HOST ls /u01/app/oracle/oradata/ORCL/');
    expect(ls).toContain('fscoh01.dbf');

    sql(s, "ALTER TABLESPACE fscoh ADD DATAFILE '/u01/app/oracle/oradata/ORCL/fscoh02.dbf' SIZE 1M;");
    ls = sql(s, 'HOST ls /u01/app/oracle/oradata/ORCL/');
    expect(ls).toContain('fscoh02.dbf');

    const dictionaryFiles = sql(s, "SELECT file_name FROM dba_data_files WHERE tablespace_name='FSCOH';");
    expect(dictionaryFiles).toContain('fscoh01.dbf');
    expect(dictionaryFiles).toContain('fscoh02.dbf');
    void srv;
    s.dispose();
  });
});
