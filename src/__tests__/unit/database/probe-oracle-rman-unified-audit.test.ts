/**
 * RMAN operations in the unified audit trail, measured on RMAN 23.26.4 / Oracle Free 23ai (container ora, 140 real rows plus one row per command of a 90-command batch run through `rman target /`).
 * Every RMAN_AUDIT row carries ACTION_NAME `RMAN ACTION`, UNIFIED_AUDIT_POLICIES `ORA$MANDATORY`, RETURN_CODE 0 even when the command later fails, and the SQL_TEXT of the status-row call
 * `begin sys.dbms_backup_restore.createRmanStatusRow( level => :level, ... flags => :flags); end;`. RMAN_OPERATION is `Backup`, `Backup Validate`, `Restore`, `Restore Validate`, `Restore Preview`, `Recover`,
 * `Change Available`, `Change Unavailable`, `Crosscheck`, `Delete`, `Delete Obsolete`, `List`, `Report`, `Report Obsolete`, `Report Schema`, lowercase `validate`, `BACKUP COPYROLLFORW` for RECOVER COPY, `Duplicate Db`, `resync`;
 * RMAN_OBJECT_TYPE is `DB Full`, `DB Incr`, `DF Full`, `DF Incr`, `Archivelog`, `Controlfile`, `SP File`, `Rcv Area`, `Backupset` or `None` (LIST BACKUP and REPORT NEED BACKUP without an object read `DB Full`; LIST INCARNATION,
 * REPORT SCHEMA|OBSOLETE, DELETE OBSOLETE, VALIDATE BACKUPSET and CHANGE BACKUPSET read `None`); RMAN_DEVICE_TYPE is `None` for LIST and REPORT and `Disk` otherwise. LIST, REPORT and VALIDATE ARE audited; SHOW, CONFIGURE, CATALOG and SQL are not;
 * a syntax error and a CHANGE that matches nothing leave no row; BACKUP DATABASE PLUS ARCHIVELOG leaves two (DB Full, Archivelog); several commands of one session with the same operation and object leave one.
 * This replaces the documentation-derived values of the first version of this probe (upper-case object types, the operation word as ACTION_NAME, the RMAN error number as RETURN_CODE, LIST not audited), which the real server contradicts.
 * Discriminated with git stash on src/database and src/terminal: 6 of the 8 cases fall; the two that pass either way are the witnesses (the lab itself runs, the non-RMAN rows carry no RMAN_* value).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

let counter = 0;

function lab() {
  const srv = new LinuxServer('linux-server', `rm${++counter}`);
  const sh = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
  const sql = (text: string): string => sh.processLine(text).output.join('\n');
  const rman = (script: string) => srv.executeCommand(`printf '%s\\n' ${script.split('\n').map(l => `"${l}"`).join(' ')} | rman target /`);
  const rows = () => sql("SELECT dbusername, action_name, rman_operation, rman_object_type, rman_device_type, return_code FROM unified_audit_trail WHERE audit_type = 'RMAN_AUDIT' ORDER BY entry_id;");
  return { srv, sql, rman, rows };
}

describe('RMAN in UNIFIED_AUDIT_TRAIL', () => {
  it('WITNESS: the lab runs RMAN and logs on', async () => {
    const l = lab();
    const out = await l.rman('LIST BACKUP;');
    expect(out).toContain('connected to target database');
  });

  it('LIST is audited with the measured operation, object type and device type', async () => {
    const l = lab();
    await l.rman('LIST BACKUP;');
    expect(l.rows()).toMatch(/SYS\s+RMAN ACTION\s+List\s+DB Full\s+None\s+0/);
  });

  it('a database backup reads Backup, DB Full, Disk with return code 0', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;');
    expect(l.rows()).toMatch(/SYS\s+RMAN ACTION\s+Backup\s+DB Full\s+Disk\s+0/);
  });

  it('the row carries the mandatory policy and the status-row call as SQL text', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;');
    const policies = l.sql("SELECT COUNT(*) FROM unified_audit_trail WHERE audit_type = 'RMAN_AUDIT' AND unified_audit_policies = 'ORA$MANDATORY';");
    const sqlText = l.sql("SELECT COUNT(*) FROM unified_audit_trail WHERE audit_type = 'RMAN_AUDIT' AND sql_text LIKE 'begin sys.dbms_backup_restore.createRmanStatusRow( level        => :level, parent_id    => :pid%';");
    expect(policies).toMatch(/\n\s+1\s*$/);
    expect(sqlText).toMatch(/\n\s+1\s*$/);
  });

  it('records one row per distinct operation and object of a session, and PLUS ARCHIVELOG adds the archived-log row', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;\nBACKUP DATABASE;\nBACKUP DATABASE PLUS ARCHIVELOG;');
    const rows = l.rows();
    expect(rows.match(/DB Full/g)?.length).toBe(1);
    expect(rows).toMatch(/Backup\s+Archivelog\s+Disk/);
  });

  it('picks the object type of each form', async () => {
    const l = lab();
    await l.rman('BACKUP INCREMENTAL LEVEL 1 DATABASE;\nBACKUP CURRENT CONTROLFILE;\nBACKUP SPFILE;\nBACKUP DATAFILE 4;\nREPORT SCHEMA;\nLIST INCARNATION OF DATABASE;');
    const rows = l.rows();
    expect(rows).toMatch(/Backup\s+DB Incr\s+Disk/);
    expect(rows).toMatch(/Backup\s+Controlfile\s+Disk/);
    expect(rows).toMatch(/Backup\s+SP File\s+Disk/);
    expect(rows).toMatch(/Backup\s+DF Full\s+Disk/);
    expect(rows).toMatch(/Report Schema\s+None\s+None/);
    expect(rows).toMatch(/List\s+None\s+None/);
  });

  it('a failed command keeps return code 0 and a refused syntax leaves no row', async () => {
    const l = lab();
    await l.rman('RESTORE DATAFILE 99;\nBACKUP DATABASE TAG;');
    const rows = l.rows();
    expect(rows).toMatch(/Restore\s+DF Full\s+Disk\s+0/);
    expect(rows).not.toMatch(/Backup/);
  });

  it('WITNESS: no RMAN_* value on a row that is not an RMAN row', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;');
    const out = l.sql("SELECT COUNT(*) FROM unified_audit_trail WHERE audit_type <> 'RMAN_AUDIT' AND rman_operation IS NOT NULL;");
    expect(out).toMatch(/\n\s+0\s*$/);
  });
});
