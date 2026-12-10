/**
 * Sequence references and WITH CHECK OPTION against Oracle Database Free 23.26.4 (docker), b141/b142 batteries: NEXTVAL/CURRVAL in WHERE, GROUP BY, ORDER BY, DISTINCT, a set operation, an inline view or a
 * view definition is ORA-02287 with the caret under NEXTVAL/CURRVAL (the simulator evaluated them); ORA-08004 names the sequence without its owner and, in INSERT ... SELECT, points at the sequence;
 * a missing sequence is ORA-02289 with the caret under the sequence; ORA-01402 points at the view name.
 * Discrimination (git stash -- src/database): 9 of 11 cases fail before; the witnesses pass either way: NEXTVAL in the select list (non-regression) and the ORA-02289 caret in INSERT VALUES (already placed by the generic rule).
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

const SETUP = ['CREATE TABLE z_t (id NUMBER PRIMARY KEY, v VARCHAR2(10), n NUMBER);', 'INSERT INTO z_t VALUES (1, \'a\', 10);', 'CREATE SEQUENCE z_s;', 'CREATE VIEW z_v AS SELECT id, v, n FROM z_t WHERE n > 5 WITH CHECK OPTION;'];
const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;
const NOT_ALLOWED = 'ORA-02287: sequence number not allowed here';

describe('sequence references', () => {
  it('WITNESS: NEXTVAL in the select list works', async () => {
    expect(await sql(...SETUP, 'SELECT z_s.nextval FROM dual;')).toContain('         1');
  });
  it.each([
    ['select * from z_t where id = z_s.nextval', 33],
    ['select z_s.currval from dual union select 1 from dual', 11],
    ['select z_s.nextval from dual group by z_s.nextval', 42],
    ['select distinct z_s.currval from dual', 20],
    ['select 1 from dual order by z_s.currval', 32],
    ['create view z_v2 as select z_s.nextval x from dual', 31],
    ['select * from (select z_s.nextval from dual)', 26],
  ])('%s is ORA-02287', async (statement, caret) => {
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, caret, NOT_ALLOWED));
  });
  it('a missing sequence is ORA-02289 with the caret under it', async () => {
    const statement = "insert into z_t(id,v) values (z_q.nextval,'x')";
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 30, 'ORA-02289: sequence does not exist'));
  });
  it('an exhausted sequence names no owner and points at the sequence in INSERT SELECT', async () => {
    const statement = "insert into z_t(id,v) select z_e.nextval, 'x' from dual";
    const out = await sql(...SETUP, 'CREATE SEQUENCE z_e START WITH 1 MAXVALUE 3 NOCYCLE;', 'SELECT z_e.nextval FROM dual;', 'SELECT z_e.nextval FROM dual;', 'SELECT z_e.nextval FROM dual;', `${statement};`);
    expect(out).toContain(refusal(statement, 29, 'ORA-08004: Sequence Z_E.NEXTVAL exceeds MAXVALUE and cannot be instantiated.'));
  });
  it('ORA-01402 points at the view name for INSERT and UPDATE', async () => {
    const out = await sql(...SETUP, 'update z_v set n=1 where id=1;', 'insert into z_v(id,v,n) values (5,\'c\',1);');
    expect(out).toContain(refusal('update z_v set n=1 where id=1', 7, 'ORA-01402: view WITH CHECK OPTION where-clause violation'));
    expect(out).toContain(refusal("insert into z_v(id,v,n) values (5,'c',1)", 12, 'ORA-01402: view WITH CHECK OPTION where-clause violation'));
  });
});
