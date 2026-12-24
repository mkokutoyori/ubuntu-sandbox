/**
 * Constraints and indexes against Oracle Database Free 23.26.4 (docker): DEFERRABLE was evaluated for foreign keys only - a CHECK or a UNIQUE/PRIMARY KEY declared `deferrable initially deferred` was checked at
 * the statement (the criterion was stored, shown in USER_CONSTRAINTS and ignored); it is now held until COMMIT (ORA-02091 + the constraint's own error, the transaction rolled back) or SET CONSTRAINTS ... IMMEDIATE
 * (the constraint's own error alone); CREATE INDEX / CREATE TABLE ... TABLESPACE nope answered success instead of ORA-00959 with its marker under the tablespace name; USER_CONS_COLUMNS.POSITION was text (the
 * column printed 8 wide instead of the 10 of a NUMBER); ORA-02298, ORA-02443 and ORA-01418 carry their marker one column in, as measured.
 * Not closed (TODO.md): ORA-00001 on 23ai adds the table, the columns and ORA-03301 (the simulator announces 19c); USER_IND_EXPRESSIONS.COLUMN_EXPRESSION is a LONG printed 80 wide.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before; two pass either way: the witness (an immediate CHECK is refused at the statement) and SET CONSTRAINTS IMMEDIATE (before, the INSERT itself raised the same text, so it proves only the message).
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

describe('deferred constraints', () => {
  it('witness: an immediate CHECK is refused at the statement', async () => {
    expect(await sql('CREATE TABLE zc (v NUMBER, CONSTRAINT zc_ck CHECK (v > 0));', 'INSERT INTO zc VALUES (-1);')).toContain('ORA-02290: check constraint (SYS.ZC_CK) violated');
  });
  it('a deferred CHECK is held until COMMIT, which rolls the transaction back', async () => {
    const out = await sql('CREATE TABLE zc (v NUMBER, CONSTRAINT zc_ck CHECK (v > 0) DEFERRABLE INITIALLY DEFERRED);', 'INSERT INTO zc VALUES (-1);', 'COMMIT;', 'SELECT COUNT(*) FROM zc;');
    expect(out).toContain('1 row created.');
    expect(out).toContain('ORA-02091: transaction rolled back\nORA-02290: check constraint (SYS.ZC_CK) violated');
    expect(flat(out)).toContain('COUNT(*) ---------- 0');
  });
  it('a deferred UNIQUE key is held until COMMIT', async () => {
    const out = await sql('CREATE TABLE zu (k NUMBER, CONSTRAINT zu_uq UNIQUE (k) DEFERRABLE INITIALLY DEFERRED);', 'INSERT INTO zu VALUES (1);', 'INSERT INTO zu VALUES (1);', 'COMMIT;');
    expect(out.match(/1 row created\./g)).toHaveLength(2);
    expect(out).toContain('ORA-02091: transaction rolled back\nORA-00001: unique constraint (SYS.ZU_UQ) violated');
  });
  it('SET CONSTRAINTS ... IMMEDIATE raises the constraint error alone', async () => {
    const out = await sql('CREATE TABLE zc (v NUMBER, CONSTRAINT zc_ck CHECK (v > 0) DEFERRABLE INITIALLY DEFERRED);', 'INSERT INTO zc VALUES (-1);', 'SET CONSTRAINTS zc_ck IMMEDIATE;');
    expect(out).toContain('ORA-02290: check constraint (SYS.ZC_CK) violated');
    expect(out).not.toContain('ORA-02091');
  });
});

describe('index and constraint dictionary', () => {
  it('an unknown tablespace is refused with the marker under its name', async () => {
    const out = await sql('CREATE TABLE zt (a NUMBER);', 'CREATE INDEX zt_i ON zt (a) TABLESPACE nope;', 'CREATE TABLE zt2 (a NUMBER) TABLESPACE nope;');
    expect(out).toContain("CREATE INDEX zt_i ON zt (a) TABLESPACE nope\n" + " ".repeat(39) + "*\nERROR at line 1:\nORA-00959: tablespace 'NOPE' does not exist");
    expect(out).toContain("ORA-00959: tablespace 'NOPE' does not exist");
  });
  it('USER_CONS_COLUMNS.POSITION is a NUMBER', async () => {
    expect(await sql('CREATE TABLE zp (a NUMBER PRIMARY KEY);', "SELECT position FROM user_cons_columns WHERE table_name = 'ZP';")).toContain('POSITION\n----------\n         1');
  });
});
