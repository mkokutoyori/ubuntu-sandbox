/**
 * MERGE errors (measured on Oracle 19c, ora19, battery b207): the WHEN NOT MATCHED INSERT list is checked against its VALUES
 * (ORA-00913 too many, ORA-00947 not enough; the simulator accepted a surplus value and inserted the row), with the caret under the
 * target table name (under VALUES for ORA-00947 with a column list), and ORA-00942 on a missing source puts the caret under the
 * source name after its schema dot. 4 of 5 cases fail before; the witness (a matching insert list) passes either way.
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

const caretUnder = (out: string, start: string, word: string, from = 0) => {
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(start));
  return [lines[at + 1].indexOf('*'), lines[at].indexOf(word, from)];
};

const setup = () => sql('CREATE USER c##z_t IDENTIFIED BY x QUOTA UNLIMITED ON users;', 'CREATE TABLE c##z_t.zd (id NUMBER, v NUMBER);', 'CREATE TABLE c##z_t.zs (id NUMBER, v NUMBER);', "INSERT INTO c##z_t.zs VALUES (1, 1);");

describe('MERGE errors', () => {
  it('too many values: ORA-00913, caret under the target name', async () => {
    await setup();
    const out = await sql('MERGE INTO c##z_t.zd d USING c##z_t.zs s ON (d.id = s.id) WHEN NOT MATCHED THEN INSERT (id) VALUES (s.id, 1);');
    expect(out).toContain('ORA-00913');
    const [caret, word] = caretUnder(out, 'MERGE INTO', 'zd');
    expect(caret).toBe(word);
    expect(await sql('SELECT COUNT(*) FROM c##z_t.zd;')).toMatch(/^\s*0\s*$/m);
  });
  it('not enough values with a column list: ORA-00947, caret under VALUES', async () => {
    await setup();
    const out = await sql('MERGE INTO c##z_t.zd d USING c##z_t.zs s ON (d.id = s.id) WHEN NOT MATCHED THEN INSERT (id, v) VALUES (s.id);');
    expect(out).toContain('ORA-00947');
    const [caret, word] = caretUnder(out, 'MERGE INTO', 'VALUES');
    expect(caret).toBe(word);
  });
  it('not enough values without a column list: caret under the target name', async () => {
    await setup();
    const out = await sql('MERGE INTO c##z_t.zd d USING c##z_t.zs s ON (d.id = s.id) WHEN NOT MATCHED THEN INSERT VALUES (s.id);');
    expect(out).toContain('ORA-00947');
    const [caret, word] = caretUnder(out, 'MERGE INTO', 'zd');
    expect(caret).toBe(word);
  });
  it('missing source: ORA-00942, caret under the source name', async () => {
    await setup();
    const out = await sql('MERGE INTO c##z_t.zd d USING c##z_t.nosuch s ON (d.id = s.id) WHEN MATCHED THEN UPDATE SET d.v = 1;');
    expect(out).toContain('ORA-00942');
    const [caret, word] = caretUnder(out, 'MERGE INTO', 'nosuch');
    expect(caret).toBe(word);
  });
  it('witness: a matching insert list merges the row', async () => {
    await setup();
    const out = await sql('MERGE INTO c##z_t.zd d USING c##z_t.zs s ON (d.id = s.id) WHEN NOT MATCHED THEN INSERT (id, v) VALUES (s.id, s.v);');
    expect(out).toContain('1 row merged.');
  });
});
