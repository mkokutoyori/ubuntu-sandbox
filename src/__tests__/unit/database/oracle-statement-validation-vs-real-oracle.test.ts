/**
 * Statement validation against Oracle Database Free 23.26.4 (docker), one script on both sides (error numbers; the 23ai wording of ORA-00001/00979/01722 is a separate, recorded gap): a NUMBER column refused
 * 'x' (ORA-01722) where the simulator stored it, an UPDATE to NULL answers ORA-01407 (not 01400), a char/number comparison that cannot convert answers ORA-01722, a scalar subquery returning two rows
 * ORA-01427, an aggregate beside a bare column without GROUP BY ORA-00937, ORDER BY 5 on one column ORA-01785, FOR UPDATE with an aggregate ORA-01786, CREATE TABLE with a repeated column ORA-00957, NUMBER(0)
 * ORA-01727 and VARCHAR2(0) ORA-01723. The demo FCUBSLIVE schema declared five columns twice in CLTB_ACCOUNT_APPS_MASTER (accepted until ORA-00957 existed): the duplicates were removed.
 * Discrimination (git stash -- src/database): 11 of 14 cases fail before the fix; the witness and ORA-01400 / ORA-00979 (already raised) pass either way.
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

describe('statement validation', () => {
  beforeEach(async () => {
    await sql('CREATE TABLE zv (id NUMBER PRIMARY KEY, nm VARCHAR2(5) NOT NULL, qty NUMBER(3));', "INSERT INTO zv VALUES (1, 'a', 5);", "INSERT INTO zv VALUES (2, 'b', 6);");
  });
  it('witness: a numeric string is converted and stored', async () => {
    await sql("INSERT INTO zv VALUES ('3', 'c', 1);");
    expect(flat(await sql('SELECT id FROM zv WHERE id = 3;'))).toMatch(/ID -+ 3/);
  });
  it.each([
    ["INSERT INTO zv VALUES ('x', 'a', 1);", 'ORA-01722'], ["UPDATE zv SET id = 'q' WHERE id = 1;", 'ORA-01722'], ['UPDATE zv SET nm = NULL WHERE id = 1;', 'ORA-01407'], ['INSERT INTO zv (id) VALUES (9);', 'ORA-01400'],
    ['SELECT id FROM zv WHERE nm = 1;', 'ORA-01722'], ['SELECT id FROM zv WHERE id = (SELECT id FROM zv);', 'ORA-01427'], ['SELECT COUNT(*), nm FROM zv;', 'ORA-00937'], ['SELECT nm FROM zv GROUP BY id;', 'ORA-00979'],
    ['SELECT id FROM zv ORDER BY 5;', 'ORA-01785'], ['SELECT COUNT(*) FROM zv WHERE id = 1 FOR UPDATE;', 'ORA-01786'],
    ['CREATE TABLE zv2 (a NUMBER, a NUMBER);', 'ORA-00957'], ['CREATE TABLE zv3 (a NUMBER(0));', 'ORA-01727'], ['CREATE TABLE zv4 (a VARCHAR2(0));', 'ORA-01723'],
  ])('%s answers %s', async (statement, code) => { expect(await sql(statement)).toContain(code); });
});
