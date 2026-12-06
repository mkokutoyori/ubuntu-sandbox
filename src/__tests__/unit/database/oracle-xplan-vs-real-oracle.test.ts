/**
 * EXPLAIN PLAN + DBMS_XPLAN.DISPLAY against Oracle Database Free 23.26.4 (docker): EXPLAIN PLAN printed only "Explained." and the plan could not be read back. The plan is now kept per session (PLAN_TABLE) and
 * SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY[(table, statement_id, format)]) renders the measured layout: "Plan hash value", a boxed table whose Operation column is max(18, 1 + indented width) and whose Name column is
 * max(4, longest) + 2, Id/Operation/Name for BASIC, Rows/Bytes/Cost (%CPU)/Time for TYPICAL, Bytes dropped when no operation has any (FAST DUAL), a "*" on the operations that carry a predicate, the
 * "Predicate Information" section (access on the index node, filter on a full scan, id right-aligned on 4) and the dynamic sampling Note for a full scan of a table without statistics. A plan not found answers the two
 * measured error lines. The planner no longer inserts a FILTER node for a plain WHERE and renders real predicates ("B"='x') instead of `col = ?`.
 * Not closed (TODO.md): plan hash value, cost, rows and bytes are the simulator's estimates, SELECT FROM PLAN_TABLE, SET AUTOTRACE, ALL/ADVANCED formats and joins/aggregation predicates.
 * Discrimination (git stash -- src/database): 8 of 10 cases fail before; the witness (EXPLAIN PLAN answers "Explained.") and the empty-plan-table case (a refusal, the table function already answered no rows) pass either way.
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

const sql = async (...lines: string[]) => {
  const out = await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
  const lead = out.indexOf('Plan hash value');
  return (lead >= 0 ? out.slice(lead) : out).split('Disconnected')[0].split('\n').map(l => l.trimEnd()).join('\n');
};
const TABLE = ['SET PAGESIZE 0 LINESIZE 200 FEEDBACK OFF', 'CREATE TABLE xt (a NUMBER PRIMARY KEY, b VARCHAR2(10));'];

describe('EXPLAIN PLAN and DBMS_XPLAN.DISPLAY', () => {
  it('witness: EXPLAIN PLAN answers Explained.', async () => {
    expect(await sql('SET FEEDBACK ON', 'CREATE TABLE xt (a NUMBER);', 'EXPLAIN PLAN FOR SELECT * FROM xt;')).toContain('Explained.');
  });

  it('a full scan shows the filter, the star, the Note and the TYPICAL columns', async () => {
    const out = await sql(...TABLE, "EXPLAIN PLAN FOR SELECT * FROM xt WHERE b = 'x';", 'SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);');
    const lines = out.split('\n');
    const rule = lines.find(l => /^-{20,}$/.test(l))!;
    expect(lines[0]).toMatch(/^Plan hash value: \d+$/);
    expect(lines[1]).toBe('');
    expect(lines[3]).toBe('| Id  | Operation         | Name | Rows  | Bytes | Cost (%CPU)| Time     |');
    expect(rule.length).toBe(74);
    expect(lines[6]).toMatch(/^\|\*  1 \|  TABLE ACCESS FULL\| XT   \|/);
    expect(out).toContain('Predicate Information (identified by operation id):\n' + '-'.repeat(51) + '\n\n   1 - filter("B"=\'x\')');
    expect(out).toContain('Note\n-----\n   - dynamic statistics used: dynamic sampling (level=2)');
  });

  it('a primary key lookup uses the unique scan and an access predicate on the index node', async () => {
    const out = await sql(...TABLE, "EXPLAIN PLAN SET STATEMENT_ID = 's1' FOR SELECT * FROM xt WHERE a = 5;", "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY('PLAN_TABLE', 's1'));");
    expect(out).toMatch(/\| {3}1 \| {2}TABLE ACCESS BY INDEX ROWID\| XT +\|/);
    expect(out).toMatch(/\|\* {2}2 \| {3}INDEX UNIQUE SCAN +\| SYS_C\d+ +\|/);
    expect(out).toContain('   2 - access("A"=5)');
    expect(out).not.toContain('Note\n');
  });

  it('BASIC keeps Id, Operation and Name only, without predicates', async () => {
    const out = await sql(...TABLE, "EXPLAIN PLAN SET STATEMENT_ID = 's1' FOR SELECT * FROM xt WHERE a = 5;", "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY('PLAN_TABLE', 's1', 'BASIC'));");
    const lines = out.split('\n').filter(l => l.length > 0);
    expect(lines).toHaveLength(8);
    expect(lines[2]).toMatch(/^\| Id {2}\| Operation {19}\| Name +\|$/);
    expect(out).not.toContain('Predicate Information');
    expect(out).not.toContain('Rows');
  });

  it('+PREDICATE brings the predicates back to BASIC', async () => {
    const out = await sql(...TABLE, 'EXPLAIN PLAN FOR SELECT * FROM xt WHERE a = 5;', "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +PREDICATE'));");
    expect(out).toContain('   2 - access("A"=5)');
    expect(out).not.toContain('Cost (%CPU)');
  });

  it('select from dual has no Bytes column', async () => {
    const out = await sql('SET PAGESIZE 0 LINESIZE 200 FEEDBACK OFF', 'EXPLAIN PLAN FOR SELECT 1 FROM dual;', 'SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);');
    const lines = out.split('\n');
    expect(lines[3]).toBe('| Id  | Operation        | Name | Rows  | Cost (%CPU)| Time     |');
    expect(lines[2].length).toBe(65);
    expect(out).toMatch(/\| {3}1 \| {2}FAST DUAL +\|/);
  });

  it('the plan table is empty before any EXPLAIN PLAN', async () => {
    expect(await sql('SET PAGESIZE 0 FEEDBACK OFF', 'SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);')).toContain('Error: cannot fetch last explain plan from PLAN_TABLE');
  });

  it('an unknown statement_id is refused in the measured words', async () => {
    expect(await sql(...TABLE, 'EXPLAIN PLAN FOR SELECT * FROM xt;', "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY('PLAN_TABLE', 'nope'));")).toContain("Error: cannot fetch plan for statement_id 'nope'");
  });

  it('the plan can be selected by column name and filtered', async () => {
    const out = await sql(...TABLE, 'EXPLAIN PLAN FOR SELECT * FROM xt;', "SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY) WHERE plan_table_output LIKE 'Plan hash%';");
    expect(out).toMatch(/^Plan hash value: \d+$/m);
    expect(out.split('\n').filter(l => l.trim()).length).toBe(1);
  });

  it('a plain WHERE no longer adds a FILTER operation', async () => {
    const out = await sql(...TABLE, "EXPLAIN PLAN FOR SELECT * FROM xt WHERE b = 'x';", 'SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);');
    expect(out).toMatch(/TABLE ACCESS FULL/);
    expect(out).not.toMatch(/\| FILTER/);
  });
});
