/**
 * RMAN operations in the unified audit trail, measured against the Oracle 19c Database Reference page UNIFIED_AUDIT_TRAIL
 * (AUDIT_TYPE value RMAN_AUDIT; RMAN_SESSION_RECID and RMAN_SESSION_STAMP identify an RMAN job; "one row will be added for
 * each distinct operation within an RMAN session"; RMAN_OBJECT_TYPE one of DB FULL, RECVR AREA, DB INCR, DATAFILE FULL,
 * DATAFILE INCR, ARCHIVELOG, CONTROLFILE, SPFILE, first match in that order; RMAN_DEVICE_TYPE DISK, SBT_TAPE or *;
 * every RMAN_* column is populated only when AUDIT_TYPE = RMAN_AUDIT).
 * Unsourced and chosen here: ACTION_NAME carries the operation word, RETURN_CODE is the RMAN-nnnnn number of the failure
 * (0 on success), the record is written without any policy (the page does not say whether it is mandatory; auditing is
 * "enabled by default" and RMAN is listed as a source of the trail), and only BACKUP, RESTORE, RECOVER, CHANGE, DELETE
 * and CROSSCHECK are audited (the object type page names exactly these commands); CATALOG, DUPLICATE, VALIDATE, REPORT,
 * LIST and CONFIGURE are not.
 * Measured before the change: a BACKUP DATABASE ran and left only the two logon rows in UNIFIED_AUDIT_TRAIL.
 * Discriminated with git stash on src/database and src/terminal: 5 of the 7 cases fall. The two that pass either way are the
 * witness that a read-only RMAN command (LIST) leaves no RMAN_AUDIT row while the lab itself runs, and the zero count of
 * RMAN_* values on non-RMAN rows (vacuous without the change, guarded by the case that records a backup).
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
  it('witness: a read only command leaves no RMAN_AUDIT row', async () => {
    const l = lab();
    const out = await l.rman('LIST BACKUP;');
    expect(out).toContain('connected to target database');
    expect(l.rows()).toContain('no rows selected');
  });

  it('records a database backup with its object and device type', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;');
    expect(l.rows()).toMatch(/SYS\s+BACKUP\s+BACKUP\s+DB FULL\s+DISK\s+0/);
  });

  it('records one row per distinct operation of a session, not one per command', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;\nBACKUP DATABASE;\nBACKUP ARCHIVELOG ALL;');
    const rows = l.rows();
    expect(rows.match(/DB FULL/g)?.length).toBe(1);
    expect(rows).toMatch(/ARCHIVELOG/);
  });

  it('picks the object type in the documented priority order', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE PLUS ARCHIVELOG;\nBACKUP INCREMENTAL LEVEL 1 DATABASE;\nBACKUP CURRENT CONTROLFILE;\nBACKUP SPFILE;');
    const rows = l.rows();
    expect(rows).toMatch(/DB FULL/);
    expect(rows).toMatch(/DB INCR/);
    expect(rows).toMatch(/CONTROLFILE/);
    expect(rows).toMatch(/SPFILE/);
  });

  it('groups the rows of one session under the same RMAN_SESSION_RECID and stamps another session apart', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;\nBACKUP SPFILE;');
    await l.rman('BACKUP CURRENT CONTROLFILE;');
    const out = l.sql("SELECT COUNT(DISTINCT rman_session_recid) FROM unified_audit_trail WHERE audit_type = 'RMAN_AUDIT';");
    expect(out).toMatch(/\n\s+2\s*$/);
  });

  it('records a failed operation with the RMAN error number as return code', async () => {
    const l = lab();
    await l.rman('RESTORE DATAFILE 99;\nCHANGE BACKUPSET 9999 UNAVAILABLE;');
    expect(l.rows()).toMatch(/RESTORE\s+RESTORE\s+DATAFILE FULL\s+DISK\s+20201/);
    expect(l.rows()).toMatch(/CHANGE\s+CHANGE\s+\S*\s*DISK\s+20215/);
  });

  it('keeps the other columns of the trail empty for an RMAN row and fills RMAN_* only for it', async () => {
    const l = lab();
    await l.rman('BACKUP DATABASE;');
    const out = l.sql("SELECT COUNT(*) FROM unified_audit_trail WHERE audit_type <> 'RMAN_AUDIT' AND rman_operation IS NOT NULL;");
    expect(out).toMatch(/\n\s+0\s*$/);
  });
});
