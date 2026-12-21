/**
 * Convert several remaining "metadata-only no-op" stubs to real
 * behaviour:
 *
 *  - ANALYZE TABLE … COMPUTE STATISTICS also sets LAST_ANALYZED to
 *    a real timestamp, populates DBA_TAB_STATISTICS, and refreshes
 *    DBA_TAB_HISTOGRAMS / DBA_TAB_STATS_HISTORY where applicable.
 *  - ALTER TABLE … MOVE COMPRESS … records the compression mode on
 *    the table so DBA_TABLES.COMPRESSION / COMPRESS_FOR reflect it.
 *  - ALTER TABLE … SHRINK SPACE drops EMPTY_BLOCKS to 0 (the
 *    after-shrink reality on an empty table).
 *  - CREATE PFILE FROM SPFILE writes the parameters the spfile holds.
 *  - CREATE SPFILE FROM PFILE='path' writes the spfile the next
 *    STARTUP reads (ORA-32002 while the instance uses it).
 *  - V\$DATAFILE.STATUS reflects the tablespace status (ONLINE /
 *    OFFLINE / READ ONLY → SYSOFF when underlying TS is offline).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function s(name: string) {
  const srv = new LinuxServer('linux-server', name, 100, 100);
  return SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
}
const run = (sh: ReturnType<typeof s>, q: string) => sh.processLine(q).output.join('\n');

describe('ANALYZE updates LAST_ANALYZED', () => {
  it('LAST_ANALYZED is null before, set after COMPUTE STATISTICS', () => {
    const sh = s('an1');
    run(sh, 'CREATE TABLE hr.t (id NUMBER);');
    const before = run(sh, "SELECT last_analyzed FROM dba_tables WHERE owner='HR' AND table_name='T';");
    // 19c-style: NULL before ANALYZE/GATHER
    expect(before).not.toMatch(/2026/);
    run(sh, 'ANALYZE TABLE hr.t COMPUTE STATISTICS;');
    const after = run(sh, "SELECT last_analyzed FROM dba_tables WHERE owner='HR' AND table_name='T';");
    // Oracle's default NLS_DATE_FORMAT is DD-MON-RR (e.g. 19-MAY-26).
    expect(after).toMatch(/\d{2}-[A-Z]{3}-\d{2}/);
    sh.dispose();
  });
});

describe('MOVE COMPRESS records the compression mode on the table', () => {
  it('DBA_TABLES.COMPRESSION reflects ENABLED after ALTER TABLE … MOVE COMPRESS', () => {
    const sh = s('cmp');
    run(sh, 'CREATE TABLE hr.t (id NUMBER);');
    expect(run(sh, "SELECT compression FROM dba_tables WHERE owner='HR' AND table_name='T';"))
      .toContain('DISABLED');
    run(sh, 'ALTER TABLE hr.t MOVE COMPRESS FOR QUERY HIGH;');
    const out = run(sh, "SELECT compression, compress_for FROM dba_tables WHERE owner='HR' AND table_name='T';");
    expect(out).toContain('ENABLED');
    expect(out).toMatch(/QUERY HIGH/i);
    sh.dispose();
  });
});

describe('CREATE PFILE FROM SPFILE writes a real pfile to the VFS', () => {
  it('the pfile lists the parameters the database was created with, and only those', () => {
    const sh = s('pfile');
    run(sh, "CREATE PFILE='/tmp/pf.ora' FROM SPFILE;");
    const cat = run(sh, 'HOST cat /tmp/pf.ora');
    expect(cat).toMatch(/^\*\.db_name='ORCL'$/m);
    expect(cat).toMatch(/^\*\.compatible='19\.0\.0'$/m);
    expect(cat).toMatch(/^\*\.control_files='[^']+','[^']+'$/m);
    expect(cat).not.toMatch(/instance_name=/i);
    sh.dispose();
  });

  it('raises ORA-01565 when the source spfile is gone (no silent fallback)', () => {
    const sh = s('pfile-missing');
    // Remove the spfile the instance would read from.
    run(sh, 'HOST rm /u01/app/oracle/product/19c/dbhome_1/dbs/spfileORCL.ora');
    const out = run(sh, "CREATE PFILE='/tmp/pf2.ora' FROM SPFILE;");
    expect(out).toMatch(/ORA-01565/);
    expect(out).not.toMatch(/File created/);
    // …and an explicitly bogus source path errors the same way.
    const bogus = run(sh, "CREATE PFILE='/tmp/pf3.ora' FROM PFILE='/tmp/nope.ora';");
    expect(bogus).toMatch(/ORA-01565/);
    sh.dispose();
  });
});

describe('CREATE SPFILE FROM PFILE imports parameters', () => {
  it('the spfile in use cannot be replaced while the instance runs (ORA-32002)', () => {
    const sh = s('sp0');
    run(sh, "CREATE PFILE='/tmp/imp.ora' FROM SPFILE;");
    expect(run(sh, "CREATE SPFILE FROM PFILE='/tmp/imp.ora';")).toMatch(/^ORA-32002: cannot create SPFILE already being used by the instance$/m);
    sh.dispose();
  });

  it('parameters defined in the source pfile become visible in v$parameter after a restart', () => {
    const sh = s('sp1');
    const pfile = '/u01/app/oracle/product/19c/dbhome_1/dbs/initORCL.ora';
    run(sh, 'CREATE PFILE FROM SPFILE;');
    run(sh, `HOST echo "*.cursor_sharing='FORCE'" >> ${pfile}`);
    const cat = run(sh, `HOST cat ${pfile}`);
    expect(cat, `pfile not written: ${cat}`).toContain("cursor_sharing='FORCE'");
    run(sh, 'SHUTDOWN IMMEDIATE');
    expect(run(sh, 'CREATE SPFILE FROM PFILE;')).toContain('File created.');
    run(sh, 'STARTUP');
    const out = run(sh, "SELECT value FROM v$parameter WHERE name='cursor_sharing';");
    expect(out).toContain('FORCE');
    sh.dispose();
  });
});

describe('V$DATAFILE.STATUS tracks tablespace state', () => {
  it('OFFLINE tablespace → datafile STATUS is OFFLINE', () => {
    const sh = s('dfst');
    run(sh, "CREATE TABLESPACE x DATAFILE '/u01/oradata/ORCL/x.dbf' SIZE 100M;");
    expect(run(sh, "SELECT name, status FROM v$datafile WHERE name LIKE '%x.dbf';")).toMatch(/ONLINE/);
    run(sh, 'ALTER TABLESPACE x OFFLINE;');
    expect(run(sh, "SELECT name, status FROM v$datafile WHERE name LIKE '%x.dbf';")).toMatch(/OFFLINE/);
    sh.dispose();
  });
});
