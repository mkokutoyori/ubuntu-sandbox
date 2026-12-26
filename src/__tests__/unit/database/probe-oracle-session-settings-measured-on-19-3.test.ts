/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-session-settings holds two scripts typed at SQL*Plus and what the real
 * server answered: session.sql (97 ALTER SESSION forms: several settings in one statement, bounds ORA-00068, ORA-02017, ORA-00096, ORA-02248...)
 * and system.sql (zero-length columns of a CTAS, tablespaces that cannot be dropped, ALTER SYSTEM ... SID=).
 *
 * Discriminated with git stash: 21 of 26 cases fall before the change. Pass either way: the region 'zorg' and the
 * literal -15:30 (non-regression), and the three WITNESS tables.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-session-settings');
const FORMATS = 'set pages 100 lines 250\ncol value format a20\ncol name format a40\ncol sessiontimezone format a20\n';

let server: LinuxServer;

async function sqlplus(script: string): Promise<string[]> {
  const output = String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`));
  return output.split('\n').filter(line => line.trim() !== '');
}

const DAY_OF_THE_RUN = /^(?:\d\d-[A-Z]{3}-\d\d|20\d\d [A-Z]\S+)$/;
const layout = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\t/g, ' ').replace(DAY_OF_THE_RUN, 'DD-MON-YY').replace(/ +/g, match => (line.trim() === '*' ? match : ' ')).trimEnd());
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the two scripts answered by the real 19.3', () => {
  it.each(['session', 'system'])('%s.sql gets the same lines', async name => {
    const expected = layout(captured(`${name}.txt`).split('\n').filter(line => line.trim() !== ''));
    expect(layout(await sqlplus(FORMATS + captured(`${name}.sql`)))).toEqual(expected);
  });
});

describe('what the settings change', () => {
  it('names the trace file after TRACEFILE_IDENTIFIER, for V$DIAG_INFO, ORADEBUG and the control file trace alike', async () => {
    const out = await sqlplus("alter session set tracefile_identifier='monessai';\nset lines 200\ncol value format a120\nselect value from v$diag_info where name='Default Trace File';\noradebug setmypid\noradebug tracefile_name\nalter database backup controlfile to trace;\nhost ls /u01/app/oracle/diag/rdbms/orcl/ORCL/trace | grep monessai");
    expect(out.filter(line => /ORCL_ora_\d+_monessai\.trc$/.test(line.trim()))).toHaveLength(3);
  });

  it('follows RECYCLEBIN in the session that sets it', async () => {
    const out = await sqlplus('create user zoe identified by "Zoe#2026x" quota 10m on users;\ncreate table zoe.kept(x number) tablespace users;\ndrop table zoe.kept;\nalter session set recyclebin=off;\ncreate table zoe.gone(x number) tablespace users;\ndrop table zoe.gone;\nselect original_name from dba_recyclebin where owner=\'ZOE\';');
    expect(out.join('\n')).toContain('KEPT');
    expect(out.join('\n')).not.toContain('GONE');
  });

  it('writes a SID clause in the SPFILE and only applies it to the instance it names', async () => {
    const out = await sqlplus("set pages 0 lines 200\ncol sid format a10\ncol name format a20\ncol value format a10\nalter system set open_cursors=411 sid='OTHER';\nalter system set open_cursors=412 sid='ORCL';\nselect 'live '||value from v$parameter where name='open_cursors';\nselect sid,value from v$spparameter where name='open_cursors' order by sid;\nhost grep SID= /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log");
    expect(out).toContain('live 412');
    expect(out.map(line => line.trim().split(/\s+/).join(' '))).toEqual(expect.arrayContaining(['ORCL 412', 'OTHER 411']));
    expect(out).toContain("ALTER SYSTEM SET open_cursors=411 SCOPE=BOTH SID='OTHER';");
  });
});

describe('time zone offsets', () => {
  it.each([
    ["to_timestamp_tz('2024-01-01 +15:59','YYYY-MM-DD TZH:TZM')", '+15:59'],
    ["to_timestamp_tz('2024-01-01 -15:59','YYYY-MM-DD TZH:TZM')", '-15:59'],
    ["to_timestamp_tz('2024-01-01 +16:00','YYYY-MM-DD TZH:TZM')", 'ORA-01874: time zone hour must be between -15 and 15'],
    ["to_timestamp_tz('2024-01-01 +05:60','YYYY-MM-DD TZH:TZM')", 'ORA-01875: time zone minute must be between -59 and 59'],
    ["from_tz(timestamp '2024-01-01 00:00:00','+15:59')", 'ORA-01875: time zone minute must be between -59 and 59'],
    ["from_tz(timestamp '2024-01-01 00:00:00','+16:00')", 'ORA-01874: time zone hour must be between -15 and 15'],
    ["from_tz(timestamp '2024-01-01 00:00:00','zorg')", 'ORA-01882: timezone region not found'],
    ["timestamp '2024-01-01 00:00:00 +15:30'", 'ORA-01875: time zone minute must be between -59 and 59'],
    ["timestamp '2024-01-01 00:00:00 -15:30'", '-15:30'],
  ])('%s gives %s', async (expression, answer) => {
    expect((await sqlplus(`select ${expression} r from dual;`)).join('\n')).toContain(answer);
    if (!answer.startsWith('ORA-')) expect((await sqlplus(`select ${expression} r from dual;`)).join('\n')).not.toContain('ORA-');
  });
});

describe('locks, transactions and undo', () => {
  it('describes the locks of a transaction in DBA_LOCKS and dates it like V$TRANSACTION of 19.3', async () => {
    const out = await sqlplus("set pages 0 lines 200\ncreate table lk(x number);\ninsert into lk values(1);\nselect lock_type||'|'||mode_held||'|'||mode_requested||'|'||blocking_others from dba_locks where session_id=sys_context('userenv','sid');\nselect start_time from v$transaction;\nselect count(*)||' active' from dba_undo_extents where status='ACTIVE';\nselect 'same segment' from v$transaction t, v$rollname r, dba_undo_extents e where t.xidusn=r.usn and e.segment_name=r.name and e.status='ACTIVE';\ncommit;\nselect distinct 'kept' from dba_undo_extents where status='UNEXPIRED';");
    expect(out).toEqual(expect.arrayContaining(['Transaction|Exclusive|None|Not Blocking', 'DML|Row-X (SX)|None|Not Blocking', '1 active', 'same segment', 'kept']));
    expect(out.some(line => /^\d\d\/\d\d\/\d\d \d\d:\d\d:\d\d$/.test(line.trim()))).toBe(true);
  });

  it('lists the ten undo segments and the autotask clients in the order of 19.3', async () => {
    const out = await sqlplus('set pages 0\nselect name from v$rollname;\nselect client_name from dba_autotask_client;');
    expect(out.slice(0, 3)).toEqual(['SYSTEM', '_SYSSMU1_1261223759$', '_SYSSMU2_27624015$']);
    expect(out.slice(-3)).toEqual(['sql tuning advisor', 'auto optimizer stats collection', 'auto space advisor']);
  });

  it.each(['1*null', '-(null)', 'null+null', 'to_number(null)', '(null+1)*2', '1+to_number(null)', 'max(null)'])('refuses the zero-length column %s', async expression => {
    expect((await sqlplus(`create table ct as select ${expression} a from dual;`)).join('\n')).toContain('ORA-01723: zero-length columns are not allowed');
  });

  it.each(['to_date(null)', "null||'x'", 'cast(null as number)'])('WITNESS creates the table of %s', async expression => {
    expect((await sqlplus(`create table ct as select ${expression} a from dual;`)).join('\n')).toContain('Table created.');
  });
});
