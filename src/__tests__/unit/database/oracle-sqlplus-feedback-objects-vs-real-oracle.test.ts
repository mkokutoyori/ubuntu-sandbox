/**
 * SET FEEDBACK OFF, silent mode and the object dictionary against Oracle Database Free 23.26.4 (docker): SET FEEDBACK OFF also silences the messages of DDL, DML and PL/SQL (`Table created.`, `1 row created.`, `Commit complete.`,
 * `PL/SQL procedure successfully completed.`); `sqlplus -s` prints no `Connected.` for a CONNECT typed in the script; USER_OBJECTS lists the MATERIALIZED VIEW and the DATABASE LINK of the schema; DBA_MVIEWS has the 40 columns of
 * the real view and DBA_SEQUENCES its 14 (the five flags, names of 128 characters).
 * Not closed (TODO.md): DBMS_SCHEDULER runs an enabled job without schedule at once (the job is then DISABLED and SUCCEEDED, one more row in USER_SCHEDULER_JOB_RUN_DETAILS per run), the simulator waits for its sweep.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (messages with FEEDBACK ON) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const LAB = [
  'CREATE USER c##sy IDENTIFIED BY x QUOTA UNLIMITED ON users;',
  'GRANT CREATE SESSION, CREATE TABLE, CREATE SEQUENCE, CREATE MATERIALIZED VIEW, CREATE DATABASE LINK TO c##sy;',
];

describe('SET FEEDBACK OFF and silent mode', () => {
  it('witness: the messages are there with FEEDBACK ON', async () => {
    expect(await sql('CREATE TABLE t1 (a NUMBER);', 'INSERT INTO t1 VALUES (1);', 'COMMIT;')).toContain('1 row created.');
  });
  it('FEEDBACK OFF silences DDL, DML, COMMIT and PL/SQL messages', async () => {
    const out = await sql('SET FEEDBACK OFF', 'CREATE TABLE t1 (a NUMBER);', 'INSERT INTO t1 VALUES (1);', 'COMMIT;', 'BEGIN NULL; END;', '/', 'SELECT a FROM t1;');
    expect(out).not.toMatch(/created\.|Commit complete|PL\/SQL procedure/);
    expect(flat(out)).toContain('A ---------- 1');
  });
  it('a silent sqlplus prints no Connected. for CONNECT', async () => {
    expect(await sql(...LAB, 'CONNECT c##sy/x', 'SHOW USER')).not.toContain('Connected.');
  });
});

describe('the dictionary of the objects of a schema', () => {
  const OBJECTS = [...LAB, 'CONNECT c##sy/x', 'CREATE TABLE t1 (a NUMBER PRIMARY KEY);', 'CREATE MATERIALIZED VIEW mv1 AS SELECT * FROM t1;', "CREATE DATABASE LINK dl1 CONNECT TO scott IDENTIFIED BY tiger USING 'ORCL';"];
  it('USER_OBJECTS lists the materialized view and the database link', async () => {
    const out = flat(await sql(...OBJECTS, "SELECT object_name, object_type FROM user_objects WHERE object_type IN ('MATERIALIZED VIEW', 'DATABASE LINK') ORDER BY 2;"));
    expect(out).toContain('DL1 DATABASE LINK');
    expect(out).toContain('MV1 MATERIALIZED VIEW');
  });
  it('DBA_MVIEWS carries the columns of the real view', async () => {
    const out = flat(await sql(...OBJECTS, 'SELECT query_len, updatable, rewrite_capability, fast_refreshable, last_refresh_type, staleness, compile_state, default_collation, auto, concurrent_refresh_enabled FROM user_mviews;'));
    expect(out).not.toContain('ORA-00904');
    expect(out).toContain('GENERAL');
    expect(out).toContain('DIRLOAD_DML');
    expect(out).toContain('USING_NLS_COMP');
  });
  it('DBA_SEQUENCES carries the flags of the real view', async () => {
    const out = flat(await sql(...OBJECTS, 'CREATE SEQUENCE q1;', 'SELECT scale_flag, extend_flag, sharded_flag, session_flag, keep_value FROM user_sequences;'));
    expect(out).toContain('N N N N N');
  });
});
