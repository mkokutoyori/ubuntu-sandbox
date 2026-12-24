/**
 * DML and constraint errors against Oracle Database Free 23.26.4 (docker), a 60 statement battery: a text that is not a date goes into a DATE column (ORA-01858 for 'notadate', the text read with NLS_DATE_FORMAT; a DD-MON-YYYY text is converted and stored as a date),
 * UPDATE of a parent key still referenced by a child row is ORA-02292 (it used to succeed, orphaning the child), the constraint of an ORA-02292 is qualified (SYS.SYS_C...) like the one of an ORA-02291, `WHERE id = 'abc'` and `id IN ('abc')`
 * on a NUMBER primary key column raise ORA-01722 (the unique index probe skipped the conversion), and a CHECK that names an unknown column is ORA-00904 in ALTER TABLE and CREATE TABLE (a column CHECK that names another column: ORA-02438).
 * Discrimination (git stash -- src/database): 6 of 9 cases fail before; the witnesses pass either way: a date text in the NLS format is accepted, an update of an unreferenced parent key, and a CHECK on the column itself.
 * Not closed: the 23ai wording of these messages (ORA-01722 with the offending value, ORA-00001 with the columns), the position of the error marker in an INSERT.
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
const FAMILY = ['CREATE TABLE z_p (id NUMBER(3) PRIMARY KEY, name VARCHAR2(5));', 'CREATE TABLE z_c (id NUMBER, pid NUMBER REFERENCES z_p(id), d DATE);', "INSERT INTO z_p VALUES (1, 'abc');"];

describe('DML integrity', () => {
  it('WITNESS: a child row with a parent and a date in the NLS format is accepted', async () => {
    expect(await sql(...FAMILY, "INSERT INTO z_c VALUES (1, 1, '05-MAR-2024');")).toContain('1 row created.');
  });
  it('a text that is not a date is refused with ORA-01858', async () => {
    expect(await sql(...FAMILY, "INSERT INTO z_c VALUES (1, 1, 'notadate');")).toContain('ORA-01858');
  });
  it('a DD-MON-YYYY text is stored as a date', async () => {
    const out = await sql(...FAMILY, "INSERT INTO z_c VALUES (1, 1, '05-MAR-2024');", "SELECT TO_CHAR(d, 'YYYY-MM-DD') x FROM z_c;");
    expect(out).toContain('2024-03-05');
  });
  it('updating a parent key still referenced is ORA-02292', async () => {
    const out = await sql(...FAMILY, 'INSERT INTO z_c VALUES (1, 1, NULL);', 'UPDATE z_p SET id = 5 WHERE id = 1;');
    expect(out).toMatch(/ORA-02292: integrity constraint \(SYS\.SYS_C\d+\) violated - child record found/);
  });
  it('updating a parent key nobody references is accepted', async () => {
    expect(await sql(...FAMILY, 'UPDATE z_p SET id = 5 WHERE id = 1;')).toContain('1 row updated.');
  });
  it('a text compared with a NUMBER primary key raises ORA-01722', async () => {
    expect(await sql(...FAMILY, "SELECT * FROM z_p WHERE id = 'abc';")).toContain('ORA-01722');
    expect(await sql(...FAMILY, "SELECT * FROM z_p WHERE id IN ('abc');")).toContain('ORA-01722');
  });
  it('a CHECK on an unknown column is ORA-00904 in ALTER TABLE and CREATE TABLE', async () => {
    expect(await sql('CREATE TABLE z_k (a NUMBER);', 'ALTER TABLE z_k ADD CONSTRAINT c1 CHECK (nosuch > 1);')).toContain('ORA-00904');
    expect(await sql('CREATE TABLE z_k2 (a NUMBER, CONSTRAINT c2 CHECK (nosuch > 1));')).toContain('ORA-00904');
  });
  it('a column CHECK on another column is ORA-02438', async () => {
    expect(await sql('CREATE TABLE z_k3 (a NUMBER, b NUMBER CHECK (a > 1));')).toContain('ORA-02438');
  });
  it('WITNESS: a CHECK on the column itself is accepted', async () => {
    expect(await sql('CREATE TABLE z_k4 (a NUMBER CHECK (a > 1), b NUMBER, CONSTRAINT c4 CHECK (b > a));')).toContain('Table created.');
  });
});
