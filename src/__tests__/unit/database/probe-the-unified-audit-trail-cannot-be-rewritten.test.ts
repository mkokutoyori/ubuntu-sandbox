/**
 * The unified audit trail as measured on the 19.3 image: SYS itself is refused any DML on the view (ORA-01732) and any DML or DDL on
 * AUDSYS.AUD$UNIFIED (ORA-46385), a holder of AUDIT_VIEWER reads it and gets ORA-01031 on a DELETE, anybody else does not see it;
 * V$OPTION has 87 lines, 'Unified Auditing' among them, FALSE in mixed mode. The simulator answered ORA-00942 to every one of these
 * statements. The trail also vanished when a lab was exported and opened again, replaced by the statements of the import itself:
 * the three trails are now part of what a lab saves.
 * Before the change 4 of the 5 cases fall; the one that passes either way is the witness 'records what an audited reader does'.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

let server: LinuxServer;
let shell: SqlPlusSubShell;
const open = (on: LinuxServer): void => {
  shell = SqlPlusSubShell.create(on, ['/', 'as', 'sysdba']).subShell;
  typed(shell, 'SET FEEDBACK OFF PAGESIZE 0 LINESIZE 150');
};
const sql = (text: string): string => typed(shell, text);
const lines = (query: string): string[] => sql(query).split('\n').map(line => line.trim()).filter(line => line !== '');
const TRAIL = "SELECT dbusername || '|' || action_name || '|' || object_name || '|' || return_code FROM unified_audit_trail WHERE unified_audit_policies LIKE '%ZP%' ORDER BY event_timestamp;";

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'srv', 100, 100);
  open(server);
  for (const line of [
    'CREATE USER zh IDENTIFIED BY zh QUOTA UNLIMITED ON users;',
    'CREATE USER zk IDENTIFIED BY zk;',
    'GRANT CREATE SESSION TO zk;',
    'CREATE TABLE zh.t (n NUMBER);',
    'GRANT SELECT ON zh.t TO zk;',
    'CREATE AUDIT POLICY zp ACTIONS SELECT ON zh.t;',
    'AUDIT POLICY zp;',
    'CONNECT zk/zk',
    'SELECT n FROM zh.t;',
    'CONNECT / AS SYSDBA',
  ]) sql(line);
});

describe('the unified audit trail', () => {
  it('records what an audited reader does', () => {
    expect(lines(TRAIL)).toEqual(['ZK|SELECT|T|0']);
  });

  it('refuses every change, even to SYS', () => {
    for (const statement of ['DELETE FROM unified_audit_trail;', "UPDATE unified_audit_trail SET dbusername = 'X';", "INSERT INTO unified_audit_trail (dbusername) VALUES ('X');"]) {
      expect(sql(statement)).toContain('ORA-01732: data manipulation operation not legal on this view');
    }
    for (const statement of [
      'TRUNCATE TABLE audsys.aud$unified;', 'DELETE FROM audsys.aud$unified;', 'UPDATE audsys.aud$unified SET sessionid = 1;',
      'DROP TABLE audsys.aud$unified;', 'ALTER TABLE audsys.aud$unified ADD (z NUMBER);',
    ]) expect(sql(statement)).toContain('ORA-46385: DML and DDL operations are not allowed on table "AUDSYS"."AUD$UNIFIED".');
    expect(sql('TRUNCATE TABLE audsys.aud$unified;')).toMatch(/^ {22}\*$/m);
    expect(lines(TRAIL)).toEqual(['ZK|SELECT|T|0']);
  });

  it('is read by AUDIT_VIEWER, who cannot erase it, and hidden from the others', () => {
    sql('CONNECT zk/zk');
    for (const statement of ['SELECT COUNT(*) FROM unified_audit_trail;', 'DELETE FROM unified_audit_trail;', 'DELETE FROM audsys.aud$unified;']) expect(sql(statement)).toContain('ORA-00942');
    sql('CONNECT / AS SYSDBA');
    sql('GRANT AUDIT_VIEWER TO zk;');
    sql('CONNECT zk/zk');
    expect(lines(TRAIL)).toEqual(['ZK|SELECT|T|0']);
    expect(sql('DELETE FROM unified_audit_trail;')).toContain('ORA-01031: insufficient privileges');
    expect(sql('CREATE AUDIT POLICY zz ACTIONS LOGON;')).toContain('ORA-01031: insufficient privileges');
  });

  it('travels with the lab, without the statements of the import', async () => {
    const before = lines("SELECT action_name || '|' || object_name || '|' || sql_text FROM unified_audit_trail ORDER BY event_timestamp;");
    const file = JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[server.getId(), server]]), [])));
    resetAllOracleInstances();
    const reopened = [...(await importTopology(file)).deviceInstances.values()][0] as LinuxServer;
    open(reopened);
    expect(lines(TRAIL)).toEqual(['ZK|SELECT|T|0']);
    expect(lines("SELECT action_name || '|' || object_name || '|' || sql_text FROM unified_audit_trail ORDER BY event_timestamp;")).toEqual(before);
  });

  it('announces mixed mode in V$OPTION', () => {
    expect(lines("SELECT value FROM v$option WHERE parameter = 'Unified Auditing';")).toEqual(['FALSE']);
    expect(lines('SELECT COUNT(*) FROM v$option;')).toEqual(['87']);
  });
});
