/**
 * AWR measured on a real 19.3 (container ora19):
 * - DBA_HIST_SQLSTAT keeps, per snapshot, the work done since the previous one (EXECUTIONS_DELTA 300, a few tens of thousands of BUFFER_GETS_DELTA for 300 full
 *   scans), next to the cumulative _TOTAL; DBA_HIST_SQLTEXT gives the text and its COMMAND_TYPE (3 for a query);
 * - MODIFY_SNAPSHOT_SETTINGS shows in DBA_HIST_WR_CONTROL (+00000 00:30:00.0, +00030 00:00:00.0), ORA-13510 and ORA-13511 outside the bounds;
 * - CREATE_BASELINE writes a STATIC row with the name as typed, ORA-13506 for a wrong range, ORA-13528 for a name in use, ORA-13526 to drop an unknown one.
 * Before: DBA_HIST_SQLSTAT repeated the shared pool under invented snapshot numbers, DBA_HIST_SQLTEXT, CREATE_BASELINE and DROP_BASELINE did not exist,
 * DBA_HIST_WR_CONTROL was a constant, named arguments were refused, and an exported lab lost its snapshots.
 * An argument written as an operation (2 - 1) reached the package as text.
 * All cases fall before the change except the WITNESS, two snapshots with consecutive numbers.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { captureOracleDelta, restoreOracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import { getOracleDatabase } from '@/terminal/commands/database';

describe('AWR snapshots, deltas and baselines', () => {
  let server: LinuxServer;
  const sql = async (...lines: string[]): Promise<string> => String(await server.executeCommand(
    `su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nSET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF TRIMSPOOL ON\n${lines.join('\n')}\nEXIT\nEOF`));
  const SNAP = 'EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_SNAPSHOT';
  const loop = (times: number): string => `DECLARE\n  n NUMBER;\nBEGIN\n  FOR i IN 1 .. ${times} LOOP\n    SELECT COUNT(r) INTO n FROM system.t WHERE id = i;\n  END LOOP;\nEND;\n/`;

  beforeEach(() => { server = new LinuxServer('linux-server', 'ORA', 0, 0); });

  it('WITNESS: two snapshots have consecutive numbers', async () => {
    const out = await sql(SNAP, SNAP, "SELECT MAX(snap_id) - MIN(snap_id) || ' apart' FROM dba_hist_snapshot;");
    expect(out).toMatch(/^1 apart$/m);
  });

  it('keeps the work of each interval next to the cumulative total', async () => {
    const out = await sql("CREATE TABLE system.t AS SELECT LEVEL id, 'x' r FROM dual CONNECT BY LEVEL <= 500;", loop(20), SNAP, loop(30), SNAP,
      "SELECT 'work ' || q.snap_id || ' ' || q.executions_delta || '/' || q.executions_total || ' type ' || t.command_type FROM dba_hist_sqlstat q JOIN dba_hist_sqltext t ON t.sql_id = q.sql_id WHERE t.sql_text LIKE 'SELECT COUNT(R)%' ORDER BY q.snap_id;");
    expect(out.match(/^work .*$/gm)).toEqual(['work 1 20/20 type 3', 'work 2 30/50 type 3']);
  });

  it('applies and shows the snapshot settings, within their bounds', async () => {
    const out = await sql('EXEC DBMS_WORKLOAD_REPOSITORY.MODIFY_SNAPSHOT_SETTINGS(retention => 43200, interval => 30)', 'SELECT snap_interval FROM dba_hist_wr_control;', 'SELECT retention FROM dba_hist_wr_control;',
      'EXEC DBMS_WORKLOAD_REPOSITORY.MODIFY_SNAPSHOT_SETTINGS(retention => 10)', 'EXEC DBMS_WORKLOAD_REPOSITORY.MODIFY_SNAPSHOT_SETTINGS(interval => 5)');
    expect(out).toMatch(/^\+00000 00:30:00\.0$/m);
    expect(out).toMatch(/^\+00030 00:00:00\.0$/m);
    expect(out).toContain('ORA-13510: invalid RETENTION 10, must be in the range (1440, 52560000)');
    expect(out).toContain('ORA-13511: invalid INTERVAL 5, must be in the range (10, 52560000)');
  });

  it('names a range of snapshots and refuses a wrong one', async () => {
    const out = await sql(SNAP, SNAP, "EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_BASELINE(1, 2, 'normal_day')", "SELECT baseline_id || ' ' || baseline_name || ' ' || baseline_type || ' ' || start_snap_id || ' ' || end_snap_id FROM dba_hist_baseline;",
      "EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_BASELINE(1, 2, 'normal_day')", "EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_BASELINE(2, 1, 'other')", "EXEC DBMS_WORKLOAD_REPOSITORY.DROP_BASELINE('NORMAL_DAY')");
    expect(out).toMatch(/^1 normal_day STATIC 1 2$/m);
    expect(out).toContain('ORA-13528: name (normal_day) is already used by an existing baseline');
    expect(out).toContain('ORA-13506: operation failed due to invalid snapshot range (2, 1)');
    expect(out).toContain('ORA-13526: baseline (NORMAL_DAY) does not exist');
  });

  it('computes the arithmetic written in an argument', async () => {
    const out = await sql(SNAP, SNAP, "EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_BASELINE(2 - 1, 2, 'computed')", 'EXEC DBMS_WORKLOAD_REPOSITORY.MODIFY_SNAPSHOT_SETTINGS(retention => 60 * 24 * 30)',
      "SELECT 'from ' || start_snap_id FROM dba_hist_baseline WHERE baseline_name = 'computed';", 'SELECT retention FROM dba_hist_wr_control;');
    expect(out).toMatch(/^from 1$/m);
    expect(out).toMatch(/^\+00030 00:00:00\.0$/m);
  });

  it('keeps snapshots, settings and baselines when the lab is reopened', async () => {
    await sql(SNAP, SNAP, "EXEC DBMS_WORKLOAD_REPOSITORY.CREATE_BASELINE(1, 2, 'normal_day')");
    const file = JSON.parse(JSON.stringify(captureOracleDelta(getOracleDatabase(server.getId()), new OracleDatabase())));
    const reopened = new OracleDatabase();
    restoreOracleDelta(reopened, file);
    expect(reopened.instance.awrManager.getSnapshots().map(snapshot => snapshot.snapId)).toEqual([1, 2]);
    expect(reopened.instance.awrManager.getBaselines().map(baseline => baseline.name)).toEqual(['normal_day']);
    expect(reopened.instance.awrManager.createSnapshot()).toBe(3);
  });
});
