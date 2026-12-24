/**
 * View DDL against Oracle Database Free 23.26.4 (docker), a 50-statement battery over views, DML through them and USER_VIEWS: the stored text of `... WITH CHECK OPTION CONSTRAINT name` ends at WITH CHECK OPTION (the constraint name is not part
 * of the text: TEXT_LENGTH 54, the simulator kept the clause, 72), and ALTER VIEW v READ ONLY / READ WRITE is ORA-42310 on an ordinary view (it was a syntax error here).
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness passes either way: a view without the clause.
 * Not closed: a LONG column in a concatenation is ORA-00932 on Oracle (the simulator concatenates the text of USER_VIEWS), and the position of the error marker.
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
const TABLE = 'CREATE TABLE z_t (id NUMBER PRIMARY KEY, n VARCHAR2(10), q NUMBER);';

describe('view DDL', () => {
  it('WITNESS: a view without the clause keeps its text', async () => {
    expect(flat(await sql(TABLE, 'CREATE VIEW z_v4 AS SELECT id, n FROM z_t WITH READ ONLY;', "SELECT text_length FROM user_views WHERE view_name = 'Z_V4';"))).toMatch(/TEXT_LENGTH -+ 36/);
  });
  it('WITH CHECK OPTION CONSTRAINT name: the text ends at WITH CHECK OPTION', async () => {
    expect(flat(await sql(TABLE, 'CREATE VIEW z_v3 AS SELECT id, n FROM z_t WHERE q >= 20 WITH CHECK OPTION CONSTRAINT z_v3_ck;', "SELECT text_length FROM user_views WHERE view_name = 'Z_V3';"))).toMatch(/TEXT_LENGTH -+ 54/);
  });
  it('ALTER VIEW READ WRITE is ORA-42310', async () => {
    expect(flat(await sql(TABLE, 'CREATE VIEW z_v4 AS SELECT id FROM z_t;', 'ALTER VIEW z_v4 READ WRITE;'))).toContain('ORA-42310: Implementation restriction: this operation is only permitted on Editioning views');
  });
  it('ALTER VIEW READ ONLY is ORA-42310 too, and COMPILE still works', async () => {
    const out = flat(await sql(TABLE, 'CREATE VIEW z_v4 AS SELECT id FROM z_t;', 'ALTER VIEW z_v4 READ ONLY;', 'ALTER VIEW z_v4 COMPILE;'));
    expect(out).toContain('ORA-42310');
    expect(out).toContain('View altered.');
  });
});
