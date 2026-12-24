/*
 * Probe: the life of a primary and its physical standby, measured on Oracle 19.3 (two databases on one host, Oracle Net between them) and compared with the simulator.
 *
 * What the simulator did before: a log shipped while the standby was down was never sent again; SWITCHOVER moved two role labels, left both instances open and did not ship the last
 * redo; RECOVER MANAGED STANDBY typed on a primary silently made it a standby; a failover opened no new incarnation; V$ARCHIVED_LOG had no row for the remote destination, no CREATOR and
 * no REGISTRAR; the primary never knew what the standby had applied; CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY was stored and never evaluated.
 *
 * FAILOVER with the apply stopped lost the redo the standby had already received (Data Guard guide 19c, "Performing a Failover": only ACTIVATE is the data loss failover), and a failed
 * destination was dialled at every log switch, without waiting for REOPEN (300 s by default, same guide, LOG_ARCHIVE_DEST_n attributes).
 *
 * Discriminated on the previous commit: 18 of 20 fall. Pass either way: the witness (a switched log reaches the standby), which proves the lab and the wire are sound, and the ACTIVATE case
 * (non-regression: it already left the received redo out).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;

const PRIMARY_ONLY = (): string => `ALTER SYSTEM SET log_archive_dest_2='SERVICE=${lab.drIp}:1521/ORCL ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=DR';`;
const APPLY = 'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE DISCONNECT FROM SESSION;';
const CANCEL = 'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;';
const SWITCH = 'ALTER SYSTEM SWITCH LOGFILE;';

const on = (device: LinuxServer, ...statements: string[]): string => statements.map(statement => lab.sql(device, statement)).join('\n');
const role = (device: LinuxServer): string => lab.sql(device, "SELECT database_role || '/' || open_mode || '/' || switchover_status AS state FROM v$database;");
const count = (device: LinuxServer): string => lab.sql(device, "SELECT 'rows=' || COUNT(*) AS n FROM t;");

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
  on(lab.prod, 'SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE FLASHBACK ON;', 'ALTER DATABASE OPEN;', "ALTER SYSTEM SET log_archive_config='DG_CONFIG=(ORCL,DR)';");
  on(lab.dr, "ALTER SYSTEM SET db_unique_name='DR' SCOPE=SPFILE;", "ALTER SYSTEM SET log_archive_config='DG_CONFIG=(ORCL,DR)' SCOPE=SPFILE;", 'SHUTDOWN IMMEDIATE;', 'STARTUP NOMOUNT;');
  lab.sh(lab.prod, `rman target / <<'EOF'\nCONNECT AUXILIARY sys/oracle@${lab.drIp}:1521/ORCL;\nDUPLICATE TARGET DATABASE FOR STANDBY FROM ACTIVE DATABASE DORECOVER NOFILENAMECHECK;\nEOF`);
  on(lab.prod, PRIMARY_ONLY(), 'CREATE TABLE t (id NUMBER);', 'INSERT INTO t VALUES (1);');
});

const flat = (text: string): string => text.replace(/\n/g, '').replace(/ +/g, ' ');
const destination = (device: LinuxServer): string => flat(lab.sql(device, "SELECT status || '|' || type || '|' || database_mode || '|' || recovery_mode || '|' || applied_seq# || '|' || gap_status || '|' || error AS d FROM v$archive_dest_status WHERE dest_id = 2;"));
const rman = (device: LinuxServer, ...lines: string[]): string => lab.sh(device, `rman target / <<'EOF'\n${lines.join('\n')}\nEOF`);

function failOver(): void {
  on(lab.dr, APPLY);
  on(lab.prod, SWITCH, 'SHUTDOWN ABORT;');
  on(lab.dr, 'ALTER DATABASE FAILOVER TO DR;', 'ALTER DATABASE OPEN;');
}

describe('transport and apply', () => {
  it('witness: a log switched on the primary reaches the standby', () => {
    on(lab.prod, SWITCH);
    expect(lab.sh(lab.dr, 'ls /u01/app/oracle/archivelog')).toContain('1_3_');
  });

  it.each([['ALTER DATABASE FAILOVER TO DR;', 'rows=2'], ['ALTER DATABASE ACTIVATE PHYSICAL STANDBY DATABASE;', 'rows=1']])('with the apply stopped, %s keeps %s: FAILOVER applies the received redo, ACTIVATE is the data loss failover', (command, rows) => {
    on(lab.dr, APPLY);
    on(lab.prod, SWITCH);
    on(lab.dr, CANCEL);
    on(lab.prod, 'INSERT INTO t VALUES (2);', SWITCH, 'SHUTDOWN ABORT;');
    on(lab.dr, command, 'ALTER DATABASE OPEN;');
    expect(count(lab.dr)).toContain(rows);
  });

  it('REOPEN: a failed destination is tried again at the first log switch after its delay', () => {
    on(lab.dr, 'SHUTDOWN IMMEDIATE;');
    on(lab.prod, SWITCH);
    on(lab.dr, 'STARTUP MOUNT;');
    on(lab.prod, SWITCH);
    expect(destination(lab.prod)).toContain('ERROR');
    on(lab.prod, PRIMARY_ONLY().replace('ASYNC', 'ASYNC REOPEN=0'), SWITCH);
    expect(destination(lab.prod)).toContain('VALID');
  });

  it('the primary describes its standby: mode, recovery, last applied sequence', () => {
    on(lab.dr, APPLY);
    on(lab.prod, SWITCH);
    expect(destination(lab.prod)).toContain('VALID|PHYSICAL|MOUNTED-STANDBY|MANAGED REAL TIME APPLY|3|NO GAP|');
  });

  it('V$ARCHIVED_LOG of the primary has one row per destination, APPLIED by the standby', () => {
    on(lab.dr, APPLY);
    on(lab.prod, SWITCH);
    const rows = lab.sql(lab.prod, "SELECT dest_id || '|' || creator || '|' || registrar || '|' || applied || '|' || standby_dest AS r FROM v$archived_log WHERE sequence# = 3;");
    expect(rows).toContain('1|ARCH|ARCH|NO|NO');
    expect(rows).toContain('2|LGWR|LGWR|YES|YES');
    expect(lab.sql(lab.dr, "SELECT creator || '|' || registrar || '|' || applied AS r FROM v$archived_log WHERE sequence# = 3;")).toContain('LGWR|RFS|YES');
  });

  it('logs archived while the standby was down are sent again, by the archiver, and applied', () => {
    on(lab.dr, APPLY);
    on(lab.prod, SWITCH);
    on(lab.dr, 'SHUTDOWN IMMEDIATE;');
    on(lab.prod, 'INSERT INTO t VALUES (2);', SWITCH, 'INSERT INTO t VALUES (3);', SWITCH);
    expect(destination(lab.prod)).toContain('RESOLVABLE GAP|ORA-01034: ORACLE not available');
    expect(role(lab.prod)).toContain('FAILED DESTINATION');
    on(lab.dr, 'STARTUP MOUNT;', APPLY);
    on(lab.prod, "ALTER SYSTEM SET log_archive_dest_state_2='ENABLE';");
    expect(destination(lab.prod)).toContain('|5|NO GAP|');
    expect(lab.sql(lab.prod, "SELECT creator || '|' || applied AS r FROM v$archived_log WHERE sequence# = 4 AND dest_id = 2;")).toContain('ARCH|YES');
    on(lab.dr, CANCEL, 'ALTER DATABASE OPEN;');
    expect(count(lab.dr)).toContain('rows=3');
  });

  it('a standby missing from log_archive_config is refused with ORA-16047', () => {
    on(lab.dr, "ALTER SYSTEM SET log_archive_config='';");
    on(lab.prod, SWITCH);
    expect(destination(lab.prod)).toContain('ORA-16047: DGID mismatch between destination setting and target database');
  });

  it('managed recovery belongs to a standby, and holds the database mounted', () => {
    expect(on(lab.prod, APPLY)).toContain('ORA-01665: control file is not a standby control file');
    on(lab.dr, APPLY);
    expect(on(lab.dr, 'ALTER DATABASE OPEN;')).toContain('ORA-10456: cannot open standby database; media recovery session may be in');
    on(lab.dr, CANCEL);
    expect(on(lab.dr, CANCEL)).toContain('ORA-16136: Managed Standby Recovery not active');
  });

  it('an open standby refuses changes where Oracle puts the asterisk, and accepts COMMIT', () => {
    on(lab.prod, SWITCH);
    on(lab.dr, APPLY, CANCEL, 'ALTER DATABASE OPEN;');
    expect(on(lab.dr, 'INSERT INTO t VALUES (3);')).toContain('INSERT INTO t VALUES (3)\n            *\nERROR at line 1:\nORA-16000: database or pluggable database open for read-only access');
    expect(on(lab.dr, 'DROP TABLE t;')).toContain('ORA-00604: error occurred at recursive SQL level 1\nORA-16000');
    expect(on(lab.dr, 'COMMIT;')).toContain('Commit complete.');
  });

  it('V$DATAGUARD_STATS measures the lag on the standby and is silent on the primary', () => {
    on(lab.prod, SWITCH);
    const lag = "SELECT name || '=' || value AS s FROM v$dataguard_stats;";
    expect(lab.sql(lab.dr, lag)).toContain('apply finish time=');
    on(lab.dr, APPLY);
    expect(lab.sql(lab.dr, lag)).toContain('apply lag=+00 00:00:00');
    expect(lab.sql(lab.dr, 'SELECT process, status FROM v$managed_standby;')).toMatch(/MRP0\s+WAIT_FOR_LOG/);
  });
});

describe('switchover', () => {
  it('names what is wrong with the target', () => {
    on(lab.prod, SWITCH);
    expect(on(lab.prod, 'ALTER DATABASE SWITCHOVER TO NOWHERE;')).toContain('ORA-16466: invalid switchover target');
    expect(on(lab.prod, 'ALTER DATABASE SWITCHOVER TO DR;')).toContain('ORA-16470: Redo Apply is not running on switchover target');
    on(lab.dr, APPLY);
    expect(on(lab.prod, 'ALTER DATABASE SWITCHOVER TO DR VERIFY;')).toContain('ORA-16475: succeeded with warnings, check alert log for more details');
    expect(role(lab.prod)).toContain('PRIMARY/READ WRITE/TO STANDBY');
  });

  it('stops the former primary, leaves the new one mounted and loses no row', () => {
    on(lab.dr, APPLY);
    on(lab.prod, 'INSERT INTO t VALUES (2);', 'ALTER DATABASE SWITCHOVER TO DR;');
    expect(on(lab.prod, 'SELECT 1 FROM dual;')).toContain('ORA-01034');
    expect(role(lab.dr)).toContain('PRIMARY/MOUNTED/NOT ALLOWED');
    on(lab.dr, 'ALTER DATABASE OPEN;');
    expect(count(lab.dr)).toContain('rows=2');
    expect(on(lab.dr, 'ARCHIVE LOG LIST;')).toMatch(/Current log sequence\s+4/);
    on(lab.prod, 'STARTUP MOUNT;');
    expect(role(lab.prod)).toContain('PHYSICAL STANDBY/MOUNTED/RECOVERY NEEDED');
    on(lab.prod, APPLY);
    expect(role(lab.prod)).toContain('TO PRIMARY');
    expect(rman(lab.prod, 'LIST ARCHIVELOG ALL;')).toMatch(/1_3_\d+\.dbf \(TERMINAL\)/);
  });
});

describe('failover', () => {
  it('is initiated on the standby and opens a new incarnation', () => {
    expect(on(lab.prod, 'ALTER DATABASE FAILOVER TO DR;')).toContain('ORA-16464: operation must be initiated on a physical standby database');
    failOver();
    expect(on(lab.dr, 'ARCHIVE LOG LIST;')).toMatch(/Current log sequence\s+1\s*$/m);
    const incarnation = lab.sql(lab.dr, "SELECT 'delta=' || (resetlogs_change# - standby_became_primary_scn) AS d FROM v$database;");
    expect(incarnation).toContain('delta=3');
    expect(count(lab.dr)).toContain('rows=1');
  });

  it('flashback turns the former primary into a standby that follows the new branch', () => {
    failOver();
    const scn = /^\s*(\d+)\s*$/m.exec(lab.sql(lab.dr, 'SELECT standby_became_primary_scn FROM v$database;'))?.[1];
    on(lab.prod, 'STARTUP MOUNT;', `FLASHBACK DATABASE TO SCN ${scn};`, 'ALTER DATABASE CONVERT TO PHYSICAL STANDBY;', 'SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', APPLY);
    on(lab.dr, `ALTER SYSTEM SET log_archive_dest_2='SERVICE=${lab.prodIp}:1521/ORCL ASYNC DB_UNIQUE_NAME=ORCL';`, 'INSERT INTO t VALUES (9);', SWITCH);
    expect(destination(lab.dr)).toContain('VALID|PHYSICAL|MOUNTED-STANDBY|MANAGED REAL TIME APPLY|1|NO GAP|');
    on(lab.prod, CANCEL, 'ALTER DATABASE OPEN;');
    expect(count(lab.prod)).toContain('rows=2');
  });
});

describe('flashback of the standby', () => {
  it('shows the past read only, then the apply replays every log once and the standby can still take over', () => {
    on(lab.dr, APPLY);
    on(lab.prod, SWITCH);
    on(lab.dr, CANCEL, 'ALTER DATABASE FLASHBACK ON;');
    const past = /SCN=(\d+)/.exec(lab.sql(lab.prod, "SELECT 'SCN=' || current_scn AS s FROM v$database;"))![1];
    on(lab.prod, 'INSERT INTO t VALUES (2);', SWITCH, 'INSERT INTO t VALUES (3);', SWITCH);
    on(lab.dr, APPLY, CANCEL, `FLASHBACK DATABASE TO SCN ${past};`, 'ALTER DATABASE OPEN READ ONLY;');
    expect(count(lab.dr)).toContain('rows=1');
    on(lab.dr, 'SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', APPLY, CANCEL, 'ALTER DATABASE OPEN READ ONLY;');
    expect(count(lab.dr)).toContain('rows=3');
    on(lab.prod, 'SHUTDOWN ABORT;');
    on(lab.dr, 'SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE FAILOVER TO DR;');
    expect(on(lab.dr, 'ALTER DATABASE OPEN;')).toContain('Database altered.');
  });
});

describe('RMAN beside a standby', () => {
  it('APPLIED ON ALL STANDBY keeps the logs the standby has not applied', () => {
    on(lab.dr, APPLY);
    on(lab.prod, SWITCH);
    on(lab.dr, CANCEL);
    on(lab.prod, SWITCH);
    const out = rman(lab.prod, 'CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY;', 'DELETE NOPROMPT ARCHIVELOG ALL;');
    expect(out).toContain('RMAN-08120: warning: archived log not deleted, not yet applied by standby');
    expect(lab.sh(lab.prod, 'ls /u01/app/oracle/archivelog')).toContain('1_4_');
    expect(lab.sh(lab.prod, 'ls /u01/app/oracle/archivelog')).not.toContain('1_3_');
  });

  it('a policy joins both conditions, in the order they were typed, and each one keeps its logs', () => {
    on(lab.dr, APPLY);
    on(lab.prod, SWITCH);
    const configured = rman(lab.prod, 'CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY BACKED UP 1 TIMES TO DISK;', 'SHOW ARCHIVELOG DELETION POLICY;', 'DELETE NOPROMPT ARCHIVELOG ALL;');
    expect(configured).toContain('CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY BACKED UP 1 TIMES TO DISK;');
    expect(configured).toContain('RMAN-08138: warning: archived log not deleted - must create more backups');
    expect(configured).not.toContain('RMAN-08591');
    expect(rman(lab.prod, 'BACKUP ARCHIVELOG ALL;', 'DELETE NOPROMPT ARCHIVELOG ALL;')).toMatch(/Deleted [1-9]\d* objects/);
  });

  it('APPLIED ON STANDBY counts the mandatory destinations, and an optional standby is none', () => {
    const configured = rman(lab.prod, 'CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 2 TIMES TO DISK APPLIED ON STANDBY;');
    expect(configured).toContain('CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 2 TIMES TO DISK APPLIED ON STANDBY;');
    expect(configured).toContain('RMAN-08591: warning: invalid archived log deletion policy');
  });

  it('the standby introduces itself by its role and its unique name', () => {
    expect(rman(lab.dr, 'LIST DB_UNIQUE_NAME ALL;')).toMatch(/PHYSICAL STANDBY DR\b/);
    const schema = rman(lab.dr, 'REPORT SCHEMA;');
    expect(schema).toContain('RMAN-06139: warning: control file is not current for REPORT SCHEMA');
    expect(schema).toContain('db_unique_name DR');
    expect(schema).toMatch(/SYSTEM\s+\*\*\*/);
  });
});
