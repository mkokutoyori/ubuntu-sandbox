/**
 * MERGE against Oracle Database Free 23.26.4 (docker, battery b101): the WHEN NOT MATCHED insert applies the DEFAULT of a column it does not list (and of one given as DEFAULT) and leaves a generated identity column to the table;
 * an explicit NULL for a NOT NULL column is ORA-01400; WHEN MATCHED THEN DELETE without an UPDATE clause is ORA-02000 `missing UPDATE keyword`; UPDATE ... DELETE WHERE deletes the updated row.
 * Not closed (TODO.md): the error marker of ORA-01400 in a MERGE insert (the real box points at the value, the simulator at column 0), the other check / unique violations of the matched UPDATE were measured only through the shared validators.
 * Discrimination (git stash -- src/database): 4 of 4 cases fail before (the last one through its ORA-02000 half).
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

const SETUP = [
  "create table c##m (id number primary key, n varchar2(5), v number default 10 not null, s varchar2(3) default 'x', seq number generated always as identity);",
  "insert into c##m (id, n) values (1, 'a');",
];
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${SETUP.join('\n')}\n${lines.join('\n')}\nEXIT\nEOF`);
const tagged = (out: string, tag: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.startsWith(`${tag}:`)).map(line => line.slice(tag.length + 1));

describe('MERGE', () => {
  it('the insert applies the defaults of the columns it does not list', async () => {
    const out = await sql("merge into c##m t using (select 2 id, 'b' n from dual) s on (t.id = s.id) when not matched then insert (id, n) values (s.id, s.n);", "select 'r:' || id || ':' || n || ':' || v || ':' || s || ':' || seq from c##m order by id;");
    expect(tagged(out, 'r')).toEqual(['1:a:10:x:1', '2:b:10:x:2']);
  });
  it('a DEFAULT keyword takes the default', async () => {
    const out = await sql("merge into c##m t using (select 3 id from dual) s on (t.id = s.id) when not matched then insert (id, n, v) values (s.id, 'c', default);", "select 'r:' || id || ':' || v from c##m where id = 3;");
    expect(tagged(out, 'r')).toEqual(['3:10']);
  });
  it('an explicit NULL for a NOT NULL column is ORA-01400', async () => {
    const out = await sql("merge into c##m t using (select 5 id from dual) s on (t.id = s.id) when not matched then insert (id, n, v) values (s.id, 'e', null);", "select 'r:' || count(*) from c##m;");
    expect(out).toContain('ORA-01400: cannot insert NULL into ("SYS"."C##M"."V")');
    expect(tagged(out, 'r')).toEqual(['1']);
  });
  it('WHEN MATCHED THEN DELETE alone is ORA-02000, UPDATE ... DELETE WHERE deletes the row', async () => {
    expect(await sql("merge into c##m t using (select 1 id from dual) s on (t.id = s.id) when matched then delete;")).toContain('ORA-02000: missing UPDATE keyword');
    const out = await sql("merge into c##m t using (select 1 id from dual) s on (t.id = s.id) when matched then update set n = 'q' delete where t.id = 1;", "select 'r:' || count(*) from c##m;");
    expect(tagged(out, 'r')).toEqual(['0']);
  });
});
