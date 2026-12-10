/**
 * COMMENT, RENAME and database links against Oracle Database Free 23.26.4 (docker), b105 battery: COMMENT ON TABLE of a missing table is ORA-00942 (caret on the name) and COMMENT ON COLUMN of a missing column ORA-00904 (the
 * simulator answered "Comment created."); RENAME of a missing table is ORA-04043 "Object X does not exist." (was ORA-00942); carets of ORA-02011 (duplicate link, on the name), ORA-02024 (drop of a missing link, on the name)
 * and ORA-12154 (on the link name after the @).
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (COMMENT on an existing column) passes either way.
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
const caretLine = (out: string, echoed: string) => { const lines = out.split('\n'); return lines[lines.indexOf(echoed) + 1]; };

describe('COMMENT, RENAME and database link errors', () => {
  it('WITNESS: COMMENT ON COLUMN of an existing column', async () => {
    expect(await sql('CREATE TABLE z_c1 (a NUMBER);', "COMMENT ON COLUMN z_c1.a IS 'x';")).toContain('Comment created.');
  });
  it('COMMENT ON TABLE of a missing table is ORA-00942, caret on the name', async () => {
    const out = await sql("COMMENT ON TABLE z_nope IS 'x';");
    expect(out).toContain('ORA-00942');
    expect(caretLine(out, "COMMENT ON TABLE z_nope IS 'x'")).toBe(`${' '.repeat(17)}*`);
  });
  it('COMMENT ON COLUMN of a missing column is ORA-00904, caret on it', async () => {
    const out = await sql('CREATE TABLE z_c1 (a NUMBER);', "COMMENT ON COLUMN z_c1.nocol IS 'x';");
    expect(out).toContain('ORA-00904: "NOCOL": invalid identifier');
    expect(caretLine(out, "COMMENT ON COLUMN z_c1.nocol IS 'x'")).toBe(`${' '.repeat(23)}*`);
  });
  it('RENAME of a missing table is ORA-04043', async () => {
    expect(await sql('RENAME z_nope TO z_other;')).toContain('ORA-04043: Object Z_NOPE does not exist.');
  });
  it('duplicate database link: caret on the name', async () => {
    const out = await sql("CREATE DATABASE LINK z_dl CONNECT TO nobody IDENTIFIED BY x USING 'nowhere';", "CREATE DATABASE LINK z_dl CONNECT TO nobody IDENTIFIED BY x USING 'nowhere';");
    expect(caretLine(out, "CREATE DATABASE LINK z_dl CONNECT TO nobody IDENTIFIED BY x USING 'nowhere'")).toBe(`${' '.repeat(21)}*`);
  });
  it('drop of a missing database link: caret on the name', async () => {
    const out = await sql('DROP DATABASE LINK z_nodl;');
    expect(caretLine(out, 'DROP DATABASE LINK z_nodl')).toBe(`${' '.repeat(19)}*`);
  });
  it('unresolvable link: caret on the link name', async () => {
    const out = await sql("CREATE DATABASE LINK z_dl CONNECT TO nobody IDENTIFIED BY x USING 'nowhere';", 'CREATE TABLE z_c1 (a NUMBER);', 'SELECT * FROM z_c1@z_dl;');
    expect(caretLine(out, 'SELECT * FROM z_c1@z_dl')).toBe(`${' '.repeat(19)}*`);
  });
});
