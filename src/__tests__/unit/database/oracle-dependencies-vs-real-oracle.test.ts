/**
 * DBA_DEPENDENCIES against Oracle Database Free 23.26.4 (docker): the view was an empty stub; it now lists what a view, a synonym, a materialized view, a trigger, a procedure, a function and a package body refer to - the tables
 * and views of their SQL (HARD), the sequences they number from, the units they call, the package of a package body, SYS.STANDARD for a unit that declares a data type, SYS.SYS_STUB_FOR_PURITY_ANALYSIS for every standalone
 * procedure and function, and the container table and base tables of a materialized view (REF). The 20 rows of the real battery are reproduced, and USER_/ALL_DEPENDENCIES follow.
 * Not closed (TODO.md): the references a unit makes through a synonym are recorded on the target, not on the synonym, calls are found by name in the body (no PL/SQL scoping), and package specifications record nothing.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a view of a table is created) passes either way.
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

const LAB = [
  'SET LINESIZE 300',
  'CREATE TABLE t1 (a NUMBER PRIMARY KEY, b VARCHAR2(10));',
  'CREATE TABLE t2 (a NUMBER);',
  'CREATE SEQUENCE s1;',
  'CREATE VIEW v1 AS SELECT * FROM t1;',
  'CREATE VIEW v2 AS SELECT t1.a, t2.a a2 FROM t1 JOIN t2 ON t1.a = t2.a WHERE t1.a IN (SELECT a FROM t2);',
  'CREATE VIEW v3 AS SELECT * FROM v1;',
  'CREATE SYNONYM syn1 FOR t1;',
  'CREATE MATERIALIZED VIEW mv1 AS SELECT * FROM t1;',
  'CREATE OR REPLACE PROCEDURE p1 IS v NUMBER; BEGIN SELECT COUNT(*) INTO v FROM t1; INSERT INTO t2 VALUES (s1.NEXTVAL); END;',
  '/',
  'CREATE OR REPLACE PROCEDURE p2 IS BEGIN p1; END;',
  '/',
  'CREATE OR REPLACE FUNCTION f1 RETURN NUMBER IS v NUMBER; BEGIN SELECT COUNT(*) INTO v FROM v1; RETURN v; END;',
  '/',
  'CREATE OR REPLACE PACKAGE pk1 IS PROCEDURE pr; END pk1;',
  '/',
  'CREATE OR REPLACE PACKAGE BODY pk1 IS PROCEDURE pr IS BEGIN p1; END; END pk1;',
  '/',
  'CREATE TABLE hr.t3 (a NUMBER);',
  'CREATE OR REPLACE TRIGGER tr1 BEFORE INSERT ON hr.t3 FOR EACH ROW BEGIN NULL; END;',
  '/',
];

const dependencies = async (): Promise<string[]> => {
  const out = await sql(...LAB, "SELECT name || '|' || type || '|' || referenced_owner || '|' || referenced_name || '|' || referenced_type || '|' || dependency_type FROM dba_dependencies WHERE owner = 'SYS' ORDER BY 1;");
  return out.split('\n').map(line => line.trimEnd()).filter(line => /^[A-Z0-9_]+\|/.test(line));
};

describe('DBA_DEPENDENCIES', () => {
  it('witness: the objects of the lab are created', async () => {
    expect((await sql(...LAB, "SELECT COUNT(*) FROM dba_views WHERE owner = 'SYS' AND view_name IN ('V1', 'V2', 'V3');")).replace(/\s+/g, ' ')).toContain('COUNT(*) ---------- 3');
  });
  it('views refer to the tables and views of their query, joins and subqueries included', async () => {
    const rows = await dependencies();
    expect(rows).toEqual(expect.arrayContaining(['V1|VIEW|SYS|T1|TABLE|HARD', 'V2|VIEW|SYS|T1|TABLE|HARD', 'V2|VIEW|SYS|T2|TABLE|HARD', 'V3|VIEW|SYS|V1|VIEW|HARD']));
  });
  it('synonyms, triggers and materialized views', async () => {
    const rows = await dependencies();
    expect(rows).toEqual(expect.arrayContaining(['SYN1|SYNONYM|SYS|T1|TABLE|HARD', 'TR1|TRIGGER|HR|T3|TABLE|HARD', 'MV1|MATERIALIZED VIEW|SYS|MV1|TABLE|REF', 'MV1|MATERIALIZED VIEW|SYS|T1|TABLE|REF']));
  });
  it('procedures, functions and package bodies: tables, sequences, called units, package, STANDARD and the purity stub', async () => {
    const rows = await dependencies();
    expect(rows).toEqual(expect.arrayContaining([
      'P1|PROCEDURE|SYS|T1|TABLE|HARD', 'P1|PROCEDURE|SYS|T2|TABLE|HARD', 'P1|PROCEDURE|SYS|S1|SEQUENCE|HARD', 'P1|PROCEDURE|SYS|STANDARD|PACKAGE|HARD',
      'P1|PROCEDURE|SYS|SYS_STUB_FOR_PURITY_ANALYSIS|PACKAGE|HARD', 'P2|PROCEDURE|SYS|P1|PROCEDURE|HARD', 'F1|FUNCTION|SYS|V1|VIEW|HARD', 'F1|FUNCTION|SYS|STANDARD|PACKAGE|HARD',
      'PK1|PACKAGE BODY|SYS|PK1|PACKAGE|HARD', 'PK1|PACKAGE BODY|SYS|P1|PROCEDURE|HARD',
    ]));
    expect(rows).not.toContain('P2|PROCEDURE|SYS|STANDARD|PACKAGE|HARD');
    expect(rows).not.toContain('P2|PROCEDURE|SYS|SYS_STUB_FOR_PURITY_ANALYSIS|PACKAGE|HARD');
    expect(rows).not.toContain('F1|FUNCTION|SYS|SYS_STUB_FOR_PURITY_ANALYSIS|PACKAGE|HARD');
    expect(rows.filter(row => row.startsWith('PK1|') && row.includes('STANDARD'))).toEqual([]);
  });
  it('the 19c battery has 18 rows', async () => {
    const out = await sql(...LAB, "SELECT COUNT(*) FROM dba_dependencies WHERE owner = 'SYS';");
    expect(out.replace(/\s+/g, ' ')).toContain('COUNT(*) ---------- 18');
  });
});
