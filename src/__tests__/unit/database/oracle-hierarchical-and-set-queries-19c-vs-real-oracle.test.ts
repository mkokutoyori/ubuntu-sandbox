/**
 * Hierarchical and set queries (measured on Oracle 19c, ora19, battery b209): a NULL literal in a set-operation branch does not
 * clash with a number (`select 1, null from dual union all select 2, 1 from dual`; the simulator raised ORA-01790 and so broke every
 * recursive WITH whose anchor carries a NULL); CONNECT_BY_ISCYCLE with NOCYCLE (ORA-30930 without it, caret under PRIOR); PRIOR
 * in the select list is the parent's value, and PRIOR LEVEL is ORA-00976; ORDER BY a position outside the select list is
 * ORA-01785 even on FROM DUAL; recursive WITH takes SEARCH DEPTH|BREADTH FIRST BY ... SET and CYCLE ... SET ... TO ... DEFAULT
 * (the mark is a VARCHAR2(1)), with ORA-32489 / ORA-32046 / ORA-32485 for the bad lists. 10 of 13 cases fail before; the
 * witnesses (a plain recursive WITH, a plain CONNECT BY) pass either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view to c##z_t;', 'connect c##z_t/x', ...lines);

const rows = (out: string) => out.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => /^[\dYN]+( [\dYN]+)*$/.test(line));

describe('set operations and NULL', () => {
  it('NULL literal in a UNION ALL branch', async () => {
    const out = await sql('SELECT 1, NULL FROM dual UNION ALL SELECT 2, 1 FROM dual;');
    expect(out).not.toContain('ORA-01790');
    expect(out).toMatch(/2\s+1/);
  });
  it('a recursive WITH with a NULL in its anchor', async () => {
    const out = await sql('WITH e(id, mgr) AS (SELECT 1, NULL FROM dual UNION ALL SELECT 2, 1 FROM dual) SELECT id FROM e;');
    expect(out).not.toContain('ORA-');
  });
  it('witness: a character and a number still clash', async () => {
    expect(await sql("SELECT 1 FROM dual UNION ALL SELECT 'a' FROM dual;")).toContain('ORA-01790');
  });
  it('ORDER BY 2 with one select item on FROM DUAL: ORA-01785', async () => {
    expect(await sql('SELECT 1 a FROM dual ORDER BY 2;')).toContain('ORA-01785');
  });
});

describe('CONNECT BY', () => {
  const cyclic = 'WITH e(id, mgr) AS (SELECT 1, 2 FROM dual UNION ALL SELECT 2, 1 FROM dual) ';
  it('CONNECT_BY_ISCYCLE with NOCYCLE', async () => {
    const out = await sql(`${cyclic}SELECT id, CONNECT_BY_ISCYCLE c FROM e START WITH id = 1 CONNECT BY NOCYCLE PRIOR id = mgr;`);
    expect(out).not.toContain('ORA-');
    expect(rows(out)).toEqual(['1 0', '2 1']);
  });
  it('CONNECT_BY_ISCYCLE without NOCYCLE: ORA-30930, caret under PRIOR', async () => {
    const lines = (await sql(`${cyclic}SELECT id, CONNECT_BY_ISCYCLE c FROM e START WITH id = 1 CONNECT BY PRIOR id = mgr;`)).split('\n');
    const at = lines.findIndex(line => line.startsWith('WITH e'));
    expect(lines.join('\n')).toContain('ORA-30930');
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf('PRIOR id = mgr'));
  });
  it('PRIOR in the select list is the parent value', async () => {
    const out = await sql('SELECT LEVEL, PRIOR LEVEL FROM dual CONNECT BY LEVEL <= 2;');
    expect(out).toContain('ORA-00976');
    const parent = await sql("SELECT LEVEL, PRIOR dummy p FROM dual CONNECT BY LEVEL <= 2;");
    expect(parent).toMatch(/2\s+X/);
  });
  it('witness: a plain CONNECT BY LEVEL', async () => {
    expect(rows(await sql('SELECT LEVEL FROM dual CONNECT BY LEVEL <= 3;'))).toEqual(['1', '2', '3']);
  });
});

describe('recursive WITH, SEARCH and CYCLE', () => {
  const tree = "WITH e(id, mgr, nm) AS (SELECT 1, NULL, 'a' FROM dual UNION ALL SELECT 2, 1, 'c' FROM dual UNION ALL SELECT 3, 1, 'b' FROM dual UNION ALL SELECT 4, 2, 'd' FROM dual UNION ALL SELECT 5, 3, 'e' FROM dual), t(id, nm, lvl) AS (SELECT id, nm, 1 FROM e WHERE mgr IS NULL UNION ALL SELECT e.id, e.nm, t.lvl + 1 FROM t JOIN e ON e.mgr = t.id) ";
  it('witness: a plain recursive WITH', async () => {
    expect(rows(await sql('WITH r(n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r;'))).toEqual(['1', '2', '3']);
  });
  it('SEARCH DEPTH FIRST', async () => {
    const out = await sql(`${tree}SEARCH DEPTH FIRST BY nm SET ord SELECT id, ord FROM t;`);
    expect(rows(out)).toEqual(['1 1', '3 2', '5 3', '2 4', '4 5']);
  });
  it('SEARCH BREADTH FIRST BY ... DESC', async () => {
    const out = await sql(`${tree}SEARCH BREADTH FIRST BY nm DESC SET ord SELECT id, ord FROM t;`);
    expect(rows(out)).toEqual(['1 1', '2 2', '3 3', '5 4', '4 5']);
  });
  it('CYCLE marks the repeated row and stops there', async () => {
    const out = await sql("WITH e(id, mgr) AS (SELECT 1, 2 FROM dual UNION ALL SELECT 2, 1 FROM dual), t(id, mgr) AS (SELECT id, mgr FROM e WHERE id = 1 UNION ALL SELECT e.id, e.mgr FROM t JOIN e ON e.id = t.mgr) CYCLE id SET is_cycle TO 'Y' DEFAULT 'N' SELECT id, is_cycle FROM t;");
    expect(rows(out)).toEqual(['1 N', '2 N', '1 Y']);
  });
  it('bad SEARCH and CYCLE lists', async () => {
    expect(await sql('WITH t(n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM t WHERE n < 3) SEARCH DEPTH FIRST BY nosuch SET o SELECT * FROM t;')).toContain('ORA-32489');
    expect(await sql('WITH t(n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM t WHERE n < 3) SEARCH DEPTH FIRST BY n SET n SELECT * FROM t;')).toContain('ORA-32046');
    expect(await sql("WITH t(n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM t WHERE n < 3) CYCLE nosuch SET c TO 'Y' DEFAULT 'N' SELECT * FROM t;")).toContain('ORA-32485');
  });
});
