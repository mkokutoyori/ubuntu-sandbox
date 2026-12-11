/**
 * Synonyms against Oracle Database Free 23.26.4 (docker), b147 battery: CREATE SYNONYM x FOR x is ORA-01471 (caret col 1); a circular chain is ORA-01775 "synonym Z_LOOP2 resolves to itself due to circular
 * translation" and ORA-00980 for a dangling one, both with the caret under the table in FROM; ALTER [PUBLIC] SYNONYM ... COMPILE exists (ORA-00942, caret col 7, when missing); COMMENT ON TABLE through a synonym
 * comments the base table; TRUNCATE TABLE does not follow a synonym (ORA-00942, the base table keeps its row); USER_OBJECTS.STATUS of a synonym is VALID for a table that never existed or went to the recycle bin
 * and INVALID once a sequence target is dropped.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a synonym of a dropped sequence is INVALID) passes either way.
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

const SETUP = ['CREATE TABLE z_t (id NUMBER PRIMARY KEY, v VARCHAR2(10));', "INSERT INTO z_t VALUES (1, 'a');", 'COMMIT;', 'CREATE SYNONYM z_syn FOR z_t;'];
const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;

describe('synonyms', () => {
  it('WITNESS: a synonym of a dropped sequence is INVALID', async () => {
    const out = await sql('CREATE SEQUENCE z_q;', 'CREATE SYNONYM z_qs FOR z_q;', 'DROP SEQUENCE z_q;', "SELECT status FROM user_objects WHERE object_name = 'Z_QS';");
    expect(flat(out)).toContain('STATUS ------- INVALID');
  });
  it('a synonym of a missing table is VALID and a synonym of a dropped table is INVALID', async () => {
    const out = await sql(...SETUP, 'CREATE SYNONYM z_bad FOR z_nothing;', 'DROP TABLE z_t;', "SELECT object_name, status FROM user_objects WHERE object_type = 'SYNONYM' AND object_name LIKE 'Z\\_%' ESCAPE '\\' ORDER BY 1;");
    expect(flat(out)).toContain('Z_BAD VALID Z_SYN INVALID');
  });
  it('a synonym with the name of its target is ORA-01471', async () => {
    const statement = 'create synonym z_t for z_t';
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 0, 'ORA-01471: cannot create a synonym with same name as object'));
  });
  it('a circular chain is ORA-01775 and a dangling synonym ORA-00980, caret under the table', async () => {
    const out = await sql('CREATE SYNONYM z_loop2 FOR z_loop3;', 'CREATE SYNONYM z_loop3 FOR z_loop2;', 'select * from z_loop2;', ...SETUP, 'CREATE SYNONYM z_bad FOR z_nothing;', 'select * from z_bad;');
    expect(out).toContain(refusal('select * from z_loop2', 14, 'ORA-01775: synonym Z_LOOP2 resolves to itself due to circular translation'));
    expect(out).toContain(refusal('select * from z_bad', 14, 'ORA-00980: synonym translation is no longer valid'));
  });
  it('ALTER SYNONYM COMPILE', async () => {
    const out = await sql(...SETUP, 'alter synonym z_syn compile;', 'alter synonym z_gone compile;');
    expect(out).toContain('Synonym altered.');
    expect(out).toContain(refusal('alter synonym z_gone compile', 6, 'ORA-00942: table or view "SYS"."Z_GONE" does not exist'));
  });
  it('COMMENT ON TABLE through a synonym comments the base table', async () => {
    const out = await sql(...SETUP, "comment on table z_syn is 'x';", "SELECT comments FROM user_tab_comments WHERE table_name = 'Z_T';");
    expect(out).toContain('Comment created.');
    expect(flat(out)).toContain('COMMENTS');
    expect(out).toMatch(/\nx\n/);
  });
  it('TRUNCATE TABLE does not follow a synonym', async () => {
    const statement = 'truncate table z_syn';
    const out = await sql(...SETUP, `${statement};`, 'SELECT count(*) FROM z_t;');
    expect(out).toContain(refusal(statement, 15, 'ORA-00942: table or view "SYS"."Z_SYN" does not exist'));
    expect(flat(out)).toContain('COUNT(*) ---------- 1');
  });
});
