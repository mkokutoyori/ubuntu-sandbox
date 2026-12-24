/**
 * Indexes against Oracle Database Free 23.26.4 (docker), b123 battery: CREATE INDEX over the same column twice is ORA-00957 (caret on the second one; the simulator created it); carets of ORA-01452 (on the table name),
 * ORA-01408 (on the first column) and of ORA-00955 for ALTER INDEX ... RENAME TO (on the new name); ALTER INDEX ... STORAGE (...) is accepted; USER_IND_EXPRESSIONS.COLUMN_EXPRESSION is a LONG.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a plain CREATE INDEX) passes either way.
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
const TABLE = ['CREATE TABLE z_ix (a NUMBER, b VARCHAR2(10));', "INSERT INTO z_ix VALUES (1, 'x');", "INSERT INTO z_ix VALUES (1, 'y');"];

describe('index errors', () => {
  it('WITNESS: a plain CREATE INDEX', async () => {
    expect(await sql(...TABLE, 'CREATE INDEX z_i0 ON z_ix (a, b);')).toContain('Index created.');
  });
  it('the same column twice is ORA-00957, caret on the second', async () => {
    const out = await sql(...TABLE, 'CREATE INDEX z_i4 ON z_ix(a,a);');
    expect(out).toContain('ORA-00957: duplicate column name');
    expect(caretLine(out, 'CREATE INDEX z_i4 ON z_ix(a,a)')).toBe(`${' '.repeat(28)}*`);
  });
  it('ORA-01452 caret on the table name', async () => {
    const out = await sql(...TABLE, 'CREATE UNIQUE INDEX z_u1 ON z_ix(a);');
    expect(out).toContain('ORA-01452');
    expect(caretLine(out, 'CREATE UNIQUE INDEX z_u1 ON z_ix(a)')).toBe(`${' '.repeat(28)}*`);
  });
  it('ORA-01408 caret on the first column', async () => {
    const out = await sql(...TABLE, 'CREATE INDEX z_i1 ON z_ix(a,b);', 'CREATE INDEX z_i2 ON z_ix(a,b);');
    expect(out).toContain('ORA-01408: such column list already indexed');
    expect(caretLine(out, 'CREATE INDEX z_i2 ON z_ix(a,b)')).toBe(`${' '.repeat(26)}*`);
  });
  it('ALTER INDEX RENAME TO an existing name: caret on the new name', async () => {
    const out = await sql(...TABLE, 'CREATE INDEX z_i1 ON z_ix(a);', 'CREATE INDEX z_i7 ON z_ix(b);', 'ALTER INDEX z_i1 RENAME TO z_i7;');
    expect(caretLine(out, 'ALTER INDEX z_i1 RENAME TO z_i7')).toBe(`${' '.repeat(27)}*`);
  });
  it('ALTER INDEX STORAGE is accepted', async () => {
    expect(await sql(...TABLE, 'CREATE INDEX z_i1 ON z_ix(a);', 'ALTER INDEX z_i1 STORAGE (NEXT 1M);')).toContain('Index altered.');
  });
  it('COLUMN_EXPRESSION is a LONG', async () => {
    expect(await sql('DESC user_ind_expressions')).toMatch(/COLUMN_EXPRESSION\s+LONG/);
  });
});
