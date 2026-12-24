/**
 * ALTER TABLE against the dictionary on Oracle Database Free 23.26.4 (docker): MODIFY of the type of a NOT NULL column keeps it NOT NULL (the simulator silently made it nullable), RENAME COLUMN follows into the NOT NULL / CHECK
 * constraints (search condition and DBA_CONS_COLUMNS), the indexes and the foreign keys that point at the column, and DATA_DEFAULT shows the default as it was typed (`sysdate`, not `SYSDATE`) in a LONG column that SQL*Plus prints 80 wide.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before (default upper-cased, nullability lost, the constraint text and the constraint, check and index columns not renamed); the witnesses pass either way: the column list with its typed defaults 5 and 'Y', and the foreign key that still points at the renamed parent column.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 200\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const CREATE = 'CREATE TABLE z_a (id NUMBER(5) PRIMARY KEY, name VARCHAR2(20) NOT NULL, qty NUMBER DEFAULT 5 NOT NULL, d DATE DEFAULT sysdate, flag CHAR(1) DEFAULT \'Y\');';

describe('ALTER TABLE and the dictionary', () => {
  it('WITNESS: the column list and the typed defaults', async () => {
    const out = flat(await sql(CREATE, "SELECT column_name, nullable, data_default FROM user_tab_columns WHERE table_name = 'Z_A' ORDER BY column_id;"));
    expect(out).toContain("QTY N 5");
    expect(out).toContain("FLAG Y 'Y'");
  });
  it('the default is shown as typed', async () => {
    expect(flat(await sql(CREATE, "SELECT data_default FROM user_tab_columns WHERE table_name = 'Z_A' AND column_name = 'D';"))).toContain('sysdate');
  });
  it('MODIFY of the type keeps NOT NULL', async () => {
    const out = flat(await sql(CREATE, 'ALTER TABLE z_a MODIFY (name VARCHAR2(40));', "SELECT nullable FROM user_tab_columns WHERE table_name = 'Z_A' AND column_name = 'NAME';"));
    expect(out).toContain('N - N');
  });
  it('RENAME COLUMN rewrites the NOT NULL search condition', async () => {
    const out = flat(await sql(CREATE, 'ALTER TABLE z_a RENAME COLUMN qty TO quantity;', "SELECT search_condition FROM user_constraints WHERE table_name = 'Z_A' AND constraint_type = 'C' ORDER BY 1;"));
    expect(out).toContain('"QUANTITY" IS NOT NULL');
    expect(out).not.toContain('"QTY"');
  });
  it('RENAME COLUMN follows into DBA_CONS_COLUMNS, a CHECK and an index', async () => {
    const out = flat(await sql(CREATE, 'ALTER TABLE z_a ADD CONSTRAINT z_a_ck CHECK (qty > 0);', 'CREATE INDEX z_a_i ON z_a (qty);', 'ALTER TABLE z_a RENAME COLUMN qty TO quantity;',
      "SELECT column_name FROM user_cons_columns WHERE constraint_name = 'Z_A_CK';", "SELECT column_name FROM user_ind_columns WHERE index_name = 'Z_A_I';", "SELECT search_condition FROM user_constraints WHERE constraint_name = 'Z_A_CK';"));
    expect(out).toContain('QUANTITY');
    expect(out).not.toMatch(/\bQTY\b/);
    expect(out).toContain('"QUANTITY" > 0');
  });
  it('a foreign key keeps pointing at the renamed parent column', async () => {
    const out = flat(await sql('CREATE TABLE z_p (k NUMBER PRIMARY KEY);', 'CREATE TABLE z_c (k NUMBER REFERENCES z_p (k));', 'ALTER TABLE z_p RENAME COLUMN k TO key_id;', 'INSERT INTO z_p VALUES (1);', 'INSERT INTO z_c VALUES (1);', 'INSERT INTO z_c VALUES (2);'));
    expect(out).toContain('ORA-02291');
  });
});
